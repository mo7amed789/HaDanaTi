import { AppException, Env, Row, all, audit, isBlank, isUniqueViolation, newId, nowIso, one, run, todayUtc } from './env';
import { NurseryContext } from './security';
import { calculateNetPaid, computeInvoiceBalance, formatEgp } from './rules';
import { optionalText, requireEnum, requireIntRange, requireIsoDate, requireText } from './validation';

type Body = Record<string, any>;

function yearMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export async function listInvoices(env: Env, ctx: NurseryContext, childId: string | null) {
  let sql = 'SELECT * FROM child_fee_invoices WHERE nursery_id = ?';
  const params: unknown[] = [ctx.nurseryId];
  if (ctx.role === 'parent') {
    sql += ' AND child_id IN (SELECT child_id FROM parent_child_links WHERE parent_user_id = ? AND nursery_id = ?)';
    params.push(ctx.userId, ctx.nurseryId);
  }
  if (childId) { sql += ' AND child_id = ?'; params.push(childId); }
  sql += ' ORDER BY created_at DESC';
  const invoices = await all<Row>(env, sql, ...params);
  if (!invoices.length) return { invoices: [] };

  const invIds = invoices.map((i) => String(i.id));
  const ph = invIds.map(() => '?').join(',');
  const payments = await all<Row>(env, `SELECT * FROM child_fee_payments WHERE nursery_id = ? AND invoice_id IN (${ph})`, ctx.nurseryId, ...invIds);
  const childIds = [...new Set(invoices.map((i) => String(i.child_id)))];
  const cph = childIds.map(() => '?').join(',');
  const children = await all<Row>(env, `SELECT id, first_name, last_name, classroom_id FROM children WHERE id IN (${cph})`, ...childIds);
  const childMap = new Map(children.map((c) => [String(c.id), c]));
  const rooms = await all<Row>(env, 'SELECT id, name FROM classrooms WHERE nursery_id = ?', ctx.nurseryId);
  const roomMap = new Map(rooms.map((r) => [String(r.id), String(r.name)]));

  const rows = invoices.map((inv) => {
    const invPayments = payments.filter((p) => String(p.invoice_id) === String(inv.id));
    const balance = computeInvoiceBalance(Number(inv.amount_piastres), String(inv.status), invPayments as any);
    const child = childMap.get(String(inv.child_id));
    const latest = invPayments
      .filter((p) => !p.is_reversal)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
    return {
      id: inv.id,
      invoice_number: inv.invoice_number,
      child_id: inv.child_id,
      title: inv.title,
      amount_piastres: inv.amount_piastres,
      due_date: inv.due_date,
      status: balance.status,
      created_at: inv.created_at,
      first_name: child?.first_name ?? null,
      last_name: child?.last_name ?? null,
      classroom_name: child?.classroom_id ? (roomMap.get(String(child.classroom_id)) ?? null) : null,
      paid_piastres: balance.paidPiastres,
      latest_receipt_number: latest?.receipt_number ?? null,
      amountFormatted: formatEgp(balance.amountPiastres),
      paidFormatted: formatEgp(balance.paidPiastres),
      remainingPiastres: balance.remainingPiastres,
      remainingFormatted: formatEgp(balance.remainingPiastres),
    };
  });
  return { invoices: rows };
}

export async function createInvoice(env: Env, ctx: NurseryContext, body: Body) {
  const childId = requireText(body?.childId, 'الطفل', 1, 80);
  const title = requireText(body?.title, 'وصف الفاتورة', 2, 160);
  const amount = requireIntRange(body?.amountPiastres, 'المبلغ بالقرش', 100, 50_000_000);
  const dueDate = requireIsoDate(body?.dueDate, 'تاريخ الاستحقاق');
  const exists = await one(env, 'SELECT id FROM children WHERE id = ? AND nursery_id = ?', childId, ctx.nurseryId);
  if (!exists) throw AppException.notFound('الطفل غير موجود في هذه الحضانة');

  const ym = yearMonth();
  let countRow = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM child_fee_invoices WHERE nursery_id = ?', ctx.nurseryId);
  let count = Number(countRow?.c ?? 0) + 1;
  let invoiceNumber = `INV-${ym}-${String(count).padStart(4, '0')}`;
  const id = newId('inv');
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await run(env,
        `INSERT INTO child_fee_invoices (id, nursery_id, child_id, invoice_number, title, amount_piastres, due_date, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)`,
        id, ctx.nurseryId, childId, invoiceNumber, title, amount, dueDate, nowIso());
      break;
    } catch (e) {
      if (isUniqueViolation(e) && attempt < 4) { count++; invoiceNumber = `INV-${ym}-${String(count).padStart(4, '0')}`; continue; }
      throw e;
    }
  }
  await audit(env, ctx.userId, 'CREATE_INVOICE', 'child_fee_invoice', id, ctx.nurseryId, { invoiceNumber, amountPiastres: amount, childId });
  return { success: true, invoiceId: id, invoiceNumber, message: 'تم إنشاء الفاتورة بنجاح' };
}

export async function updateInvoice(env: Env, ctx: NurseryContext, invoiceId: string, body: Body) {
  const invoice = await one<Row>(env, 'SELECT * FROM child_fee_invoices WHERE id = ? AND nursery_id = ?', invoiceId, ctx.nurseryId);
  if (!invoice) throw AppException.notFound('الفاتورة غير موجودة');
  if (String(invoice.status) === 'cancelled' || String(invoice.status) === 'paid') throw AppException.bad('لا يمكن تعديل فاتورة ملغاة أو مدفوعة');
  const payments = await one<{ c: number }>(env, 'SELECT COUNT(*) AS c FROM child_fee_payments WHERE invoice_id = ? AND is_reversal = 0', invoiceId);
  const title = body?.title === undefined ? null : requireText(body.title, 'وصف الفاتورة', 2, 160);
  const dueDate = body?.dueDate === undefined ? null : requireIsoDate(body.dueDate, 'تاريخ الاستحقاق');
  const amount = body?.amountPiastres === undefined ? null : requireIntRange(body.amountPiastres, 'المبلغ بالقرش', 100, 50_000_000);
  if (Number(payments?.c ?? 0) > 0 && amount !== null && Number(amount) !== Number(invoice.amount_piastres)) throw AppException.bad('لا يمكن تغيير مبلغ فاتورة لها دفعات مسجلة');
  await run(env, 'UPDATE child_fee_invoices SET title = COALESCE(?, title), due_date = COALESCE(?, due_date), amount_piastres = COALESCE(?, amount_piastres) WHERE id = ? AND nursery_id = ?', title, dueDate, amount, invoiceId, ctx.nurseryId);
  await audit(env, ctx.userId, 'UPDATE_INVOICE', 'child_fee_invoice', invoiceId, ctx.nurseryId, { title, dueDate, amount });
  return { success: true, message: 'تم تحديث الفاتورة' };
}

export async function cancelInvoice(env: Env, ctx: NurseryContext, invoiceId: string, body: Body) {
  const invoice = await one<Row>(env, 'SELECT id, status FROM child_fee_invoices WHERE id = ? AND nursery_id = ?', invoiceId, ctx.nurseryId);
  if (!invoice) throw AppException.notFound('الفاتورة غير موجودة');
  if (String(invoice.status) === 'paid') throw AppException.bad('لا يمكن إلغاء فاتورة مدفوعة');
  const reason = optionalText(body?.reason, 'سبب الإلغاء', 500);
  await run(env, "UPDATE child_fee_invoices SET status = 'cancelled' WHERE id = ? AND nursery_id = ?", invoiceId, ctx.nurseryId);
  await audit(env, ctx.userId, 'CANCEL_INVOICE', 'child_fee_invoice', invoiceId, ctx.nurseryId, { reason });
  return { success: true, message: 'تم إلغاء الفاتورة' };
}

export async function recordPayment(env: Env, ctx: NurseryContext, body: Body) {
  const invoiceId = requireText(body?.invoiceId, 'معرّف الفاتورة', 1, 80);
  const amount = requireIntRange(body?.amountPiastres, 'المبلغ بالقرش', 1, 50_000_000);
  const paymentDate = isBlank(body?.paymentDate) ? todayUtc() : requireIsoDate(body.paymentDate, 'تاريخ السداد');
  const referenceNo = optionalText(body?.referenceNo, 'رقم المرجع', 100);

  const invoice = await one<Row>(env, 'SELECT * FROM child_fee_invoices WHERE id = ? AND nursery_id = ?', invoiceId, ctx.nurseryId);
  if (!invoice) throw AppException.notFound('الفاتورة غير موجودة في هذه الحضانة');
  const current = await all<Row>(env, 'SELECT amount_piastres, is_reversal FROM child_fee_payments WHERE invoice_id = ?', invoice.id);
  const balance = computeInvoiceBalance(Number(invoice.amount_piastres), String(invoice.status), current as any);
  if (amount > balance.remainingPiastres)
    throw AppException.bad(`المبلغ المدخل (${formatEgp(amount)}) أكبر من الرصيد المتبقي على الفاتورة (${formatEgp(balance.remainingPiastres)})`);

  const ym = yearMonth();
  const countRow = await one<{ c: number }>(env,
    'SELECT COUNT(*) AS c FROM child_fee_payments WHERE nursery_id = ? AND is_reversal = 0', ctx.nurseryId);
  let count = Number(countRow?.c ?? 0) + 1;
  let receiptNumber = `REC-${ym}-${String(count).padStart(4, '0')}`;
  const paymentId = newId('pay');
  const newRemaining = balance.remainingPiastres - amount;
  const newStatus = newRemaining === 0 ? 'paid' : 'partial';

  const paymentMethod = isBlank(body?.paymentMethod)
    ? 'cash'
    : requireEnum(body.paymentMethod, ['cash', 'instapay', 'vodafone_cash', 'bank_transfer'] as const, 'طريقة السداد غير صالحة');

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO child_fee_payments (id, nursery_id, invoice_id, receipt_number, amount_piastres, payment_date,
             payment_method, reference_no, recorded_by_user_id, is_reversal, reversal_reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
        ).bind(
          paymentId, ctx.nurseryId, invoice.id, receiptNumber, amount,
          paymentDate,
          paymentMethod,
          referenceNo, ctx.userId, nowIso(),
        ),
        env.DB.prepare('UPDATE child_fee_invoices SET status = ? WHERE id = ?').bind(newStatus, invoice.id),
      ]);
      break;
    } catch (e) {
      if (isUniqueViolation(e) && attempt < 4) { count++; receiptNumber = `REC-${ym}-${String(count).padStart(4, '0')}`; continue; }
      throw e;
    }
  }
  await audit(env, ctx.userId, 'RECORD_PAYMENT', 'child_fee_payment', paymentId, ctx.nurseryId, { receiptNumber, amountPiastres: amount, invoiceId: invoice.id, newStatus });
  return { success: true, paymentId, receiptNumber, newStatus, remainingFormatted: formatEgp(newRemaining), message: 'تم تسجيل الدفعة وإصدار الإيصال بنجاح' };
}

export async function reversePayment(env: Env, ctx: NurseryContext, paymentId: string, body: Body) {
  const reason = requireText(body?.reason, 'سبب إلغاء/عكس الدفعة', 3, 500);
  const payment = await one<Row>(env, 'SELECT * FROM child_fee_payments WHERE id = ? AND nursery_id = ?', paymentId, ctx.nurseryId);
  if (!payment) throw AppException.notFound('الدفعة غير موجودة');
  if (Number(payment.is_reversal) === 1) throw AppException.bad('هذه الدفعة هي عملية عكس بالفعل');
  const alreadyReversed = await one<Row>(
    env,
    'SELECT id FROM child_fee_payments WHERE nursery_id = ? AND invoice_id = ? AND is_reversal = 1 AND reference_no = ?',
    ctx.nurseryId, payment.invoice_id, payment.receipt_number,
  );
  if (alreadyReversed) throw AppException.bad('تم عكس هذه الدفعة مسبقاً');

  const ym = yearMonth();
  const receiptNumber = `REV-${ym}-${crypto.randomUUID().replaceAll('-', '').slice(0, 4).toUpperCase()}`;
  const reversalId = newId('rev');
  const saved = await all<Row>(env, 'SELECT amount_piastres, is_reversal FROM child_fee_payments WHERE invoice_id = ?', payment.invoice_id);
  const ledger = [...(saved as any), { amount_piastres: payment.amount_piastres, is_reversal: 1 }];
  const invoice = await one<Row>(env, 'SELECT * FROM child_fee_invoices WHERE id = ?', payment.invoice_id);

  const stmts = [
    env.DB.prepare(
      `INSERT INTO child_fee_payments (id, nursery_id, invoice_id, receipt_number, amount_piastres, payment_date,
         payment_method, reference_no, recorded_by_user_id, is_reversal, reversal_reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).bind(
      reversalId, ctx.nurseryId, payment.invoice_id, receiptNumber, payment.amount_piastres, todayUtc(),
      payment.payment_method, payment.receipt_number, ctx.userId, body.reason, nowIso(),
    ),
  ];
  if (invoice && invoice.status !== 'cancelled') {
    const balance = computeInvoiceBalance(Number(invoice.amount_piastres), 'unpaid', ledger);
    stmts.push(env.DB.prepare('UPDATE child_fee_invoices SET status = ? WHERE id = ?').bind(balance.status, invoice.id));
  }
  await env.DB.batch(stmts);
  await audit(env, ctx.userId, 'REVERSE_PAYMENT', 'child_fee_payment', reversalId, ctx.nurseryId,
    { originalPaymentId: paymentId, amountPiastres: payment.amount_piastres, reason: body.reason });
  return { success: true, reversalId, receiptNumber, message: 'تم تسجيل عملية العكس المالي بنجاح' };
}

export async function getReceipt(env: Env, ctx: NurseryContext, receiptNumber: string) {
  const row = await one<Row>(env,
    `SELECT p.*, i.invoice_number AS invoice_number, i.title AS invoice_title, i.amount_piastres AS invoice_amount,
            i.child_id AS invoice_child_id, c.first_name AS first_name, c.last_name AS last_name,
            cl.name AS classroom_name, n.name AS nursery_name, n.phone AS nursery_phone, n.address AS nursery_address,
            u.full_name AS recorded_by_user_name
       FROM child_fee_payments p
       JOIN child_fee_invoices i ON i.id = p.invoice_id
       JOIN children c ON c.id = i.child_id
       LEFT JOIN classrooms cl ON cl.id = c.classroom_id
       JOIN nurseries n ON n.id = p.nursery_id
       JOIN users u ON u.id = p.recorded_by_user_id
      WHERE p.receipt_number = ? AND p.nursery_id = ?`,
    receiptNumber, ctx.nurseryId);
  if (!row) throw AppException.notFound('الإيصال غير موجود');
  if (ctx.role === 'parent') {
    const linked = await one(env, 'SELECT id FROM parent_child_links WHERE child_id = ? AND parent_user_id = ? AND nursery_id = ?',
      row.invoice_child_id, ctx.userId, ctx.nurseryId);
    if (!linked) throw AppException.forbidden('غير مصرح: هذا الإيصال خاص بطفل غير مرتبط بحسابك');
  }
  const allPayments = await all<Row>(env, 'SELECT amount_piastres, is_reversal FROM child_fee_payments WHERE invoice_id = ?', row.invoice_id);
  const netPaid = calculateNetPaid(allPayments as any);
  const remaining = Math.max(0, Number(row.invoice_amount) - netPaid);
  return {
    receipt: {
      id: row.id,
      receipt_number: row.receipt_number,
      amount_piastres: row.amount_piastres,
      payment_date: row.payment_date,
      payment_method: row.payment_method,
      reference_no: row.reference_no ?? null,
      is_reversal: Number(row.is_reversal),
      reversal_reason: row.reversal_reason ?? null,
      created_at: row.created_at,
      invoice_id: row.invoice_id,
      invoice_number: row.invoice_number,
      invoice_title: row.invoice_title,
      invoice_total_piastres: row.invoice_amount,
      child_id: row.invoice_child_id,
      first_name: row.first_name,
      last_name: row.last_name,
      classroom_name: row.classroom_name ?? null,
      nursery_name: row.nursery_name,
      nursery_phone: row.nursery_phone ?? null,
      nursery_address: row.nursery_address ?? null,
      recorded_by_user_name: row.recorded_by_user_name,
      amountFormatted: formatEgp(Number(row.amount_piastres)),
      invoiceTotalFormatted: formatEgp(Number(row.invoice_amount)),
      remainingFormatted: formatEgp(remaining),
      netPaidFormatted: formatEgp(netPaid),
    },
  };
}
