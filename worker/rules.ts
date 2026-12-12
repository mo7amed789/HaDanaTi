// Business rules ported from Domain/Rules/BillingRules.cs (same behavior).

export interface PaymentLike { amount_piastres: number; is_reversal: number | boolean }
export interface InvoiceBalance { amountPiastres: number; paidPiastres: number; remainingPiastres: number; status: string }

export function calculateNetPaid(payments: PaymentLike[]): number {
  return payments.reduce((sum, p) => sum + (p.is_reversal ? -p.amount_piastres : p.amount_piastres), 0);
}

export function computeInvoiceBalance(amountPiastres: number, status: string, payments: PaymentLike[]): InvoiceBalance {
  if (status === 'cancelled') return { amountPiastres, paidPiastres: 0, remainingPiastres: 0, status: 'cancelled' };
  const paid = Math.max(0, calculateNetPaid(payments));
  const remaining = Math.max(0, amountPiastres - paid);
  let newStatus = 'unpaid';
  if (remaining === 0 && paid > 0) newStatus = 'paid';
  else if (paid > 0 && remaining > 0) newStatus = 'partial';
  return { amountPiastres, paidPiastres: paid, remainingPiastres: remaining, status: newStatus };
}

export function formatEgp(piastres: number): string {
  const egp = (piastres / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${egp} ج.م`;
}

export const canEnrollChild = (currentActiveCount: number, planMaxChildren: number) =>
  currentActiveCount < planMaxChildren;

export function validateAttendanceCheckout(checkInTime: string | null | undefined, checkOutTime: string | null | undefined): string | null {
  if (!checkInTime) return 'الطفل لم يتم تسجيل حضوره بعد';
  if (!checkOutTime) return 'وقت الانصراف مطلوب';
  const parse = (t: string) => {
    const m = t.trim().match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const ci = parse(checkInTime);
  const co = parse(checkOutTime);
  if (ci !== null && co !== null) return co > ci ? null : 'وقت الانصراف يجب أن يكون بعد وقت الحضور';
  return checkOutTime > checkInTime ? null : 'وقت الانصراف يجب أن يكون بعد وقت الحضور';
}

export function haversineMeters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(s)));
}
