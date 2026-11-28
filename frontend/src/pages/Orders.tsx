import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { useOnNotification } from '../notifications';
import { ReturnSection } from '../returns';
import { ItemReviews } from '../reviews';
import { Badge, Button, Input, Modal, PageHeader, Select, Skeleton, Table, Timeline, date, money, itemsLabel, shortId, useApi, useList, useSubmit, useToast, type Page, type TimelineItem } from '../ui';

const FLOW = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED'];
// Mirrors the backend workflow, only used to decide which buttons to show (the API enforces it).
const NEXT: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['PROCESSING', 'CANCELLED'], PROCESSING: ['SHIPPED', 'CANCELLED'], SHIPPED: ['COMPLETED'],
};

/** Starts a payment: simulator page when PayU isn't configured, otherwise auto-posts the signed form to PayU. */
export async function startPayment(orderId: string, nav: (to: string) => void) {
  const res = await api(`/payments/${orderId}/initiate`, { method: 'POST' });
  if (res.mode === 'simulator') return nav(`/pay/${res.txnid}?amount=${res.amount}&order=${orderId}`);
  const form = Object.assign(document.createElement('form'), { method: 'POST', action: res.action });
  for (const [name, value] of Object.entries(res.fields)) form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
  document.body.append(form);
  form.submit();
}

const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: 'Super Admin', ENTERPRISE: 'Enterprise', SELLER: 'Seller', BUYER: 'Buyer' };
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Turns order events from the API into timeline rows: what happened, who did it, when. */
function toTimeline(events: any[]): TimelineItem[] {
  return [...events].reverse().map((e) => {
    const who = e.actor ? `${e.actor.name} (${ROLE_LABEL[e.actor.role]})` : 'Payment gateway';
    const meta = [who, date(e.createdAt), e.note].filter(Boolean).join(' · ');
    switch (e.type) {
      case 'CREATED':
        return { id: e.id, title: 'Order placed', meta, tone: 'indigo' };
      case 'STATUS_CHANGED':
        return {
          id: e.id,
          title: <>{e.fromStatus && <><Badge value={e.fromStatus} /> <span className="text-gray-400">→</span> </>}<Badge value={e.toStatus} /></>,
          meta,
          tone: e.toStatus === 'CANCELLED' ? 'red' : e.toStatus === 'COMPLETED' ? 'emerald' : e.toStatus === 'RETURNED' ? 'gray' : 'indigo',
        };
      case 'PAYMENT_PAID':
        return { id: e.id, title: 'Payment received', meta, tone: 'emerald' };
      case 'PAYMENT_FAILED':
        return { id: e.id, title: 'Payment failed', meta, tone: 'red' };
      case 'RETURN_REQUESTED':
        return { id: e.id, title: 'Return requested', meta, tone: 'indigo' };
      case 'RETURN_APPROVED':
        return { id: e.id, title: 'Return approved', meta, tone: 'emerald' };
      case 'RETURN_REJECTED':
        return { id: e.id, title: 'Return rejected', meta, tone: 'red' };
      default:
        return { id: e.id, title: `Payment ${titleCase(e.type.replace('PAYMENT_', ''))}`, meta, tone: 'gray' };
    }
  });
}

export default function Orders() {
  const { user } = useAuth();
  const isBuyer = user!.role === 'BUYER';
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [returns, setReturns] = useState('');
  const list = useList({ status, search, returns });
  const { data, loading, error, reload } = useApi<Page<any>>(`/orders${list.query}`);
  const [open, setOpen] = useState<any>(null);
  const { busy, run } = useSubmit();

  // Result of a PayU / simulator redirect.
  useEffect(() => {
    const p = params.get('payment');
    if (p) {
      toast(p === 'success' ? 'Payment successful' : 'Payment failed, please try again', p === 'success' ? 'success' : 'error');
      setParams({}, { replace: true });
    }
  }, [params, setParams, toast]);

  // Deep link from a notification: /orders?open=<id> opens that order's popup.
  useEffect(() => {
    const id = params.get('open');
    if (!id) return;
    setParams({}, { replace: true });
    api(`/orders/${id}`).then(setOpen).catch((e) => toast(e.message, 'error'));
  }, [params, setParams, toast]);

  // Something changed (new order, status, payment): refresh the list and an open popup.
  const openId: string | undefined = open?.id;
  useOnNotification(useCallback(() => {
    reload();
    if (openId) api(`/orders/${openId}`).then((d) => setOpen((c: any) => (c?.id === d.id ? d : c))).catch(() => {});
  }, [reload, openId]));

  const updateStatus = async (s: string) => {
    if (s === 'CANCELLED' && !confirm('Cancel this order? Stock will be restored.')) return;
    let updated: any;
    const ok = await run(async () => { updated = await api(`/orders/${open.id}/status`, { method: 'PATCH', body: { status: s } }); }, `Order ${s.toLowerCase()}`);
    if (ok) { setOpen(updated); reload(); }
  };
  const pay = (o: any) => run(() => startPayment(o.id, nav), 'Redirecting to payment…');
  const openOrder = (o: any) => {
    setOpen(o);
    api(`/orders/${o.id}`).then((d) => setOpen((cur: any) => (cur?.id === d.id ? d : cur))).catch(() => {});
  };

  const payable = (o: any) => isBuyer && !['CANCELLED', 'RETURNED'].includes(o.status) && o.payment && ['PENDING', 'FAILED'].includes(o.payment.status);
  const actions = (o: any) => isBuyer ? (o.status === 'PENDING' ? ['CANCELLED'] : []) : NEXT[o.status] ?? [];

  return (
    <>
      <PageHeader title={isBuyer ? 'My Orders' : 'Orders'} subtitle={isBuyer ? 'Track your orders and pay pending ones' : 'Receive, process and update order status'} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input placeholder="Search order #, product, buyer…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[12rem]">
          <option value="">All statuses</option>
          {[...FLOW, 'CANCELLED', 'RETURNED'].map((s) => <option key={s}>{s}</option>)}
        </Select>
        <Select aria-label="Returns" value={returns} onChange={(e) => setReturns(e.target.value)} className="max-w-[13rem]">
          <option value="">Any return state</option>
          <option value="REQUESTED">{isBuyer ? 'Return requested' : 'Returns to review'}</option>
          <option value="APPROVED">Return approved</option>
          <option value="REJECTED">Return rejected</option>
        </Select>
      </div>
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error} empty="No orders found." cols={[
        { h: 'Order', c: (o) => <span className="font-mono text-xs">{shortId(o.id)}</span> },
        { h: 'Products', c: (o) => itemsLabel(o) },
        { h: 'Qty', c: (o) => o.items.reduce((s: number, i: any) => s + i.quantity, 0) },
        ...(!isBuyer ? [{ h: 'Buyer', c: (o: any) => o.buyer.user.name }] : []),
        ...(user!.role !== 'SELLER' ? [{ h: 'Seller', c: (o: any) => o.seller.user.name }] : []),
        ...(user!.role === 'SUPER_ADMIN' ? [{ h: 'Enterprise', c: (o: any) => o.enterprise.name }] : []),
        { h: 'Total', sort: 'totalAmount', c: (o) => money(o.totalAmount) },
        { h: 'Status', sort: 'status', c: (o) => (
          <span className="inline-flex flex-wrap items-center gap-1">
            <Badge value={o.status} />
            {o.returnRequest?.status === 'REQUESTED' && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">Return requested</span>}
          </span>
        ) },
        { h: 'Payment', c: (o) => <Badge value={o.payment?.status ?? 'PENDING'} /> },
        { h: 'Date', sort: 'createdAt', c: (o) => date(o.createdAt) },
        { h: '', className: 'text-right whitespace-nowrap', c: (o) => (
          <>
            {payable(o) && <Button className="mr-2 !py-1" onClick={() => pay(o)} disabled={busy}>Pay now</Button>}
            <Button variant="ghost" onClick={() => openOrder(o)}>{isBuyer ? 'Track' : 'Manage'}</Button>
          </>
        ) },
      ]} />

      <Modal wide title={open ? `Order ${shortId(open.id)}` : ''} open={!!open} onClose={() => setOpen(null)}>
        {open && (
          <div className="space-y-5">
            {/* Tracker */}
            {open.status === 'CANCELLED' ? <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">This order was cancelled.</div>
              : open.status === 'RETURNED' ? <div className="rounded-lg bg-gray-100 p-3 text-sm text-gray-700">This order was returned{open.payment?.status === 'REFUNDED' ? ` and ${money(open.totalAmount)} was refunded` : ''}.</div> : (
              <ol className="flex items-start">
                {FLOW.map((s, i) => {
                  const current = FLOW.indexOf(open.status);
                  const done = current >= i;
                  return (
                    <li key={s} className="relative flex flex-1 flex-col items-center text-center">
                      {i > 0 && (
                        <div className="absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2 bg-gray-200" aria-hidden="true">
                          <motion.div className="h-full bg-indigo-600" initial={false} animate={{ width: done ? '100%' : '0%' }} transition={{ duration: 0.4, delay: 0.1 * i }} />
                        </div>
                      )}
                      <motion.div initial={false} animate={{ scale: i === current ? [1, 1.15, 1] : 1 }} transition={{ duration: 0.4 }}
                        className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-colors ${done ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-500'}`}>
                        {done ? '✓' : i + 1}
                      </motion.div>
                      <span className={`mt-1 text-[11px] ${done ? 'font-medium text-indigo-700' : 'text-gray-400'}`}>{s}</span>
                    </li>
                  );
                })}
              </ol>
            )}

            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-gray-400">
                <tr><th className="pb-1 font-normal">Product</th><th className="pb-1 text-right font-normal">Qty</th><th className="pb-1 text-right font-normal">Unit price</th><th className="pb-1 text-right font-normal">Subtotal</th></tr>
              </thead>
              <tbody className="divide-y">
                {open.items.map((i: any) => (
                  <tr key={i.id}>
                    <td className="py-1.5">{i.product.name}</td>
                    <td className="py-1.5 text-right tabular-nums">{i.quantity}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(i.unitPrice)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(i.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid gap-4 text-sm sm:grid-cols-2">
              <Info label="Total amount" value={<span className="font-semibold">{money(open.totalAmount)}</span>} />
              <Info label="Created" value={date(open.createdAt)} />
              <Info label="Buyer" value={`${open.buyer.user.name} (${open.buyer.user.email})`} />
              <Info label="Seller" value={open.seller.user.name} />
              <Info label="Enterprise" value={open.enterprise.name} />
              <Info label="Payment" value={<span><Badge value={open.payment?.status ?? 'PENDING'} /> {open.payment?.method && <span className="text-xs text-gray-500">via {open.payment.method}</span>}</span>} />
            </div>

            {open.events && <ItemReviews order={open} isBuyer={isBuyer} onUpdated={() => api(`/orders/${open.id}`).then(setOpen)} />}
            {open.events && <ReturnSection order={open} isBuyer={isBuyer} onUpdated={(o) => { setOpen(o); reload(); }} />}

            <div className="border-t pt-4">
              <h3 className="mb-3 text-sm font-semibold">History</h3>
              {open.events ? <Timeline items={toTimeline(open.events)} /> : (
                <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-2/3" />)}</div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
              {open.payment?.invoiceNumber && (
                <a href={`/invoice/${open.id}`} target="_blank" rel="noopener"
                  className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50">
                  Invoice {open.payment.invoiceNumber}
                </a>
              )}
              {payable(open) && <Button onClick={() => pay(open)} disabled={busy}>Pay {money(open.totalAmount)} with PayU</Button>}
              {actions(open).map((s) => (
                <Button key={s} variant={s === 'CANCELLED' ? 'danger' : 'primary'} disabled={busy} onClick={() => updateStatus(s)}>
                  {s === 'CANCELLED' ? 'Cancel order' : `Mark ${s.toLowerCase()}`}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

const Info = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div><div className="text-xs uppercase text-gray-400">{label}</div><div className="mt-0.5">{value}</div></div>
);
