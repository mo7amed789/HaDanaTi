import { Modal } from '../common/Modal';
import { Toast } from '../common/Toast';
import React, { useState, useEffect } from 'react';
import type { Nursery } from '../../types';
import { apiFetch } from '../../services/api';
import { Building2, Plus, DollarSign, Users, ShieldAlert, CheckCircle, Clock } from 'lucide-react';
import {
  isValidEmail,
  normalizeEmail,
  validateEgyptMobileField,
  validatePasswordStrength,
  validateSubdomain,
  validateTextField,
} from '../../utils/validation';

interface SaaSPlan {
  id: string;
  name: string;
  max_children: number;
  monthly_price_piastres: number;
  is_active: number;
}

const PLATFORM_CHILD_FEE_EGP = 10;

interface AuditLog {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  user_name: string;
  nursery_name?: string;
  created_at: string;
  details_json?: string;
}

export const PlatformOwnerDashboard: React.FC<{ activeSubTab: string }> = ({ activeSubTab }) => {
  const [stats, setStats] = useState<{
    totalNurseries: number;
    activeSubscriptions: number;
    totalRevenuePiastres: number;
    totalChildrenAcrossAllNurseries: number;
  } | null>(null);

  const [nurseries, setNurseries] = useState<Nursery[]>([]);
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Nursery Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newNursery, setNewNursery] = useState({
    name: '',
    subdomain: '',
    phone: '',
    address: '',
    city: 'القاهرة',
    planId: 'plan-starter',
    adminName: '',
    adminEmail: '',
    adminPhone: '',
    adminPassword: '',
  });

  // Record Subscription Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentData, setPaymentData] = useState({
    nurseryId: '',
    amountEgp: '0',
    paymentMethod: 'instapay',
    referenceNo: '',
    notes: '',
  });

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [statsRes, nurseriesRes, plansRes, logsRes] = await Promise.all([
        apiFetch<any>('/api/platform/stats'),
        apiFetch<{ nurseries: Nursery[] }>('/api/platform/nurseries'),
        apiFetch<{ plans: SaaSPlan[] }>('/api/platform/plans'),
        apiFetch<{ logs: AuditLog[] }>('/api/platform/audit-logs'),
      ]);
      setStats(statsRes);
      setNurseries(nurseriesRes.nurseries);
      setPlans(plansRes.plans);
      setAuditLogs(logsRes.logs);
    } catch (err: any) {
      setError(err.message || 'فشل تحميل بيانات منصة الإدارة');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateNursery = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameCheck = validateTextField(newNursery.name, 'اسم الحضانة', { required: true, min: 2, max: 120 });
    if (!nameCheck.ok) { setError(nameCheck.error); return; }
    const subCheck = validateSubdomain(newNursery.subdomain);
    if (!subCheck.ok) { setError(subCheck.error); return; }
    const adminNameCheck = validateTextField(newNursery.adminName, 'اسم المدير', { required: true, min: 2, max: 100 });
    if (!adminNameCheck.ok) { setError(adminNameCheck.error); return; }
    if (!isValidEmail(newNursery.adminEmail)) { setError('البريد الإلكتروني للمدير غير صالح'); return; }
    if (newNursery.adminPhone.trim()) {
      const phoneCheck = validateEgyptMobileField(newNursery.adminPhone, 'رقم موبايل المدير', false);
      if (!phoneCheck.ok) { setError(phoneCheck.error); return; }
    }
    if (newNursery.adminPassword.trim()) {
      const passCheck = validatePasswordStrength(newNursery.adminPassword, 8, 'كلمة مرور المدير');
      if (!passCheck.ok) { setError(passCheck.error); return; }
    }

    setError('');
    setMessage('');
    try {
      await apiFetch('/api/platform/nurseries', {
        method: 'POST',
        body: JSON.stringify({
          ...newNursery,
          name: nameCheck.value,
          subdomain: subCheck.value ?? '',
          adminName: adminNameCheck.value,
          adminEmail: normalizeEmail(newNursery.adminEmail),
        }),
      });
      setMessage('تم إنشاء الحضانة وتعيين المدير بنجاح');
      setShowCreateModal(false);
      loadData();
    } catch (err: any) {
      setError(err.message || 'فشل إنشاء الحضانة');
    }
  };

  const handleRecordSubscriptionPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentData.nurseryId) { setError('اختر الحضانة أولاً'); return; }
    const amountEgp = parseFloat(paymentData.amountEgp);
    if (!Number.isFinite(amountEgp) || amountEgp < 1) { setError('المبلغ يجب أن يكون 1 جنيه مصري على الأقل'); return; }
    const refCheck = validateTextField(paymentData.referenceNo, 'رقم الإيصال / المرجع', { required: true, min: 2, max: 100 });
    if (!refCheck.ok) { setError(refCheck.error); return; }

    setError('');
    setMessage('');
    try {
      const amountPiastres = Math.round(amountEgp * 100);
      await apiFetch('/api/platform/subscription-payments', {
        method: 'POST',
        body: JSON.stringify({
          nurseryId: paymentData.nurseryId,
          amountPiastres,
          paymentMethod: paymentData.paymentMethod,
          referenceNo: refCheck.value,
          notes: paymentData.notes,
        }),
      });
      setMessage('تم تسجيل سداد اشتراك الحضانة وتجديد الصلاحية');
      setShowPaymentModal(false);
      loadData();
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدفعة');
    }
  };

  const suggestedFeeFor = (nurseryId: string) => {
    const nursery = nurseries.find((item) => item.id === nurseryId);
    return nursery ? ((nursery.active_children_count || 0) * PLATFORM_CHILD_FEE_EGP).toFixed(2) : '0';
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-neutral-500">جاري تحميل بيانات المنصة...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & KPI strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-neutral-900 tracking-tight">
            لوحة إدارة المنصة (Platform Owner)
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            إدارة الحضانات المصرية، وحساب رسوم المنصة تلقائيًا حسب عدد الأطفال
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowPaymentModal(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 transition-colors flex items-center gap-1.5"
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>تسجيل سداد اشتراك</span>
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white transition-colors flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة حضانة جديدة</span>
          </button>
        </div>
      </div>

      {message && <Toast message={message} onClose={() => setMessage('')} />}

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 text-xs mb-1">
            <span>الحضانات المشتركة</span>
            <Building2 className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 font-mono tabular-nums">
            {stats?.totalNurseries || 0}
          </div>
          <div className="text-[13px] text-teal-700 font-medium mt-1">
            {stats?.activeSubscriptions || 0} اشتراك نشط حالياً
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 text-xs mb-1">
            <span>إجمالي الأطفال بالمنصة</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 font-mono tabular-nums">
            {stats?.totalChildrenAcrossAllNurseries || 0}
          </div>
          <div className="text-[13px] text-neutral-500 mt-1">
            عبر جميع الحضانات المسجلة
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 text-xs mb-1">
            <span>إيرادات الاشتراكات المحصلة</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 font-mono tabular-nums">
            {stats ? (stats.totalRevenuePiastres / 100).toLocaleString('en-US') : 0} <span className="text-xs font-normal">ج.م</span>
          </div>
          <div className="text-[13px] text-emerald-700 font-medium mt-1">
            رسوم اشتراكات شهرية مدفوعة
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 text-xs mb-1">
            <span>عزل أمني تام للمستأجرين</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-sm font-bold text-neutral-800 mt-1">
            مفصول بالكامل
          </div>
          <div className="text-[13px] text-neutral-500 mt-1">
            بيانات الأطفال محجوبة عن مدير المنصة
          </div>
        </div>
      </div>

      {/* Main Content Sections based on sub-tab */}
      {activeSubTab === 'platform_plans' ? (
        <div className="bg-white rounded-xl border border-neutral-200 p-6">
          <h2 className="text-sm font-bold text-neutral-900 mb-4">باقات الاشتراك الشهرية وسعة الأطفال</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div key={p.id} className="p-4 rounded-xl border border-neutral-200 bg-neutral-50/50 flex flex-col justify-between">
                <div>
                  <h3 className="font-bold text-sm text-neutral-900">{p.name}</h3>
                  <div className="mt-3 text-2xl font-extrabold font-mono text-teal-800">
                    ١٠ <span className="text-xs font-normal">ج.م / طفل / شهرياً</span>
                  </div>
                  <div className="mt-2 text-xs text-neutral-600 space-y-1">
                    <p>• الحد الأقصى للأطفال: <span className="font-bold font-mono">{p.max_children} طفل</span></p>
                    <p>• فصول ومعلمات غير محدودة</p>
                    <p>• إشعارات وتقارير يومية</p>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-neutral-200 text-[13px] text-teal-700 font-semibold">
                  باقة معتمدة ونشطة
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : activeSubTab === 'platform_audit' ? (
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
          <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
            <h2 className="text-xs font-bold text-neutral-900">سجل عمليات المنصة والتدقيق الأمني (Audit Log)</h2>
            <span className="text-[13px] text-neutral-500">آخر 100 عملية مسجلة</span>
          </div>
          <div className="overflow-x-auto">
            <table className="mobile-records w-full text-start text-xs">
              <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                <tr>
                  <th scope="col" className="py-2.5 px-4 font-bold">الوقت والتاريخ</th>
                  <th scope="col" className="py-2.5 px-4 font-bold">المنفذ</th>
                  <th scope="col" className="py-2.5 px-4 font-bold">الحضانة</th>
                  <th scope="col" className="py-2.5 px-4 font-bold">العملية</th>
                  <th scope="col" className="py-2.5 px-4 font-bold">الكيان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-neutral-700">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-neutral-50/60">
                    <td data-label="الوقت والتاريخ" className="py-2.5 px-4 font-mono tabular-nums text-neutral-500"><div className="record-value">{log.created_at.slice(0, 16).replace('T', ' ')}</div></td>
                    <td data-label="المنفذ" className="py-2.5 px-4 font-medium text-neutral-900"><div className="record-value">{log.user_name}</div></td>
                    <td data-label="الحضانة" className="py-2.5 px-4 text-neutral-600"><div className="record-value">{log.nursery_name || 'المنصة العامة'}</div></td>
                    <td data-label="العملية" className="py-2.5 px-4 font-mono text-[13px] text-teal-800"><div className="record-value">{log.action}</div></td>
                    <td data-label="الكيان" className="py-2.5 px-4 font-mono text-neutral-500"><div className="record-value">{log.entity_type}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Nurseries List (Default) */
        <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden shadow-xs">
          <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
            <h2 className="text-xs font-bold text-neutral-900">الحضانات المسجلة وحالة الاشتراكات</h2>
            <span className="text-[13px] text-neutral-500">{nurseries.length} حضانة مسجلة</span>
          </div>
          <div className="overflow-x-auto">
            <table className="mobile-records w-full text-start text-xs">
              <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                <tr>
                  <th scope="col" className="py-3 px-4 font-bold">الحضانة والمدينة</th>
                  <th scope="col" className="py-3 px-4 font-bold">المدير المسؤول</th>
                  <th scope="col" className="py-3 px-4 font-bold">باقة الاشتراك</th>
                  <th scope="col" className="py-3 px-4 font-bold">سعة الأطفال المستهلكة</th>
                  <th scope="col" className="py-3 px-4 font-bold">حالة الاشتراك</th>
                  <th scope="col" className="py-3 px-4 font-bold">نهاية الفترة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 text-neutral-700">
                {nurseries.map((n) => {
                  const used = n.active_children_count || 0;
                  const max = n.max_children || 15;
                  const ratio = Math.min(100, Math.round((used / max) * 100));

                  return (
                    <tr key={n.id} className="hover:bg-neutral-50/50">
                      <td data-label="الحضانة والمدينة" className="py-3 px-4"><div className="record-value">
                        <div className="font-bold text-neutral-900">{n.name}</div>
                        <div className="text-[13px] text-neutral-500 flex items-center gap-1.5 mt-0.5">
                          <span>{n.city}</span>
                          {n.subdomain && (
                            <>
                              <span>·</span>
                              <span className="font-mono">{n.subdomain}.hadanaty.eg</span>
                            </>
                          )}
                        </div>
                      </div></td>
                      <td data-label="المدير المسؤول" className="py-3 px-4"><div className="record-value">
                        <div className="font-medium text-neutral-900">{n.admin_name || 'غير محدد'}</div>
                        <div className="text-[13px] text-neutral-500 font-mono">{n.admin_email}</div>
                      </div></td>
                      <td data-label="باقة الاشتراك" className="py-3 px-4"><div className="record-value">
                        <div className="font-semibold text-teal-800">{n.plan_name || 'الأساسية'}</div>
                        <div className="text-[13px] text-neutral-500 font-mono tabular-nums">
                          <span className="text-teal-800">{((n.platform_monthly_fee_piastres || 0) / 100).toLocaleString('en-US')} ج.م / شهر</span>
                        </div>
                        <div className="text-[11px] text-neutral-500">{n.active_children_count || 0} طفل × ١٠ جنيه</div>
                      </div></td>
                      <td data-label="سعة الأطفال المستهلكة" className="py-3 px-4"><div className="record-value">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums font-bold text-neutral-900">
                            {used} / {max}
                          </span>
                          <span className="text-[12px] text-neutral-500">({ratio}%)</span>
                        </div>
                        <div className="w-28 bg-neutral-100 h-1.5 rounded-full overflow-hidden mt-1">
                          <div
                            className={`h-full ${ratio >= 90 ? 'bg-rose-500' : 'bg-teal-600'}`}
                            style={{ width: `${ratio}%` }}
                          />
                        </div>
                      </div></td>
                      <td data-label="حالة الاشتراك" className="py-3 px-4"><div className="record-value">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold text-[13px] ${
                            n.subscription_status === 'active'
                              ? 'text-emerald-700'
                              : n.subscription_status === 'past_due'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {n.subscription_status === 'active' ? (
                            <CheckCircle className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          {n.subscription_status === 'active'
                            ? 'نشط وساري'
                            : n.subscription_status === 'past_due'
                            ? 'متأخر السداد'
                            : 'معلق'}
                        </span>
                      </div></td>
                      <td data-label="نهاية الفترة" className="py-3 px-4 font-mono tabular-nums text-neutral-600"><div className="record-value">
                        {n.current_period_end || '—'}
                      </div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Create Nursery */}
      {showCreateModal && (
        <Modal label="إضافة حضانة" onClose={() => setShowCreateModal(false)}>
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 text-neutral-900 shadow-xl border border-neutral-200">
            <h3 className="font-bold text-base text-neutral-900 mb-4 pb-2 border-b border-neutral-100">
              تسجيل حضانة جديدة وتعيين المدير
            </h3>
            <form onSubmit={handleCreateNursery} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-1">اسم الحضانة *</label>
                <input id="PlatformOwnerDashboard-field-1"
                  type="text"
                  required
                  placeholder="مثال: حضانة براعم المستقبل"
                  value={newNursery.name}
                  onChange={(e) => setNewNursery({ ...newNursery, name: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-2">النطاق الفرعي (Subdomain)</label>
                  <input id="PlatformOwnerDashboard-field-2"
                    type="text"
                    placeholder="baraem"
                    value={newNursery.subdomain}
                    onChange={(e) => setNewNursery({ ...newNursery, subdomain: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-3">المدينة</label>
                  <input id="PlatformOwnerDashboard-field-3"
                    type="text"
                    value={newNursery.city}
                    onChange={(e) => setNewNursery({ ...newNursery, city: e.target.value })}
                    className="w-full px-3 py-2 border border-neutral-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-4">باقة الاشتراك وسعة الأطفال *</label>
                <select id="PlatformOwnerDashboard-field-4"
                  value={newNursery.planId}
                  onChange={(e) => setNewNursery({ ...newNursery, planId: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (حتى {p.max_children} طفل) — ١٠ ج.م لكل طفل شهريًا
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 border-t border-neutral-100">
                <p className="font-bold text-neutral-800 mb-2">بيانات حساب مدير الحضانة:</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-neutral-600 mb-1" htmlFor="PlatformOwnerDashboard-field-5">اسم المدير *</label>
                    <input id="PlatformOwnerDashboard-field-5"
                      type="text"
                      required
                      placeholder="أ. سامح عبد الله"
                      value={newNursery.adminName}
                      onChange={(e) => setNewNursery({ ...newNursery, adminName: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-neutral-600 mb-1" htmlFor="PlatformOwnerDashboard-field-6">البريد الإلكتروني *</label>
                    <input id="PlatformOwnerDashboard-field-6"
                      type="email"
                      required
                      placeholder="sameh@baraem.eg"
                      value={newNursery.adminEmail}
                      onChange={(e) => setNewNursery({ ...newNursery, adminEmail: e.target.value })}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 rounded-xl text-neutral-600 hover:bg-neutral-100 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold"
                >
                  حفظ وإنشاء الحضانة
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {/* Modal: Record Subscription Payment */}
      {showPaymentModal && (
        <Modal label="سداد الاشتراك" onClose={() => setShowPaymentModal(false)}>
          <div className="bg-white rounded-2xl max-w-md w-full p-6 text-neutral-900 shadow-xl border border-neutral-200">
            <h3 className="font-bold text-base text-neutral-900 mb-4 pb-2 border-b border-neutral-100">
              تسجيل سداد اشتراك شهري للحضانة
            </h3>
            <form onSubmit={handleRecordSubscriptionPayment} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-7">الحضانة المشتركة *</label>
                <select id="PlatformOwnerDashboard-field-7"
                  required
                  value={paymentData.nurseryId}
                  onChange={(e) => { const nurseryId = e.target.value; setPaymentData({ ...paymentData, nurseryId, amountEgp: suggestedFeeFor(nurseryId) }); }}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="">اختر الحضانة...</option>
                  {nurseries.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name} ({n.plan_name || 'باقة'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-8">المبلغ المسدد (بالجنيه المصري) *</label>
                <p className="text-[11px] text-teal-700 mb-1">المبلغ المقترح = عدد الأطفال النشطين × ١٠ جنيه شهريًا</p>
                <input id="PlatformOwnerDashboard-field-8"
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={paymentData.amountEgp}
                  onChange={(e) => setPaymentData({ ...paymentData, amountEgp: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-9">طريقة السداد *</label>
                <select id="PlatformOwnerDashboard-field-9"
                  value={paymentData.paymentMethod}
                  onChange={(e) => setPaymentData({ ...paymentData, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl bg-white"
                >
                  <option value="instapay">انستاباي (InstaPay)</option>
                  <option value="bank_transfer">تحويل بنكي</option>
                  <option value="vodafone_cash">فودافون كاش</option>
                  <option value="manual_cash">نقداً باليد</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-10">رقم الإيصال / المرجع البنكي *</label>
                <input id="PlatformOwnerDashboard-field-10"
                  type="text"
                  required
                  placeholder="مثال: INSTA-99214"
                  value={paymentData.referenceNo}
                  onChange={(e) => setPaymentData({ ...paymentData, referenceNo: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl font-mono text-end"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block font-bold text-neutral-700 mb-1" htmlFor="PlatformOwnerDashboard-field-11">ملاحظات إضافية</label>
                <input id="PlatformOwnerDashboard-field-11"
                  type="text"
                  placeholder="اشتراك شهر نوفمبر 2026"
                  value={paymentData.notes}
                  onChange={(e) => setPaymentData({ ...paymentData, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="px-3.5 py-2 rounded-xl text-neutral-600 hover:bg-neutral-100 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold"
                >
                  تسجيل الدفعة وتمديد الصلاحية
                </button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
};
