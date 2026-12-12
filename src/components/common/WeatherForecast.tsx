import { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, CloudLightning, CloudRain, CloudSun, Droplets, RefreshCw, Sun, Umbrella, Wind } from 'lucide-react';

type WeatherLocation = { lat: number; lon: number; city: string; country: string; isFallback: boolean };

const MIT_SALSAIL_LOCATION: WeatherLocation = { lat: 31.166667, lon: 31.8, city: 'ميت سلسيل', country: 'الدقهلية · مصر', isFallback: false };

type ForecastResponse = {
  timezone?: string;
  current: { temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number };
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] };
  hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; precipitation_probability: (number | null)[]; wind_speed_10m: number[] };
};

type WeatherSummary = { label: string; short: string; icon: typeof Sun };
function weatherSummary(code: number): WeatherSummary {
  if (code === 0) return { label: 'سماء صافية', short: 'صافي', icon: Sun };
  if (code <= 3) return { label: code === 1 ? 'غائم جزئيًا' : 'غائم', short: 'غائم', icon: CloudSun };
  if (code <= 48) return { label: 'ضباب خفيف', short: 'ضباب', icon: Cloud };
  if (code <= 67 || (code >= 80 && code <= 82)) return { label: 'أمطار متوقعة', short: 'مطر', icon: CloudRain };
  if (code <= 77) return { label: 'ثلوج خفيفة', short: 'ثلج', icon: Cloud };
  if (code >= 95) return { label: 'عواصف رعدية', short: 'عاصفة', icon: CloudLightning };
  return { label: 'طقس متقلب', short: 'متقلب', icon: Cloud };
}

function weatherVisualKind(code: number) {
  if (code === 0) return 'clear';
  if (code <= 3 || (code >= 45 && code <= 48)) return 'cloudy';
  if (code >= 95) return 'storm';
  if (code >= 51 && code <= 82) return 'rain';
  return 'cloudy';
}

function arabicDay(date: string, index: number, timeZone: string) {
  if (index === 0) return 'اليوم';
  if (index === 1) return 'غدًا';
  return new Intl.DateTimeFormat('ar-EG', { weekday: 'short', timeZone }).format(new Date(`${date}T12:00:00`));
}

function hourLabel(dateTime: string, timeZone: string) {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone }).format(new Date(dateTime));
}

function weatherUrl(location: WeatherLocation) {
  const params = new URLSearchParams({
    latitude: String(location.lat),
    longitude: String(location.lon),
    timezone: 'auto',
    forecast_days: '5',
    temperature_unit: 'celsius',
    wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    hourly: 'temperature_2m,weather_code,precipitation_probability,wind_speed_10m',
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

export function WeatherForecast({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [location] = useState<WeatherLocation>(MIT_SALSAIL_LOCATION);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const locationRef = useRef(location);
  locationRef.current = location;

  const loadForecast = useCallback(async (target: WeatherLocation, signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(weatherUrl(target), { signal });
      if (!response.ok) throw new Error('weather request failed');
      setData(await response.json() as ForecastResponse);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      setError('تعذر تحميل توقعات الطقس الآن');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadForecast(MIT_SALSAIL_LOCATION, controller.signal);
    const refresh = window.setInterval(() => void loadForecast(locationRef.current), 30 * 60 * 1000);
    return () => { controller.abort(); window.clearInterval(refresh); };
  }, [loadForecast]);

  const placeLabel = location.city || 'منطقتك';
  const placeSubLabel = location.country || location.city;
  const timeZone = data?.timezone || 'Africa/Cairo';

  if (loading && !data) return <section className="weather-card weather-loading" aria-label="جاري تحميل الطقس"><CloudSun size={23} /><span>جارٍ تحديد موقعك وتحميل الطقس…</span></section>;
  if (error && !data) return <section className="weather-card weather-error" role="status"><span>{error}</span><button className="weather-retry" onClick={() => void loadForecast(MIT_SALSAIL_LOCATION)} aria-label="إعادة تحميل الطقس"><RefreshCw size={17} /></button></section>;
  if (!data) return null;

  const today = data.daily.time[0];
  const nowKey = new Date().toISOString().slice(0, 13);
  const upcomingHours = data.hourly?.time
    ?.map((time, index) => ({ time, temperature: data.hourly.temperature_2m[index], code: data.hourly.weather_code[index], rain: data.hourly.precipitation_probability[index], wind: data.hourly.wind_speed_10m[index] }))
    .filter(hour => hour.time.startsWith(today) && hour.time.slice(0, 13) >= nowKey)
    .slice(0, 12) || [];
  const current = weatherSummary(data.current.weather_code);
  const CurrentIcon = current.icon;
  return <section className={`weather-card${compact ? ' weather-card-compact' : ''}`} aria-labelledby="weather-heading">
    <div className={`weather-visual weather-visual-${weatherVisualKind(data.current.weather_code)}`} aria-hidden="true"><span className="weather-visual-sun" /><span className="weather-visual-cloud weather-visual-cloud-one" /><span className="weather-visual-cloud weather-visual-cloud-two" /><span className="weather-visual-rain" /></div>
    <div className="weather-current">
      <div className="weather-heading"><span className="weather-kicker">طقس {placeLabel} الآن</span><span className="weather-location">{placeSubLabel}</span></div>
      <div className="weather-now"><span className="weather-icon"><CurrentIcon size={31} /></span><strong>{Math.round(data.current.temperature_2m)}°</strong><span className="weather-condition">{current.label}<small>إحساس {Math.round(data.current.apparent_temperature)}°</small></span></div>
      <div className="weather-metrics"><span><Umbrella size={14} /> {data.daily.precipitation_probability_max[0] || 0}% مطر</span><span><Wind size={14} /> {Math.round(data.current.wind_speed_10m)} كم/س</span></div>
    </div>
    {!compact && <div className="weather-days" id="weather-heading">
      {data.daily.time.map((date, index) => { const summary = weatherSummary(data.daily.weather_code[index]); const Icon = summary.icon; return <div className="weather-day" key={date}><span>{arabicDay(date, index, timeZone)}</span><Icon size={19} /><strong>{Math.round(data.daily.temperature_2m_max[index])}° <small>{Math.round(data.daily.temperature_2m_min[index])}°</small></strong><em><Droplets size={12} /> {data.daily.precipitation_probability_max[index] || 0}%</em></div>; })}
    </div>}
    {!compact && upcomingHours.length > 0 && <div className="weather-hours" aria-label="توقعات الطقس للساعات القادمة">
      <div className="weather-hours-heading"><strong>الساعات القادمة</strong><span>ساعة بساعة</span></div>
      <div className="weather-hours-scroll">
        {upcomingHours.map(hour => { const summary = weatherSummary(hour.code); const Icon = summary.icon; return <div className="weather-hour" key={hour.time}>
          <span>{hourLabel(hour.time, timeZone)}</span><Icon size={18} /><strong>{Math.round(hour.temperature)}°</strong><em><Droplets size={11} /> {hour.rain || 0}%</em><small><Wind size={11} /> {Math.round(hour.wind)} كم/س</small>
        </div>; })}
      </div>
    </div>}
    {!compact && <p className="weather-source">توقعات الأيام القادمة · Open-Meteo</p>}
  </section>;
}
