import { useCallback, useEffect, useState } from 'react';
import { Cloud, CloudLightning, CloudRain, CloudSun, Droplets, RefreshCw, Sun, Umbrella, Wind } from 'lucide-react';

const CAIRO_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=30.0444&longitude=31.2357&timezone=Africa%2FCairo&forecast_days=5&temperature_unit=celsius&wind_speed_unit=kmh&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max';

type ForecastResponse = {
  current: { temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number };
  daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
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

function arabicDay(date: string, index: number) {
  if (index === 0) return 'اليوم';
  if (index === 1) return 'غدًا';
  return new Intl.DateTimeFormat('ar-EG', { weekday: 'short', timeZone: 'Africa/Cairo' }).format(new Date(`${date}T12:00:00+02:00`));
}

export function WeatherForecast({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<ForecastResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadForecast = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(CAIRO_WEATHER_URL, { signal });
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
    void loadForecast(controller.signal);
    const refresh = window.setInterval(() => void loadForecast(), 30 * 60 * 1000);
    return () => { controller.abort(); window.clearInterval(refresh); };
  }, [loadForecast]);

  if (loading && !data) return <section className="weather-card weather-loading" aria-label="جاري تحميل الطقس"><CloudSun size={23} /><span>جارٍ تحميل طقس القاهرة…</span></section>;
  if (error && !data) return <section className="weather-card weather-error" role="status"><span>{error}</span><button className="weather-retry" onClick={() => void loadForecast()} aria-label="إعادة تحميل الطقس"><RefreshCw size={17} /></button></section>;
  if (!data) return null;

  const current = weatherSummary(data.current.weather_code);
  const CurrentIcon = current.icon;
  return <section className={`weather-card${compact ? ' weather-card-compact' : ''}`} aria-labelledby="weather-heading">
    <div className="weather-current">
      <div className="weather-heading"><span className="weather-kicker">طقس القاهرة الآن</span><span className="weather-location">القاهرة · مصر</span></div>
      <div className="weather-now"><span className="weather-icon"><CurrentIcon size={31} /></span><strong>{Math.round(data.current.temperature_2m)}°</strong><span className="weather-condition">{current.label}<small>إحساس {Math.round(data.current.apparent_temperature)}°</small></span></div>
      <div className="weather-metrics"><span><Umbrella size={14} /> {data.daily.precipitation_probability_max[0] || 0}% مطر</span><span><Wind size={14} /> {Math.round(data.current.wind_speed_10m)} كم/س</span></div>
    </div>
    {!compact && <div className="weather-days" id="weather-heading">
      {data.daily.time.map((date, index) => { const summary = weatherSummary(data.daily.weather_code[index]); const Icon = summary.icon; return <div className="weather-day" key={date}><span>{arabicDay(date, index)}</span><Icon size={19} /><strong>{Math.round(data.daily.temperature_2m_max[index])}° <small>{Math.round(data.daily.temperature_2m_min[index])}°</small></strong><em><Droplets size={12} /> {data.daily.precipitation_probability_max[index] || 0}%</em></div>; })}
    </div>}
    {!compact && <p className="weather-source">توقعات الأيام القادمة · Open-Meteo</p>}
  </section>;
}
