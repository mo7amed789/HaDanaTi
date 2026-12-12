import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../services/api';
import { Bus, Check, MapPin, Navigation, Plus, X } from 'lucide-react';
import type { Child } from '../../types';

interface StaffMember {
  user_id: string;
  full_name: string;
  role: string;
}

interface HomeDraft {
  label: string;
  lat: number | null;
  lng: number | null;
}

interface Props {
  nurseryId: string;
  isAdmin: boolean;
  selfId: string;
  onCreated: () => void;
}

export const TripCreateForm: React.FC<Props> = ({ nurseryId, isAdmin, selfId, onCreated }) => {
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<Child[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [direction, setDirection] = useState<'to_home' | 'to_nursery'>('to_home');
  const [vehicleLabel, setVehicleLabel] = useState('');
  const [driverId, setDriverId] = useState('');
  const [selected, setSelected] = useState<Record<string, HomeDraft>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    const requests: Promise<unknown>[] = [
      apiFetch<{ children: Child[] }>(`/api/nurseries/${nurseryId}/children?status=active`)
        .then((res) => setChildren(res.children))
        .catch((err) => setError(err instanceof Error ? err.message : 'تعذر تحميل الأطفال')),
    ];
    if (isAdmin) {
      requests.push(
        apiFetch<{ staff: StaffMember[] }>(`/api/nurseries/${nurseryId}/staff`)
          .then((res) => setStaff(res.staff.filter((member) => member.role === 'driver')))
          .catch(() => setStaff([])),
      );
    }
    Promise.all(requests).finally(() => setLoading(false));
  }, [open, nurseryId, isAdmin]);

  function toggleChild(child: Child) {
    setSelected((current) => {
      if (current[child.id]) {
        const next = { ...current };
        delete next[child.id];
        return next;
      }
      return {
        ...current,
        [child.id]: { label: child.home_label || '', lat: child.home_lat ?? null, lng: child.home_lng ?? null },
      };
    });
  }

  function updateHome(childId: string, patch: Partial<HomeDraft>) {
    setSelected((current) => ({ ...current, [childId]: { ...current[childId], ...patch } }));
  }

  function locate(childId: string) {
    if (!navigator.geolocation) {
      setError('المتصفح لا يدعم تحديد الموقع. اكتب العنوان يدويًا.');
      return;
    }
    setLocating(childId);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        updateHome(childId, { lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating('');
      },
      () => {
        setError('تعذر قراءة الموقع. اكتب العنوان يدويًا.');
        setLocating('');
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const childIds = Object.keys(selected);
    if (!childIds.length) return setError('اختر طفلًا واحدًا على الأقل');
    if (isAdmin && !driverId) return setError('اختر السائق');

    setSaving(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/trips`, {
        method: 'POST',
        body: JSON.stringify({
          childIds,
          driverUserId: isAdmin ? driverId : selfId,
          vehicleLabel: vehicleLabel.trim() || undefined,
          direction,
          homes: childIds.map((id) => ({ childId: id, ...selected[id] })),
        }),
      });
      setSelected({});
      setVehicleLabel('');
      setDriverId('');
      setOpen(false);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الرحلة');
    } finally {
      setSaving(false);
    }
  }

  const inputCls = 'w-full border border-neutral-300 rounded-xl px-3 py-2 text-xs bg-white';

  return (
    <section className="bg-white rounded-xl border border-neutral-200 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
            <Bus className="w-4 h-4 text-teal-600" /> إنشاء رحلة نقل
          </h2>
          <p className="text-[13px] text-neutral-500 mt-0.5">اختر الأطفال، واكتب عنوان منزل كل طفل مع الرحلة.</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="px-3 py-2 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white inline-flex items-center gap-1.5 shrink-0"
        >
          {open ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {open ? 'إغلاق' : 'رحلة جديدة'}
        </button>
      </div>

      {open && (
        <form onSubmit={submit} className="mt-4 space-y-4 text-xs">
          {error && <div className="form-error !my-0" role="alert">{error}</div>}
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block font-bold text-neutral-700">اتجاه الرحلة
              <select className={`${inputCls} mt-1.5`} value={direction} onChange={(e) => setDirection(e.target.value as 'to_home' | 'to_nursery')}>
                <option value="to_home">من الحضانة إلى البيت</option>
                <option value="to_nursery">من البيت إلى الحضانة</option>
              </select>
            </label>
            <label className="block font-bold text-neutral-700">الحافلة
              <input className={`${inputCls} mt-1.5`} value={vehicleLabel} onChange={(e) => setVehicleLabel(e.target.value)} placeholder="مثال: حافلة ١" />
            </label>
            {isAdmin ? (
              <label className="block font-bold text-neutral-700">السائق *
                <select className={`${inputCls} mt-1.5`} value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                  <option value="">اختر السائق…</option>
                  {staff.map((member) => (
                    <option key={member.user_id} value={member.user_id}>{member.full_name}</option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="block font-bold text-neutral-700">السائق
                <div className="mt-1.5 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200 font-medium text-neutral-700">أنت</div>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-bold text-neutral-700">الأطفال وعناوين منازلهم *</span>
              <span className="text-[12px] text-neutral-500">{Object.keys(selected).length} مختار</span>
            </div>
            {loading ? (
              <p className="text-[13px] text-neutral-500">جارٍ تحميل الأطفال…</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pe-1">
                {children.map((child) => {
                  const picked = selected[child.id];
                  return (
                    <div key={child.id} className={`rounded-xl border p-3 ${picked ? 'border-teal-300 bg-teal-50/40' : 'border-neutral-200'}`}>
                      <label className="flex items-center gap-2 font-bold text-neutral-800 cursor-pointer">
                        <input type="checkbox" checked={Boolean(picked)} onChange={() => toggleChild(child)} />
                        <span>{child.first_name} {child.last_name}</span>
                        {child.classroom_name && <small className="font-normal text-neutral-500">· {child.classroom_name}</small>}
                      </label>
                      {picked && (
                        <div className="mt-2 flex flex-col sm:flex-row gap-2">
                          <input
                            className={`${inputCls} flex-1`}
                            value={picked.label}
                            onChange={(e) => updateHome(child.id, { label: e.target.value })}
                            placeholder="عنوان المنزل: الشارع والحي"
                            aria-label={`عنوان منزل ${child.first_name}`}
                          />
                          <button
                            type="button"
                            onClick={() => locate(child.id)}
                            className="px-3 py-2 rounded-xl border border-neutral-300 bg-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0"
                          >
                            {picked.lat !== null ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Navigation className="w-3.5 h-3.5" />}
                            {locating === child.id ? 'جارٍ التحديد…' : picked.lat !== null ? 'الموقع محدد' : 'حدد الموقع'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {!children.length && <p className="text-[13px] text-neutral-500">لا يوجد أطفال مسجلون. سجّل طفلًا أولًا من صفحة الأطفال.</p>}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-neutral-100">
            <span className="text-[12px] text-neutral-500 inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> العنوان يُحفظ للرحلات القادمة.</span>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold disabled:opacity-50">
              {saving ? 'جارٍ الإنشاء…' : 'إنشاء الرحلة'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
