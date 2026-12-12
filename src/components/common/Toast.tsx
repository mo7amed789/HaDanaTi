import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export function Toast({ message, onClose, variant = 'success' }: { message: string; onClose: () => void; variant?: 'success' | 'error' }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 15_000);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  return <div className={`toast-notification toast-notification-${variant}`} role={variant === 'error' ? 'alert' : 'status'} aria-live="polite">
    {variant === 'error' ? <AlertCircle size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
    <span>{message}</span>
    <button type="button" className="toast-close" onClick={onClose} aria-label="إغلاق الإشعار"><X size={16} /></button>
  </div>;
}
