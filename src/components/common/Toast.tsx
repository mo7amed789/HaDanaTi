import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 15_000);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  return <div className="toast-notification" role="status" aria-live="polite">
    <CheckCircle2 size={17} aria-hidden="true" />
    <span>{message}</span>
    <button type="button" className="toast-close" onClick={onClose} aria-label="إغلاق الإشعار"><X size={16} /></button>
  </div>;
}
