import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../services/api';
import { Bus, MapPin, PlayCircle, Square, CheckCircle2, Users, Radio, Navigation, Sparkles } from 'lucide-react';

interface TripListItem {
  id: string;
  status: 'not_started' | 'on_the_way' | 'arrived';
  direction: string;
  vehicle_label?: string | null;
  driver_name: string;
  children_count: number;
  positions_count: number;
  started_at?: string | null;
}

interface TripDetail {
  trip: { id: string; status: string; vehicleLabel?: string | null; startedAt?: string | null; driverName?: string | null };
  tripChildren: Array<{ id: string; firstName: string; lastName: string; classroomName?: string | null; home?: { label?: string | null } | null }>;
  trail: Array<[number, number]>;
  lastPosition?: { lat: number; lng: number; recorded_at: string } | null;
}

export const TripDriverView: React.FC = () => {
  const { user } = useAuth();
  const nurseryId = user?.activeMembership?.nurseryId;

  const [trips, setTrips] = useState<TripListItem[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<TripDetail | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [demoRunning, setDemoRunning] = useState(false);

  const watchId = useRef<number | null>(null);
  const lastSent = useRef<number>(0);

  const loadTrips = async () => {
    if (!nurseryId) return;
    try {
      const res = await apiFetch<{ trips: TripListItem[] }>(`/api/nurseries/${nurseryId}/trips`);
      setTrips(res.trips);
      if (!selectedId && res.trips[0]) setSelectedId(res.trips[0].id);
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل الرحلات');
    }
  };

  const loadDetail = async (tripId: string) => {
    if (!nurseryId || !tripId) return;
    try {
      setDetail(await apiFetch<TripDetail>(`/api/nurseries/${nurseryId}/trips/${tripId}`));
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل الرحلة');
    }
  };

  useEffect(() => { loadTrips(); }, [nurseryId]);
  useEffect(() => { if (selectedId) loadDetail(selectedId); }, [selectedId, nurseryId]);
  useEffect(() => {
    if (!detail?.trip.id) return;
    const t = setInterval(() => loadDetail(detail.trip.id), 5000);
    return () => clearInterval(t);
  }, [detail?.trip.id]);

  useEffect(() => () => stopGps(), []);

  function stopGps() {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
  }

  /** Real GPS: the browser only allows geolocation on https:// or localhost. */
  const startGps = () => {
    if (!detail) return;
    if (!navigator.geolocation) {
      setError('المتصفح لا يدعم تحديد الموقع. استخدم زر العرض التجريبي.');
      return;
    }
    setMessage('جاري قراءة موقعك من الـ GPS...');
    watchId.current = navigator.geolocation.watchPosition(
      async (pos) => {
        setAccuracy(Math.round(pos.coords.accuracy));
        // throttle: one position every 12 seconds
        if (Date.now() - lastSent.current < 12000) return;
        lastSent.current = Date.now();
        try {
          await apiFetch(`/api/nurseries/${nurseryId}/trips/${detail.trip.id}/positions`, {
            method: 'POST',
            body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          });
          setSentCount((c) => c + 1);
          setMessage('موقعك بيتبعت لأولياء الأمور كل ١٢ ثانية');
        } catch (err: any) {
          setError(err.message || 'تعذر إرسال الموقع');
        }
      },
      (err) => {
        setError(
          err.code === 1
            ? 'المتصفح رفض صلاحية الموقع. لازم تفتح النظام على https أو localhost، أو استخدم العرض التجريبي.'
            : 'تعذر تحديد موقعك. استخدم زر العرض التجريبي.'
        );
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  };

  const act = async (path: string, ok: string) => {
    if (!detail) return;
    setSending(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/trips/${detail.trip.id}/${path}`, { method: 'POST' });
      setMessage(ok);
      await loadDetail(detail.trip.id);
      await loadTrips();
    } catch (err: any) {
      setError(err.message || 'تعذر تنفيذ العملية');
    } finally {
      setSending(false);
    }
  };

  const startDemo = async () => {
    if (!detail) return;
    setSending(true);
    setError('');
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/trips/${detail.trip.id}/demo/start`, { method: 'POST' });
      setDemoRunning(true);
      setMessage('العرض التجريبي شغال — افتح شاشة ولي الأمر وشوف العربية بتتحرك.');
      await loadDetail(detail.trip.id);
      await loadTrips();
    } catch (err: any) {
      setError(err.message || 'تعذر تشغيل العرض التجريبي');
    } finally {
      setSending(false);
    }
  };

  const statusLabel = (s: string) =>
    s === 'on_the_way' ? 'في الطريق' : s === 'arrived' ? 'وصلت' : 'لم تبدأ';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-neutral-900 tracking-tight">رحلات النقل المدرسي</h1>
        <p className="text-xs text-neutral-500 mt-0.5">
          اختار الرحلة، ابدأها، وموقعك بيوصل لأولياء أمور الأطفال على الخريطة لحظة بلحظة.
        </p>
      </div>

      {message && <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-medium">{message}</div>}
      {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* trip list */}
        <div className="bg-white rounded-xl border border-neutral-200 p-4">
          <h2 className="text-xs font-bold text-neutral-900 mb-3 pb-2 border-b border-neutral-100 flex items-center gap-1.5">
            <Bus className="w-4 h-4 text-teal-600" /> رحلات اليوم
          </h2>
          {trips.length === 0 ? (
            <p className="text-[11px] text-neutral-400 text-center py-6">لا توجد رحلات مسجلة</p>
          ) : (
            <div className="space-y-2">
              {trips.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className={`w-full text-right p-3 rounded-xl border transition-colors ${
                    selectedId === t.id ? 'border-teal-400 bg-teal-50/40' : 'border-neutral-200 hover:bg-neutral-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-900">{t.vehicle_label || 'حافلة الحضانة'}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                      t.status === 'on_the_way'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : t.status === 'arrived'
                          ? 'text-neutral-600 bg-neutral-100 border-neutral-200'
                          : 'text-amber-700 bg-amber-50 border-amber-200'
                    }`}>
                      {statusLabel(t.status)}
                    </span>
                  </div>
                  <div className="text-[10px] text-neutral-500 mt-1 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1"><Users className="w-3 h-3" /> {t.children_count} أطفال</span>
                    <span>·</span>
                    <span>{t.direction === 'to_nursery' ? 'جاي للحضانة' : 'رايح للبيت'}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* trip detail */}
        <div className="lg:col-span-2 space-y-4">
          {!detail ? (
            <div className="bg-white rounded-xl border border-neutral-200 p-8 text-center text-xs text-neutral-400">
              اختار رحلة من القائمة
            </div>
          ) : (
            <>
              <div className="bg-white rounded-xl border border-neutral-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-neutral-900">{detail.trip.vehicleLabel || 'حافلة الحضانة'}</div>
                    <div className="text-[11px] text-neutral-500 mt-0.5">
                      {detail.tripChildren.length} أطفال · السواق/المرافق: {detail.trip.driverName}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => act('start', 'بدأت الرحلة')}
                      disabled={sending || detail.trip.status !== 'not_started'}
                      className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <PlayCircle className="w-4 h-4" /> بدء الرحلة
                    </button>
                    <button
                      onClick={() => act('arrive', 'تم إنهاء الرحلة')}
                      disabled={sending || detail.trip.status !== 'on_the_way'}
                      className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-900 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" /> إنهاء الرحلة
                    </button>
                    <button
                      onClick={startDemo}
                      disabled={sending}
                      className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      title="عرض بدون GPS وبدون سواق"
                    >
                      <Sparkles className="w-4 h-4" /> عرض تجريبي
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <div className="text-[10px] font-bold text-neutral-600 mb-2 flex items-center gap-1">
                      <Radio className="w-3 h-3 text-teal-600" /> إرسال الموقع الحقيقي (GPS)
                    </div>
                    <p className="text-[10px] text-neutral-500 leading-relaxed mb-2">
                      بيشتغل على localhost أو https فقط. لو المتصفح رفض الصلاحية، استخدم العرض التجريبي.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={startGps}
                        disabled={detail.trip.status === 'not_started'}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-800 text-[11px] font-bold disabled:opacity-40"
                      >
                        تشغيل الـ GPS
                      </button>
                      <button
                        onClick={() => { stopGps(); setMessage('تم إيقاف إرسال الموقع'); }}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-neutral-300 text-neutral-800 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Square className="w-3 h-3" /> إيقاف
                      </button>
                    </div>
                    <div className="text-[10px] text-neutral-500 mt-2 font-mono">
                      إشارات مرسلة: {sentCount}{accuracy !== null ? ` · دقة ${accuracy} م` : ''}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <div className="text-[10px] font-bold text-neutral-600 mb-2 flex items-center gap-1">
                      <Navigation className="w-3 h-3 text-teal-600" /> آخر موقع مسجل
                    </div>
                    {detail.lastPosition ? (
                      <>
                        <div className="text-[11px] text-neutral-700 font-mono" dir="ltr">
                          {detail.lastPosition.lat.toFixed(5)}, {detail.lastPosition.lng.toFixed(5)}
                        </div>
                        <div className="text-[10px] text-neutral-500 mt-1">
                          {new Date(detail.lastPosition.recorded_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </>
                    ) : (
                      <div className="text-[11px] text-neutral-400">لا يوجد موقع بعد</div>
                    )}
                    <div className="text-[10px] text-neutral-400 mt-2">{detail.trail.length} نقطة في المسار</div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-neutral-200 p-4">
                <h3 className="text-xs font-bold text-neutral-900 mb-3 pb-2 border-b border-neutral-100 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-teal-600" /> الأطفال في الرحلة
                </h3>
                <div className="space-y-2">
                  {detail.tripChildren.map((c) => (
                    <div key={c.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-neutral-50 border border-neutral-100">
                      <span className="font-bold text-neutral-900">{c.firstName} {c.lastName}</span>
                      <span className="text-[10px] text-neutral-500">{c.home?.label || c.classroomName || '—'}</span>
                    </div>
                  ))}
                </div>
              </div>

              {demoRunning && (
                <div className="text-[10px] text-neutral-500">
                  العرض التجريبي بيبعت نقطة كل ٢.٥ ثانية ويقف لوحده عند الوصول.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
