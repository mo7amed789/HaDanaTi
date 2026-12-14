import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, LoaderCircle } from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { Notification } from '../../types';

type NotificationResponse = { notifications: Notification[]; unreadCount: number };

function relativeTime(value: string) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'الآن';
  if (seconds < 3600) return `منذ ${Math.floor(seconds / 60)} دقيقة`;
  if (seconds < 86400) return `منذ ${Math.floor(seconds / 3600)} ساعة`;
  return `منذ ${Math.floor(seconds / 86400)} يوم`;
}

export const NotificationBell: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [shift, setShift] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Keep the panel inside the screen. It hangs from the bell, which can sit near an edge.
  useLayoutEffect(() => {
    if (!open) { setShift(0); return; }
    const menu = menuRef.current;
    if (!menu) return;
    // Measure the untransformed panel, so a second run cannot double the shift.
    menu.style.transform = 'none';
    const rect = menu.getBoundingClientRect();
    const margin = 8;
    const overRight = rect.right - (window.innerWidth - margin);
    const overLeft = margin - rect.left;
    setShift(overRight > 0 ? -overRight : overLeft > 0 ? overLeft : 0);
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await apiFetch<NotificationResponse>('/api/notifications?limit=30', { signal });
      setItems(result.notifications || []); setUnreadCount(result.unreadCount || 0); setError('');
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'تعذر تحميل الإشعارات');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController(); void load(controller.signal);
    const timer = window.setInterval(() => void load(), 60000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);

  async function read(item: Notification) {
    if (!item.isRead) {
      try { await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, { method: 'PATCH' }); } catch { /* navigation remains available */ }
      setItems(current => current.map(entry => entry.id === item.id ? { ...entry, isRead: true } : entry));
      setUnreadCount(count => Math.max(0, count - 1));
    }
    setOpen(false); if (item.targetTab) onNavigate(item.targetTab);
  }

  async function markAllRead() {
    try { await apiFetch('/api/notifications/read-all', { method: 'POST' }); } catch { return; }
    setItems(current => current.map(item => ({ ...item, isRead: true }))); setUnreadCount(0);
  }

  return <div className="notification-picker" ref={wrapRef}>
    <button className="notification-button" onClick={() => setOpen(value => !value)} aria-label="الإشعارات" aria-expanded={open} aria-haspopup="menu"><Bell size={20} />{unreadCount > 0 && <span className="notification-badge" aria-label={`${unreadCount} إشعار غير مقروء`}>{unreadCount > 99 ? '99+' : unreadCount}</span>}</button>
    {open && <div className="notification-menu" role="menu" aria-label="الإشعارات" ref={menuRef} style={shift ? { transform: `translateX(${shift}px)` } : undefined}>
      <div className="notification-menu-header"><strong>الإشعارات</strong><button className="text-button notification-mark-all" onClick={markAllRead} disabled={!unreadCount}><CheckCheck size={16} /> تعليم الكل كمقروء</button></div>
      {loading && <div className="notification-empty"><LoaderCircle className="spin" size={18} /> جارٍ التحميل...</div>}
      {!loading && error && <div className="notification-error" role="alert">{error}<button className="text-button" onClick={() => void load()}>إعادة المحاولة</button></div>}
      {!loading && !error && !items.length && <div className="notification-empty">لا توجد إشعارات جديدة.</div>}
      {!loading && !error && items.map(item => <button key={item.id} className={`notification-item ${item.isRead ? 'read' : 'unread'}`} role="menuitem" onClick={() => void read(item)}><span className="notification-dot" aria-hidden="true" /><span className="notification-copy"><strong>{item.title}</strong><span>{item.body}</span><small>{relativeTime(item.createdAt)}</small></span></button>)}
    </div>}
  </div>;
};