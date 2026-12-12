import { Modal } from '../common/Modal';
import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { Invoice, Child } from '../../types';
import { apiFetch } from '../../services/api';
import { cairoDate } from '../../utils/daylight';
import { ReceiptModal } from '../common/ReceiptModal';
import { Toast } from '../common/Toast';
import { Plus, DollarSign, Printer, RotateCcw, CheckCircle, Clock, AlertCircle } from 'lucide-react';
import { validateIsoDate, validateTextField } from '../../utils/validation';

export const BillingManager: React.FC = () => {
  const { user } = useAuth();
  const nurseryId = user?.activeMembership?.nurseryId;

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [children, setChildren] = useState<Child[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  // Issue Invoice Modal
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState({
    childId: '',
    title: 'مصروفات شهر نوفمبر 2026',
    amountEgp: '2500',
    dueDate: cairoDate(new Date(), 10),
  });

  // Record Payment Modal
  const [selectedInvoiceForPay, setSelectedInvoiceForPay] = useState<Invoice | null>(null);
  const [paymentForm, setPaymentForm] = useState({
    amountEgp: '',
    paymentMethod: 'cash',
    referenceNo: '',
    paymentDate: cairoDate(),
  });

  // Reversal Modal
  const [showReversalModal, setShowReversalModal] = useState(false);
  const [reversalInvoiceId, setReversalInvoiceId] = useState('');
  const [reversalPaymentId, setReversalPaymentId] = useState('');
  const [reversalReason, setReversalReason] = useState('');

  // Receipt Modal
  const [activeReceiptNumber, setActiveReceiptNumber] = useState<string | null>(null);

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    if (!nurseryId) return;
    setLoading(true);
    try {
      const [invRes, childRes] = await Promise.all([
        apiFetch<{ invoices: Invoice[] }>(`/api/nurseries/${nurseryId}/invoices`),
        apiFetch<{ children: Child[] }>(`/api/nurseries/${nurseryId}/children?status=active`),
      ]);
      setInvoices(invRes.invoices);
      setChildren(childRes.children);
    } catch (err: any) {
      setError(err.message || 'فشل تحميل بيانات الرسوم');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [nurseryId]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceForm.childId) { setError('يرجى اختيار الطفل أولاً'); return; }
    const titleCheck = validateTextField(invoiceForm.title, 'وصف الفاتورة', { required: true, min: 2, max: 160 });
    if (!titleCheck.ok) { setError(titleCheck.error); return; }
    const amountEgp = parseFloat(invoiceForm.amountEgp);
    if (!Number.isFinite(amountEgp) || amountEgp < 1 || amountEgp > 500000) {
      setError('مبلغ الفاتورة يجب أن يكون بين 1 و 500,000 جنيه مصري');
      return;
    }
    const dueCheck = validateIsoDate(invoiceForm.dueDate, 'تاريخ الاستحقاق', { required: true });
    if (!dueCheck.ok) { setError(dueCheck.error); return; }

    setError('');
    setMessage('');
    try {
      const amountPiastres = Math.round(amountEgp * 100);
      await apiFetch(`/api/nurseries/${nurseryId}/invoices`, {
        method: 'POST',
        body: JSON.stringify({
          childId: invoiceForm.childId,
          title: titleCheck.value,
          amountPiastres,
          dueDate: dueCheck.value,
        }),
      });
      setMessage('تم إصدار الفاتورة بنجاح');
      setShowInvoiceModal(false);
      setInvoiceForm({
        childId: '',
        title: 'مصروفات شهر نوفمبر 2026',
        amountEgp: '2500',
        dueDate: cairoDate(new Date(), 10),
      });
      loadData();
    } catch (err: any) {
      setError(err.message || 'فشل إصدار الفاتورة');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoiceForPay) return;
    const amountEgp = parseFloat(paymentForm.amountEgp);
    const amountPiastres = Math.round(amountEgp * 100);
    if (!Number.isFinite(amountEgp) || amountPiastres <= 0) {
      setError('مبلغ السداد يجب أن يكون أكبر من صفر');
      return;
    }
    if (amountPiastres > selectedInvoiceForPay.remainingPiastres) {
      setError(`المبلغ أكبر من الرصيد المتبقي (${selectedInvoiceForPay.remainingFormatted})`);
      return;
    }

    setError('');
    setMessage('');
    try {
      const res = await apiFetch<any>(`/api/nurseries/${nurseryId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          invoiceId: selectedInvoiceForPay.id,
          amountPiastres,
          paymentMethod: paymentForm.paymentMethod,
          referenceNo: paymentForm.referenceNo,
          paymentDate: paymentForm.paymentDate,
        }),
      });
      setMessage(res.message || 'تم تسجيل الدفعة وإصدار الإيصال');
      setSelectedInvoiceForPay(null);
      // Offer viewing the receipt immediately
      setActiveReceiptNumber(res.receiptNumber);
      loadData();
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدفعة');
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    if (filterStatus === 'all') return true;
    return inv.status === filterStatus;
  });

  const totalInvoicedPiastres = invoices.reduce((sum, i) => sum + (i.status !== 'cancelled' ? i.amount_piastres : 0), 0);
  const totalPaidPiastres = invoices.reduce((sum, i) => sum + i.paid_piastres, 0);
  const totalOutstandingPiastres = Math.max(0, totalInvoicedPiastres - totalPaidPiastres);
  const selectedPaymentMaxEgp = Math.max(0.01, (selectedInvoiceForPay?.remainingPiastres ?? 0) / 100);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-neutral-900 tracking-tight">
            المصروفات وفواتير أولياء الأمور
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            إصدار الفواتير، التحصيل اليدوي (نقدي/إلكتروني)، طباعة الإيصالات، والرصيد المتبقي
          </p>
        </div>
        <button
          onClick={() => setShowInvoiceModal(true)}
          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition-colors flex items-center gap-1.5 shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>إصدار فاتورة جديدة</span>
        </button>
      </div>

      {message && <Toast message={message} onClose={() => setMessage('')} />}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <span className="text-neutral-500 text-xs block mb-1">إجمالي الفواتير الصادرة</span>
          <div className="text-2xl font-extrabold text-neutral-900 font-mono tabular-nums">
            {(totalInvoicedPiastres / 100).toLocaleString('en-US')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <span className="text-[13px] text-neutral-400 mt-1 block">لجميع الأطفال المقيدين</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <span className="text-neutral-500 text-xs block mb-1">إجمالي المحصل الفعلي</span>
          <div className="text-2xl font-extrabold text-emerald-700 font-mono tabular-nums">
            {(totalPaidPiastres / 100).toLocaleString('en-US')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <span className="text-[13px] text-emerald-600 mt-1 block">سداد مثبت بالإيصالات</span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <span className="text-neutral-500 text-xs block mb-1">الرصيد المتبقي للتحصيل</span>
          <div className="text-2xl font-extrabold text-amber-700 font-mono tabular-nums">
            {(totalOutstandingPiastres / 100).toLocaleString('en-US')} <span className="text-xs font-normal">ج.م</span>
          </div>
          <span className="text-[13px] text-amber-600 mt-1 block">مستحقات واجبة التحصيل</span>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 p-1 bg-white border border-neutral-200 rounded-xl text-xs w-fit">
        {[
          { id: 'all', label: 'جميع الفواتير' },
          { id: 'unpaid', label: 'غير مسددة' },
          { id: 'partial', label: 'سداد جزئي' },
          { id: 'paid', label: 'مدفوعة بالكامل' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilterStatus(tab.id)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
              filterStatus === tab.id ? 'bg-teal-50 text-teal-900 font-bold' : 'text-neutral-600 hover:text-neutral-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden shadow-xs">
        <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
          <h2 className="text-xs font-bold text-neutral-900">سجل الفواتير والمتحصلات</h2>
          <span className="text-[13px] text-neutral-500">{filteredInvoices.length} فاتورة</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-neutral-500">جاري تحميل الفواتير...</div>
        ) : filteredInvoices.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-400">لا توجد فواتير تطابق هذا التصنيف</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="mobile-records w-full text-start text-xs">
              <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                <tr>
                  <th scope="col" className="py-3 px-4 font-bold">رقم الفاتورة</th>
                  <th scope="col" className="py-3 px-4 font-bold">اسم الطفل والفصل</th>
                  <th scope="col" className="py-3 px-4 font-bold">الوصف</th>
                  <th scope="col" className="py-3 px-4 font-bold">القيمة الإجمالية</th>
                  <th scope="col" className="py-3 px-4 font-bold">المسدد</th>
                  <th scope="col" className="py-3 px-4 font-bold">المتبقي</th>
                  <th scope="col" className="py-3 px-4 font-bold">الحالة</th>
                  <th scope="col" className="py-3 px-4 font-bold text-end">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-neutral-700">
                {filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-neutral-50/50">
                    <td data-label="رقم الفاتورة" className="py-3 px-4 font-mono font-bold text-neutral-900"><div className="record-value">
                      {inv.invoice_number}
                    </div></td>
                    <td data-label="اسم الطفل والفصل" className="py-3 px-4"><div className="record-value">
                      <div className="font-bold text-neutral-900">
                        {inv.first_name} {inv.last_name}
                      </div>
                      <div className="text-[12px] text-neutral-500">{inv.classroom_name || 'بدون فصل'}</div>
                    </div></td>
                    <td data-label="الوصف" className="py-3 px-4 text-neutral-600 max-w-xs truncate" title={inv.title}><div className="record-value">
                      {inv.title}
                    </div></td>
                    <td data-label="القيمة الإجمالية" className="py-3 px-4 font-mono tabular-nums font-semibold text-neutral-900"><div className="record-value">
                      {inv.amountFormatted}
                    </div></td>
                    <td data-label="المسدد" className="py-3 px-4 font-mono tabular-nums text-emerald-700 font-medium"><div className="record-value">
                      {inv.paidFormatted}
                    </div></td>
                    <td data-label="المتبقي" className="py-3 px-4 font-mono tabular-nums font-bold text-amber-700"><div className="record-value">
                      {inv.remainingFormatted}
                    </div></td>
                    <td data-label="الحالة" className="py-3 px-4"><div className="record-value">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold text-[13px] ${
                          inv.status === 'paid'
                            ? 'text-emerald-700'
                            : inv.status === 'partial'
                            ? 'text-blue-700'
                            : 'text-rose-700'
                        }`}
                      >
                        {inv.status === 'paid' ? (
                          <CheckCircle className="w-3.5 h-3.5" />
                        ) : inv.status === 'partial' ? (
                          <Clock className="w-3.5 h-3.5" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5" />
                        )}
                        {inv.status === 'paid'
                          ? 'مسددة بالكامل'
                          : inv.status === 'partial'
                          ? 'مسددة جزئياً'
                          : 'غير مسددة'}
                      </span>
                    </div></td>
                    <td data-label="الإجراءات" className="py-3 px-4 text-end"><div className="record-value">
                      <div className="inline-flex items-center gap-2">
                        {inv.status !== 'paid' && inv.remainingPiastres > 0 && (
                          <button
                            onClick={() => {
                              setSelectedInvoiceForPay(inv);
                              setPaymentForm({
                                ...paymentForm,
                                amountEgp: (inv.remainingPiastres / 100).toFixed(2),
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-xs"
                          >
                            تحصيل دفعة
                          </button>
                        )}
                        {inv.paid_piastres > 0 && inv.latest_receipt_number && (
                          <button
                            onClick={() => setActiveReceiptNumber(inv.latest_receipt_number as string)}
                            className="px-2.5 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-semibold flex items-center gap-1"
                            title="عرض أحدث إيصال سداد"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>الإيصال</span>
                          </button>
                        )}
                      </div>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Issue Invoice */}
      {showInvoiceModal && (
        <Modal label="إصدار فاتورة" onClose={() => setShowInvoiceModal(false)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-neutral-900 shadow-xl border border-neutral-200">
            <h3 className="font-bold text-base text-neutral-900 mb-4 pb-2 border-b border-neutral-100">
              إصدار فاتورة رسوم جديدة لطفل
            </h3>
            <form onSubmit={handleCreateInvoice} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-1">الطفل المعني *</label>
                <select id="BillingManager-field-1"
                  required
                  value={invoiceForm.childId}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, childId: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="">اختر الطفل...</option>
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.first_name} {c.last_name} ({c.classroom_name || 'بدون فصل'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-2">بند الرسوم / الوصف *</label>
                <input id="BillingManager-field-2"
                  type="text"
                  required
                  placeholder="مصروفات شهر نوفمبر، رحلة مدرسية، زي موحد..."
                  value={invoiceForm.title}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, title: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-3">المبلغ (جنيه مصري) *</label>
                  <input id="BillingManager-field-3"
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={invoiceForm.amountEgp}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, amountEgp: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-4">تاريخ الاستحقاق *</label>
                  <input id="BillingManager-field-4"
                    type="date"
                    required
                    value={invoiceForm.dueDate}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, dueDate: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="px-3.5 py-2 rounded-xl text-neutral-600 hover:bg-neutral-100 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold"
                >
                  إصدار الفاتورة
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Modal: Record Payment */}
      {selectedInvoiceForPay && (
        <Modal label="تسجيل سداد" onClose={() => setSelectedInvoiceForPay(null)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-neutral-900 shadow-xl border border-neutral-200">
            <h3 className="font-bold text-base text-neutral-900 mb-2">
              تسجيل سداد يدوي للفاتورة {selectedInvoiceForPay.invoice_number}
            </h3>
            <p className="text-xs text-neutral-500 mb-4 pb-2 border-b border-neutral-100">
              الطفل: <span className="font-bold text-neutral-800">{selectedInvoiceForPay.first_name} {selectedInvoiceForPay.last_name}</span> · المتبقي: <span className="font-bold font-mono text-amber-700">{selectedInvoiceForPay.remainingFormatted}</span>
            </p>

            <form onSubmit={handleRecordPayment} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-5">المبلغ المحصل (جنيه مصري) *</label>
                <input id="BillingManager-field-5"
                  type="number"
                  required
                  min="0.01"
                  max={selectedPaymentMaxEgp.toFixed(2)}
                  step="0.01"
                  value={paymentForm.amountEgp}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amountEgp: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                  dir="ltr"
                />
                <span className="text-[13px] text-neutral-400 mt-0.5 block">
                  يمكن تسجيل سداد جزئي أو كامل حتى أقصى مبلغ متبقي ({selectedInvoiceForPay.remainingFormatted})
                </span>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-6">طريقة السداد *</label>
                <select id="BillingManager-field-6"
                  value={paymentForm.paymentMethod}
                  onChange={(e) => setPaymentForm({ ...paymentForm, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="cash">نقداً بالخزينة (Cash)</option>
                  <option value="instapay">انستاباي (InstaPay)</option>
                  <option value="vodafone_cash">فودافون كاش (Vodafone Cash)</option>
                  <option value="bank_transfer">تحويل بنكي</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="BillingManager-field-7">رقم المعاملة / المرجع (Reference No)</label>
                <input id="BillingManager-field-7"
                  type="text"
                  placeholder="مثال: CASH-0021 أو رقم معاملة انستاباي"
                  value={paymentForm.referenceNo}
                  onChange={(e) => setPaymentForm({ ...paymentForm, referenceNo: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                  dir="ltr"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setSelectedInvoiceForPay(null)}
                  className="px-3.5 py-2 rounded-xl text-neutral-600 hover:bg-neutral-100 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold"
                >
                  تأكيد الدفع وإصدار الإيصال
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Printable Receipt Modal */}
      {activeReceiptNumber && nurseryId && (
        <ReceiptModal
          nurseryId={nurseryId}
          receiptNumber={activeReceiptNumber}
          onClose={() => setActiveReceiptNumber(null)}
        />
      )}
    </div>
  );
};
