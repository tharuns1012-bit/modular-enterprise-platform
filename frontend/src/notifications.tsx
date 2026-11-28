import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { api, subscribe } from './api';
import { Button, Drawer, ago, useToast } from './ui';

export interface Notification {
  id: string;
  type: 'ORDER_PLACED' | 'ORDER_STATUS' | 'ORDER_CANCELLED' | 'PAYMENT_RECEIVED' | 'LOW_STOCK' | 'RETURN_REQUESTED' | 'RETURN_RESOLVED' | 'REVIEW_RECEIVED' | 'ENTERPRISE_SIGNUP';
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

interface Ctx {
  items: Notification[];
  unread: number;
  live: boolean;
  /** Increments on every live arrival; the bell rings on change. */
  ring: number;
  open: () => void;
}
const NotificationsCtx = createContext<Ctx>(null!);
export const useNotifications = () => useContext(NotificationsCtx);

/** Pages can refresh their data when something new arrives (e.g. the orders list). */
const EVENT = 'app:notification';
export function useOnNotification(fn: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, fn);
    return () => window.removeEventListener(EVENT, fn);
  }, [fn]);
}

const ICON: Record<Notification['type'], string> = { ORDER_PLACED: '🛒', ORDER_STATUS: '📦', ORDER_CANCELLED: '✖', PAYMENT_RECEIVED: '₹', LOW_STOCK: '⚠', RETURN_REQUESTED: '↩', RETURN_RESOLVED: '↩', REVIEW_RECEIVED: '★', ENTERPRISE_SIGNUP: '🏢' };

/** Loads the latest notifications, keeps a live stream open, and owns the drawer. Mounted only when logged in. */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const nav = useNavigate();
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const [live, setLive] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [ring, setRing] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const load = () => api<{ items: Notification[]; unread: number }>('/notifications?limit=20').then((r) => { setItems(r.items); setUnread(r.unread); }).catch(() => {});
    subscribe('/notifications/stream', (type, data) => {
      if (type === 'ready') {
        setLive(true);
        load(); // (re)connected: catch up on anything missed while offline
      } else if (type === 'notification') {
        setItems((cur) => [data, ...cur.filter((n) => n.id !== data.id)].slice(0, 50));
        setUnread((u) => u + 1);
        setRing((r) => r + 1);
        toast(`${data.title}: ${data.body}`);
        window.dispatchEvent(new CustomEvent(EVENT, { detail: data }));
      }
    }, ctrl.signal).finally(() => setLive(false));
    return () => ctrl.abort();
  }, [toast]);

  const markRead = useCallback(async (n: Notification) => {
    if (n.readAt) return;
    setItems((cur) => cur.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
    setUnread((u) => Math.max(0, u - 1));
    await api(`/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
  }, []);

  const markAll = async () => {
    setItems((cur) => cur.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
    setUnread(0);
    await api('/notifications/read-all', { method: 'POST' }).catch(() => {});
  };

  const openItem = (n: Notification) => {
    markRead(n);
    setDrawer(false);
    if (n.link) nav(n.link);
  };

  return (
    <NotificationsCtx.Provider value={{ items, unread, live, ring, open: () => setDrawer(true) }}>
      {children}
      <Drawer title="Notifications" open={drawer} onClose={() => setDrawer(false)}
        footer={unread > 0 && <Button variant="secondary" className="w-full" onClick={markAll}>Mark all as read</Button>}>
        {items.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">You're all caught up.<br />New orders, status changes and payments will show up here instantly.</div>
        ) : (
          <ul className="-mx-2 space-y-1">
            <AnimatePresence initial={false}>
              {items.map((n) => (
                <motion.li key={n.id} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
                  <button onClick={() => openItem(n)}
                    className={`flex w-full gap-3 rounded-lg p-3 text-left transition hover:bg-gray-50 ${n.readAt ? '' : 'bg-indigo-50/60'}`}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-sm shadow-sm ring-1 ring-gray-200" aria-hidden="true">{ICON[n.type]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`truncate text-sm ${n.readAt ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>{n.title}</span>
                        {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-600" aria-label="unread" />}
                      </span>
                      <span className="block text-sm text-gray-600">{n.body}</span>
                      <span className="block text-xs text-gray-400">{ago(n.createdAt)}</span>
                    </span>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Drawer>
    </NotificationsCtx.Provider>
  );
}

/** Header bell: unread badge pops when the count changes, the bell rings when something new arrives. */
export function NotificationBell() {
  const { unread, live, ring, open } = useNotifications();
  return (
    <button onClick={open} className="relative rounded-full p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900"
      aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} title={live ? 'Live' : 'Reconnecting…'}>
      <motion.svg key={ring} initial={{ rotate: 0 }} animate={ring ? { rotate: [0, -18, 14, -8, 4, 0] } : {}} transition={{ duration: 0.6 }}
        width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </motion.svg>
      <AnimatePresence>
        {unread > 0 && (
          <motion.span key={unread} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}
            className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-semibold text-white">
            {unread > 99 ? '99+' : unread}
          </motion.span>
        )}
      </AnimatePresence>
      <span className={`absolute bottom-1 right-1 h-2 w-2 rounded-full ring-2 ring-white ${live ? 'bg-emerald-500' : 'bg-gray-300'}`} aria-hidden="true" />
    </button>
  );
}
