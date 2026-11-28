import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from './api';
import { Badge, Button, Textarea, date, money, useSubmit } from './ui';

const LABEL: Record<string, string> = { REQUESTED: 'Waiting for the seller', APPROVED: 'Approved', REJECTED: 'Rejected' };

/**
 * Return section of the order popup.
 * Buyer: "Request return" on a completed order inside the window. Seller/enterprise: approve or reject.
 * Everyone involved sees the request and its outcome.
 */
export function ReturnSection({ order, isBuyer, onUpdated }: { order: any; isBuyer: boolean; onUpdated: (o: any) => void }) {
  const r = order.returnRequest;
  const { busy, run } = useSubmit();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');

  const canRequest = isBuyer && order.status === 'COMPLETED' && !r && order.returnWindowEndsAt && new Date(order.returnWindowEndsAt) > new Date();
  const canDecide = !isBuyer && r?.status === 'REQUESTED';
  if (!r && !canRequest) return null;

  const request = (e: FormEvent) => {
    e.preventDefault();
    let updated: any;
    run(async () => { updated = await api(`/orders/${order.id}/return`, { method: 'POST', body: { reason } }); }, 'Return requested. The seller has been notified.')
      .then((ok) => { if (ok) { onUpdated(updated); setAsking(false); } });
  };
  const decide = (decision: 'APPROVE' | 'REJECT') => {
    let updated: any;
    run(async () => { updated = await api(`/orders/${order.id}/return`, { method: 'PATCH', body: { decision, ...(note.trim() && { note }) } }); },
      decision === 'APPROVE' ? `Return approved${order.payment?.status === 'PAID' ? `, ${money(order.totalAmount)} refunded` : ''}` : 'Return rejected')
      .then((ok) => { if (ok) { onUpdated(updated); setRejecting(false); } });
  };

  return (
    <div className="border-t pt-4">
      <h3 className="mb-3 text-sm font-semibold">Return</h3>
      {r ? (
        <div className={`rounded-lg border p-3 text-sm ${r.status === 'APPROVED' ? 'border-emerald-200 bg-emerald-50/50' : r.status === 'REJECTED' ? 'border-red-200 bg-red-50/50' : 'border-amber-200 bg-amber-50/50'}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge value={r.status === 'REQUESTED' ? 'PENDING' : r.status === 'APPROVED' ? 'COMPLETED' : 'CANCELLED'} />
            <span className="font-medium">{LABEL[r.status]}</span>
            <span className="text-xs text-gray-500">requested {date(r.createdAt)}</span>
          </div>
          <p className="mt-2 text-gray-700">“{r.reason}”</p>
          {r.resolvedAt && (
            <p className="mt-2 text-gray-600">
              {r.status === 'APPROVED' ? 'Approved' : 'Rejected'} {date(r.resolvedAt)}{r.resolutionNote && <>: <span className="text-gray-800">{r.resolutionNote}</span></>}
              {r.status === 'APPROVED' && order.payment?.status === 'REFUNDED' && <> · {money(order.totalAmount)} refunded</>}
            </p>
          )}

          {canDecide && (
            <div className="mt-3 space-y-2">
              <AnimatePresence initial={false}>
                {rejecting && (
                  <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                    <Textarea rows={2} maxLength={500} placeholder="Tell the buyer why (required)" value={note} onChange={(e) => setNote(e.target.value)} />
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="flex flex-wrap justify-end gap-2">
                {rejecting ? (
                  <>
                    <Button variant="secondary" onClick={() => setRejecting(false)} disabled={busy}>Back</Button>
                    <Button variant="danger" onClick={() => decide('REJECT')} disabled={busy || !note.trim()}>Reject return</Button>
                  </>
                ) : (
                  <>
                    <Button variant="secondary" onClick={() => setRejecting(true)} disabled={busy}>Reject…</Button>
                    <Button onClick={() => decide('APPROVE')} disabled={busy} className="!bg-emerald-600 hover:!bg-emerald-700">
                      Approve{order.payment?.status === 'PAID' ? ` and refund ${money(order.totalAmount)}` : ''}
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      ) : asking ? (
        <form onSubmit={request} className="space-y-2">
          <Textarea rows={3} required minLength={10} maxLength={500} autoFocus placeholder="What's wrong with the order? (at least 10 characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-gray-500">{reason.trim().length}/500</span>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setAsking(false)}>Cancel</Button>
              <Button disabled={busy || reason.trim().length < 10}>{busy ? 'Sending…' : 'Send return request'}</Button>
            </div>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 p-3 text-sm">
          <span className="text-gray-600">Not happy with it? You can request a return until {date(order.returnWindowEndsAt)}.</span>
          <Button variant="secondary" onClick={() => setAsking(true)}>Request return</Button>
        </div>
      )}
    </div>
  );
}
