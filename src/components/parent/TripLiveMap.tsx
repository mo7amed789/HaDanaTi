import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiFetch } from '../../services/api';
import { Bus, Home, Navigation, PlayCircle, RefreshCw, ShieldCheck, Clock } from 'lucide-react';

interface TripChild {
  id: string;
  firstName: string;
  lastName: string;
  classroomName?: string | null;
  home: { lat: number; lng: number; label?: string | null } | null;
  distanceToHomeMeters: number | null;
  nearHome: boolean;
}

interface TripState {
  trip: {
    id: string;
    status: 'not_started' | 'on_the_way' | 'arrived';
    direction: string;
    vehicleLabel?: string | null;
    startedAt?: string | null;
    endedAt?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
  } | null;
  tripChildren?: TripChild[];
  trail?: Array<[number, number]>;
  lastPosition?: { lat: number; lng: number; recorded_at: string } | null;
  distanceToHomeMeters?: number | null;
  nearHome?: boolean;
  nearHomeThresholdMeters?: number;
  retentionHours?: number;
}

const busIcon = L.divIcon({
  className: '',
  html: `<div style="width:38px;height:38px;border-radius:9999px;background:#0d9488;border:3px solid #fff;box-shadow:0 6px 16px rgba(13,148,136,.45);display:flex;align-items:center;justify-content:center"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg></div>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});
const homeIcon = L.divIcon({
  className: '',
  html: `<div style="width:34px;height:34px;border-radius:9999px;background:#f59e0b;border:3px solid #fff;box-shadow:0 4px 12px rgba(245,158,11,.4);display:flex;align-items:center;justify-content:center"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg></div>`,
  iconSize: [34, 34],
  iconAnchor: [17, 17],
});

export const TripLiveMap: React.FC<{ nurseryId: string; childId?: string; childName?: string }> = ({
  nurseryId,
  childId,
  childName,
}) => {
  const [data, setData] = useState<TripState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const trailRef = useRef<L.Polyline | null>(null);
  const busRef = useRef<L.Marker | null>(null);
  const homeRef = useRef<L.Marker | null>(null);
  const fittedForTrip = useRef<string>('');

  const load = async () => {
    try {
      const q = childId ? `?childId=${childId}` : '';
      const res = await apiFetch<TripState & { children: unknown[] }>(`/api/nurseries/${nurseryId}/parent/trips${q}`);
      setData(res);
      setError('');
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل حالة الرحلة');
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 3000); // refreshes every 3s while the screen is open
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nurseryId, childId]);

  // init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { zoomControl: true, attributionControl: true }).setView([30.0876, 31.3342], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 250);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // draw trail / markers on every refresh
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !data?.trip) return;
    map.invalidateSize();

    const trail = data.trail || [];
    const last = data.lastPosition;
    const focus = data.tripChildren?.find((c) => c.id === (childId || data.tripChildren?.[0]?.id)) || data.tripChildren?.[0];
    const home = focus?.home;

    if (home) {
      if (!homeRef.current) {
        homeRef.current = L.marker([home.lat, home.lng], { icon: homeIcon }).addTo(map).bindTooltip('عنوان المنزل');
      } else {
        homeRef.current.setLatLng([home.lat, home.lng]);
      }
    }

    if (trail.length > 0) {
      if (!trailRef.current) {
        trailRef.current = L.polyline(trail, { color: '#0d9488', weight: 5, opacity: 0.85 }).addTo(map);
      } else {
        trailRef.current.setLatLngs(trail);
      }
    }

    if (last) {
      if (!busRef.current) {
        busRef.current = L.marker([last.lat, last.lng], { icon: busIcon }).addTo(map);
      } else {
        busRef.current.setLatLng([last.lat, last.lng]);
      }
      const points: L.LatLngExpression[] = trail.length ? [...trail, [last.lat, last.lng]] : [[last.lat, last.lng]];
      if (home) points.push([home.lat, home.lng]);
      if (fittedForTrip.current !== data.trip.id) {
        map.fitBounds(L.latLngBounds(points as L.LatLngExpression[]).pad(0.35), { maxZoom: 15, animate: false });
        fittedForTrip.current = data.trip.id;
      } else if (!map.getBounds().pad(-0.15).contains([last.lat, last.lng])) {
        map.panTo([last.lat, last.lng], { animate: true });
      }
    } else if (home) {
      map.setView([home.lat, home.lng], 15, { animate: false });
    }
  }, [data, childId]);

  const startDemo = async () => {
    if (!data?.trip) return;
    setBusy(true);
    try {
      await apiFetch(`/api/nurseries/${nurseryId}/trips/${data.trip.id}/demo/start`, {
        method: 'POST',
        body: JSON.stringify({ childId }),
      });
      await load();
    } catch (err: any) {
      setError(err.message || 'تعذر تشغيل العرض التجريبي');
    } finally {
      setBusy(false);
    }
  };

  const secondsAgo = data?.lastPosition
    ? Math.max(0, Math.round((Date.now() - new Date(data.lastPosition.recorded_at).getTime()) / 1000))
    : null;

  const watchedChild = data?.tripChildren?.find((c) => c.id === (childId || data.tripChildren?.[0]?.id)) || data?.tripChildren?.[0];
  const status = data?.trip?.status;
  const near = Boolean(data?.nearHome);
  const distance = data?.distanceToHomeMeters;

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="bg-white rounded-xl border border-neutral-200 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
              <Navigation className="w-4 h-4 text-teal-600" />
              <span>تتبع الحافلة المباشر</span>
              {status === 'on_the_way' && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> مباشر
                </span>
              )}
            </h2>
            <p className="text-[11px] text-neutral-500 mt-1">
              {childName ? `رحلة ${childName}` : 'رحلة الطفل'} · {data?.trip?.vehicleLabel || 'حافلة الحضانة'}
              {data?.trip?.driverName ? ` · ${data.trip.driverName}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {secondsAgo !== null && (
              <span className="text-[10px] text-neutral-500 font-mono inline-flex items-center gap-1">
                <Clock className="w-3 h-3" /> آخر إشارة قبل {secondsAgo} ثانية
              </span>
            )}
            <button
              onClick={() => { load(); setTick((t) => t + 1); }}
              className="px-2.5 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-xs font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> تحديث
            </button>
          </div>
        </div>
      </div>

      {/* proximity banner */}
      {near && status === 'on_the_way' && (
        <div className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-4 flex items-center gap-4">
          <div className="relative w-12 h-12 shrink-0">
            <span className="absolute inset-0 rounded-full bg-emerald-400/40 animate-ping" />
            <span className="relative w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/></svg></span>
          </div>
          <div>
            <div className="text-base font-extrabold text-emerald-900">قرب يوصلك</div>
            <div className="text-xs text-emerald-800 mt-0.5">
              الحافلة على بعد {distance} متر من البيت تقريباً — يرجى الاستعداد لاستلام {childName || 'الطفل'}.
            </div>
          </div>
        </div>
      )}

      {/* status cards */}
      {!data?.trip ? (
        <div className="bg-white rounded-xl border border-neutral-200 p-8 text-center">
          <Bus className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
          <p className="text-xs text-neutral-500">لا توجد رحلة مسجلة للطفل اليوم</p>
          <p className="text-[11px] text-neutral-400 mt-1">تظهر الرحلة هنا بمجرد أن تبدأ الحافلة.</p>
        </div>
      ) : status === 'not_started' ? (
        <div className="bg-white rounded-xl border border-neutral-200 p-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div className="text-sm font-bold text-neutral-900">الحافلة لم تبدأ بعد</div>
              <p className="text-[11px] text-neutral-500 mt-1">
                لما السواق/المرافق يبدأ الرحلة، هتشوف العربية بتتحرك على الخريطة هنا لحظة بلحظة.
              </p>
            </div>
            <button
              onClick={startDemo}
              disabled={busy}
              className="px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <PlayCircle className="w-4 h-4" /> {busy ? 'جاري التشغيل...' : 'تشغيل عرض تجريبي'}
            </button>
          </div>
        </div>
      ) : null}

      {/* map */}
      <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden shadow-xs">
        <div className="relative">
          <div ref={containerRef} dir="ltr" className="h-[420px] w-full bg-neutral-100" />
          {!data?.trip && (
            <div className="absolute inset-0 flex items-center justify-center bg-neutral-100/85">
              <div className="text-center">
                <Bus className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
                <p className="text-xs text-neutral-500">الخريطة هتظهر هنا لما الرحلة تبدأ</p>
              </div>
            </div>
          )}
        </div>
        <div className="p-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600 border-t border-neutral-100">
          <span className="inline-flex items-center gap-3">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> الحافلة</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> البيت</span>
            {distance != null && <span className="font-mono">المتبقي: {distance} م</span>}
          </span>
          <span className="text-neutral-400">© OpenStreetMap</span>
        </div>
      </div>

      {/* driver / status line */}
      {data?.trip && status !== 'not_started' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="text-[10px] text-neutral-500">حالة الرحلة</div>
            <div className="text-sm font-bold text-neutral-900 mt-1">
              {status === 'arrived' ? 'وصلت — تم تسليم الأطفال' : 'في الطريق'}
            </div>
            <div className="text-[10px] text-neutral-400 mt-1">
              {data.trip.startedAt ? `بدأت ${new Date(data.trip.startedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="text-[10px] text-neutral-500">السواق / المرافق</div>
            <div className="text-sm font-bold text-neutral-900 mt-1">{data.trip.driverName || '—'}</div>
            <div className="text-[10px] text-neutral-400 font-mono mt-1" dir="ltr">{data.trip.driverPhone || ''}</div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 p-4">
            <div className="text-[10px] text-neutral-500">الموقع</div>
            <div className="text-sm font-bold text-neutral-900 mt-1 inline-flex items-center gap-1">
              <Home className="w-3.5 h-3.5 text-amber-600" />
              {watchedChild?.home?.label || 'عنوان المنزل المسجل'}
            </div>
            <div className="text-[10px] text-neutral-400 mt-1">{distance != null ? `المسافة ${distance} متر` : ''}</div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
      )}

      <div className="flex items-center gap-1.5 text-[10px] text-neutral-400">
        <ShieldCheck className="w-3 h-3" />
        <span>
          الموقع بيتسجل أثناء الرحلة فقط، وبيتحذف بعد {data?.retentionHours ?? 24} ساعة من انتهائها. ولي الأمر بيشوف رحلة ابنه بس.
        </span>
      </div>
    </div>
  );
};
