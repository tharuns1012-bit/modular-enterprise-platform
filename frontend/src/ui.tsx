import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api, qs } from './api';

/** Shared motion presets so every animation on the site feels the same. */
const spring = { type: 'spring', stiffness: 400, damping: 32 } as const;
const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.15 } };

/** Closes an overlay on Escape while it is open. */
function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
}

/* ---------- formatting ---------- */
export const money = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const date = (v: string) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const shortId = (id: string) => `#${id.slice(0, 8).toUpperCase()}`;
/** "Wireless Mouse" or "Wireless Mouse + 2 more" for multi-item orders. */
export const itemsLabel = (o: { items: { product: { name: string } }[] }) =>
  o.items.length ? `${o.items[0].product.name}${o.items.length > 1 ? ` + ${o.items.length - 1} more` : ''}` : '';
/** "3 min ago" for recent times, the full date for older ones. */
export function ago(iso: string) {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return date(iso);
}

/* ---------- data loading ---------- */
/** Fetches `path` and re-fetches whenever it changes; exposes loading/error/reload. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    if (!path) return;
    setLoading(true);
    api<T>(path)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, loading, error, reload };
}

/* ---------- paginated lists ---------- */
export interface Page<T> { items: T[]; total: number; page: number; limit: number }
export const PAGE_SIZE = 10;

/**
 * Page + sort state for a list. Changing any filter jumps back to page 1
 * (the page is remembered per filter combination, so there's no double fetch).
 */
export function useList(filters: Record<string, string | undefined>, defaultSort = 'createdAt', defaultOrder: 'asc' | 'desc' = 'desc') {
  const filterKey = JSON.stringify(filters);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const [sort, setSort] = useState({ key: defaultSort, order: defaultOrder });
  const page = pageState.key === filterKey ? pageState.page : 1;
  return {
    page,
    sort,
    query: qs({ ...filters, page: String(page), limit: String(PAGE_SIZE), sort: sort.key, order: sort.order }),
    setPage: (p: number) => setPageState({ key: filterKey, page: p }),
    setSort: (key: string, order: 'asc' | 'desc') => {
      setSort({ key, order });
      setPageState({ key: filterKey, page: 1 });
    },
    // Same column again flips the direction; a new column starts ascending.
    onSort: (key: string) => {
      setSort((s) => ({ key, order: s.key === key && s.order === 'asc' ? 'desc' : 'asc' }));
      setPageState({ key: filterKey, page: 1 });
    },
  };
}
export type ListState = ReturnType<typeof useList>;

/* ---------- toasts ---------- */
type Toast = { id: number; msg: string; type: 'success' | 'error' };
const ToastCtx = createContext<(msg: string, type?: Toast['type']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((msg: string, type: Toast['type'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2" role="status">
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, x: 40, scale: 0.95 }} animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }} transition={spring}
              className={`rounded-lg px-4 py-3 text-sm text-white shadow-lg ${t.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'}`}>
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- building blocks ---------- */
const BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-700', INACTIVE: 'bg-gray-200 text-gray-600', LEAD: 'bg-sky-100 text-sky-700',
  PENDING: 'bg-amber-100 text-amber-700', CONFIRMED: 'bg-blue-100 text-blue-700', PROCESSING: 'bg-indigo-100 text-indigo-700',
  SHIPPED: 'bg-purple-100 text-purple-700', COMPLETED: 'bg-emerald-100 text-emerald-700', CANCELLED: 'bg-red-100 text-red-700', RETURNED: 'bg-slate-200 text-slate-700',
  PAID: 'bg-emerald-100 text-emerald-700', FAILED: 'bg-red-100 text-red-700', REJECTED: 'bg-red-100 text-red-700', REFUNDED: 'bg-gray-200 text-gray-600',
  SUPER_ADMIN: 'bg-rose-100 text-rose-700', ENTERPRISE: 'bg-blue-100 text-blue-700', SELLER: 'bg-violet-100 text-violet-700', BUYER: 'bg-teal-100 text-teal-700',
};
export const Badge = ({ value }: { value: string }) => (
  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${BADGE[value] ?? 'bg-gray-100 text-gray-700'}`}>{value.replace('_', ' ')}</span>
);

export function Button({ variant = 'primary', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' }) {
  const styles = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700',
    secondary: 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-indigo-600 hover:bg-indigo-50',
  }[variant];
  return <button {...p} className={`rounded-lg px-3 py-2 text-sm font-medium transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`} />;
}

const inputCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';
export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`${inputCls} ${p.className ?? ''}`} />;
export const Select = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ''}`} />;
export const Textarea = (p: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={inputCls} />;

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block">
    <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
    {children}
  </label>
);

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-xl border border-gray-200 bg-white p-5 shadow-sm ${className}`}>{children}</div>
);

export const StatCard = ({ label, value }: { label: string; value: ReactNode }) => (
  <Card>
    <p className="text-sm text-gray-500">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-900">{value}</p>
  </Card>
);

export const PageHeader = ({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 className="text-2xl font-semibold text-gray-900">{title}</h1>
      {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
    </div>
    {action}
  </div>
);

const CloseButton = ({ onClose }: { onClose: () => void }) => (
  <button onClick={onClose} className="text-2xl leading-none text-gray-400 hover:text-gray-600" aria-label="Close">×</button>
);

export function Modal({ title, open, onClose, children, wide }: { title: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEscape(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <motion.div key="modal" {...fade} className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onMouseDown={onClose}>
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }} transition={spring}
            className={`max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white shadow-xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`} onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-lg font-semibold">{title}</h2>
              <CloseButton onClose={onClose} />
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Side panel sliding in from the right (cart, notifications). */
export function Drawer({ title, open, onClose, children, footer }: { title: string; open: boolean; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEscape(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <motion.div key="drawer" {...fade} className="fixed inset-0 z-40 bg-black/30" onMouseDown={onClose}>
          <motion.aside role="dialog" aria-modal="true" aria-label={title}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={spring}
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h2 className="text-lg font-semibold">{title}</h2>
              <CloseButton onClose={onClose} />
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
            {footer && <div className="border-t p-5">{footer}</div>}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const Spinner = () => (
  <div className="flex justify-center py-12"><div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" /></div>
);

/** Grey placeholder block shown while data loads (keeps the layout from jumping). */
export const Skeleton = ({ className = '' }: { className?: string }) => <div className={`animate-pulse rounded bg-gray-200 ${className}`} />;

export const SkeletonCards = ({ count = 4 }: { count?: number }) => (
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
    {Array.from({ length: count }, (_, i) => (
      <Card key={i}><Skeleton className="h-4 w-24" /><Skeleton className="mt-3 h-7 w-20" /></Card>
    ))}
  </div>
);
export const ErrorBox = ({ msg }: { msg: string }) => <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{msg}</div>;
export const Empty = ({ text = 'Nothing here yet.' }: { text?: string }) => <div className="py-12 text-center text-sm text-gray-500">{text}</div>;

export type Col<T> = { h: string; c: (r: T) => ReactNode; className?: string; sort?: string };

/** Clickable column header; `aria-sort` tells screen readers the current order. */
function SortHeader<T>({ col, list }: { col: Col<T>; list?: ListState }) {
  const base = `px-4 py-3 text-left font-medium text-gray-600 ${col.className ?? ''}`;
  if (!col.sort || !list) return <th className={base}>{col.h}</th>;
  const active = list.sort.key === col.sort;
  return (
    <th className={base} aria-sort={active ? (list.sort.order === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => list.onSort(col.sort!)} className={`group inline-flex items-center gap-1 hover:text-gray-900 ${active ? 'text-gray-900' : ''}`}>
        {col.h}
        <motion.span initial={false} animate={{ rotate: active && list.sort.order === 'desc' ? 180 : 0 }} transition={{ duration: 0.15 }}
          className={active ? 'text-indigo-600' : 'text-gray-300 group-hover:text-gray-400'} aria-hidden="true">▲</motion.span>
      </button>
    </th>
  );
}

/**
 * Table with built-in loading / error / empty states.
 * Pass `list` (from useList) + `total` to get sortable headers and pagination.
 */
export function Table<T>({ rows, loading, error, cols, empty, list, total }: {
  rows: T[] | null; loading: boolean; error: string; empty?: string; cols: Col<T>[]; list?: ListState; total?: number;
}) {
  // Deleting the last row on the last page leaves it empty: step back one page.
  useEffect(() => {
    if (list && rows && !rows.length && list.page > 1) list.setPage(list.page - 1);
  }, [list, rows]);

  if (error) return <ErrorBox msg={error} />;
  if (!(loading && !rows) && !rows?.length) return <Card><Empty text={empty} /></Card>;
  return (
    <>
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
      <table className="min-w-full divide-y divide-gray-200 text-sm">
        <thead className="bg-gray-50">
          <tr>{cols.map((c) => <SortHeader key={c.h} col={c} list={list} />)}</tr>
        </thead>
        {/* Old rows stay visible (dimmed) while the next page loads, so nothing jumps. */}
        <tbody className={`divide-y divide-gray-100 transition-opacity ${loading && rows ? 'opacity-50' : ''}`} aria-busy={loading}>
          {!rows
            ? Array.from({ length: 5 }, (_, i) => (
              <tr key={i}>{cols.map((c) => <td key={c.h} className="px-4 py-4"><Skeleton className="h-4 w-full max-w-[8rem]" /></td>)}</tr>
            ))
            : rows.map((r, i) => (
              // Rows fade in with a small stagger (capped so long lists don't wait).
              <motion.tr key={(r as any).id ?? i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(i, 10) * 0.03 }} className="hover:bg-gray-50">
                {cols.map((c) => <td key={c.h} className={`px-4 py-3 text-gray-800 ${c.className ?? ''}`}>{c.c(r)}</td>)}
              </motion.tr>
            ))}
        </tbody>
      </table>
    </div>
    {list && total !== undefined && <Pagination page={list.page} total={total} limit={PAGE_SIZE} onChange={list.setPage} />}
    </>
  );
}

/** Page controls for paginated lists. `page` is 1-based. */
export function Pagination({ page, total, limit, onChange }: { page: number; total: number; limit: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  const from = (page - 1) * limit + 1;
  return (
    <nav className="mt-4 flex items-center justify-between text-sm text-gray-600" aria-label="Pagination">
      <span>{from}–{Math.min(page * limit, total)} of {total}</span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
        <span>Page {page} of {pages}</span>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

/** Star rating. Read-only by default; pass `onChange` to make it an input. */
export function Stars({ value, onChange, size = 'text-lg' }: { value: number; onChange?: (v: number) => void; size?: string }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  if (!onChange) {
    return (
      <span className={`${size} text-amber-400`} aria-label={`${value.toFixed(1)} out of 5 stars`}>
        {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= Math.round(value) ? '' : 'text-gray-300'}>★</span>)}
      </span>
    );
  }
  return (
    <div role="radiogroup" aria-label="Rating" className={`${size} flex`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <motion.button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
          whileHover={{ scale: 1.2 }} whileTap={{ scale: 0.9 }} onMouseEnter={() => setHover(n)} onClick={() => onChange(n)}
          className={`px-0.5 ${n <= shown ? 'text-amber-400' : 'text-gray-300'}`}>★</motion.button>
      ))}
    </div>
  );
}

export type TimelineItem = { id: string; title: ReactNode; meta?: ReactNode; tone?: 'indigo' | 'emerald' | 'red' | 'gray' };
const DOT = { indigo: 'bg-indigo-500', emerald: 'bg-emerald-500', red: 'bg-red-500', gray: 'bg-gray-400' };

/** Vertical history list (order events, activity log). Newest first is up to the caller. */
export function Timeline({ items, empty = 'No history yet.' }: { items: TimelineItem[]; empty?: string }) {
  if (!items.length) return <p className="text-sm text-gray-500">{empty}</p>;
  return (
    <ol className="relative ml-2 border-l border-gray-200">
      {items.map((it, i) => (
        <motion.li key={it.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 10) * 0.05 }} className="relative mb-4 ml-5 last:mb-0">
          {/* Dot sits on the line: 20px row indent + half the 10px dot, minus half the 1px line. */}
          <span className={`absolute -left-[24.5px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${DOT[it.tone ?? 'indigo']}`} aria-hidden="true" />
          <div className="text-sm">{it.title}</div>
          {it.meta && <div className="text-xs text-gray-500">{it.meta}</div>}
        </motion.li>
      ))}
    </ol>
  );
}

/** Wraps a submit handler with busy state + toast on success/error. */
export function useSubmit() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await fn();
      toast(success);
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
