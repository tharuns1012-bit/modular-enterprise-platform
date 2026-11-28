import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { api } from './api';
import { Button, Empty, Modal, PAGE_SIZE, Pagination, Spinner, Stars, Textarea, ago, useApi, useSubmit } from './ui';

/** "★★★★☆ 4.2 (12)" — or "No reviews yet". Clickable when there is something to show. */
export function RatingSummary({ avg, count, onClick }: { avg: number | null; count: number; onClick?: () => void }) {
  if (!count) return <span className="text-xs text-gray-400">No reviews yet</span>;
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900" aria-label={`${avg} out of 5 from ${count} reviews, show reviews`}>
      <Stars value={avg ?? 0} size="text-sm" />
      <span className="font-medium">{avg?.toFixed(1)}</span>
      <span className="text-gray-400 underline-offset-2 hover:underline">({count})</span>
    </button>
  );
}

/** All reviews of one product: average, 5→1 breakdown, then the reviews (paged). */
export function ReviewsModal({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const { data, loading, error } = useApi<any>(productId ? `/products/${productId}/reviews?page=${page}&limit=${PAGE_SIZE}` : null);
  const max = data ? Math.max(1, ...Object.values<number>(data.counts)) : 1;

  return (
    <Modal title={data?.product ? `Reviews · ${data.product.name}` : 'Reviews'} open={!!productId} onClose={() => { setPage(1); onClose(); }}>
      {loading && !data ? <Spinner /> : error ? <p className="text-sm text-red-600">{error}</p> : data && (
        <div className="space-y-5">
          <div className="flex items-center gap-6">
            <div className="text-center">
              <div className="text-4xl font-semibold">{data.average?.toFixed(1) ?? '–'}</div>
              <Stars value={data.average ?? 0} />
              <div className="text-xs text-gray-500">{data.total} review{data.total === 1 ? '' : 's'}</div>
            </div>
            <ul className="flex-1 space-y-1">
              {[5, 4, 3, 2, 1].map((n, i) => (
                <li key={n} className="flex items-center gap-2 text-xs text-gray-600">
                  <span className="w-3 text-right">{n}</span><span className="text-amber-400">★</span>
                  <div className="h-2 flex-1 rounded bg-gray-100">
                    <motion.div className="h-2 rounded bg-amber-400" initial={{ width: 0 }} animate={{ width: `${(data.counts[n] / max) * 100}%` }} transition={{ delay: i * 0.05 }} />
                  </div>
                  <span className="w-5 tabular-nums">{data.counts[n]}</span>
                </li>
              ))}
            </ul>
          </div>
          {data.items.length === 0 ? <Empty text="No reviews yet." /> : (
            <ul className="divide-y">
              {data.items.map((r: any) => (
                <li key={r.id} className="py-3">
                  <div className="flex items-center justify-between">
                    <Stars value={r.rating} size="text-sm" />
                    <span className="text-xs text-gray-400">{r.author} · {ago(r.createdAt)}</span>
                  </div>
                  {r.comment && <p className="mt-1 text-sm text-gray-700">{r.comment}</p>}
                </li>
              ))}
            </ul>
          )}
          <Pagination page={page} total={data.total} limit={PAGE_SIZE} onChange={setPage} />
        </div>
      )}
    </Modal>
  );
}

/**
 * "Your reviews" in the order popup. The buyer rates each item of a completed order (or edits a
 * review); sellers and the enterprise see the reviews read-only.
 */
export function ItemReviews({ order, isBuyer, onUpdated }: { order: any; isBuyer: boolean; onUpdated: () => void }) {
  const editable = isBuyer && order.status === 'COMPLETED';
  const anyReview = order.items.some((i: any) => i.review);
  if (!editable && !anyReview) return null;
  return (
    <div className="border-t pt-4">
      <h3 className="mb-3 text-sm font-semibold">{isBuyer ? 'Your reviews' : 'Buyer reviews'}</h3>
      <ul className="space-y-3">
        {order.items.map((i: any) => <ItemReview key={i.id} item={i} editable={editable} onSaved={onUpdated} />)}
      </ul>
    </div>
  );
}

function ItemReview({ item, editable, onSaved }: { item: any; editable: boolean; onSaved: () => void }) {
  const r = item.review;
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(r?.rating ?? 0);
  const [comment, setComment] = useState(r?.comment ?? '');
  const { busy, run } = useSubmit();
  if (!r && !editable) return null;

  const save = (e: FormEvent) => {
    e.preventDefault();
    run(() => (r
      ? api(`/reviews/${r.id}`, { method: 'PATCH', body: { rating, comment } })
      : api('/reviews', { method: 'POST', body: { orderItemId: item.id, rating, comment } })), r ? 'Review updated' : 'Thanks for your review!')
      .then((ok) => { if (ok) { setEditing(false); onSaved(); } });
  };

  const showForm = editable && (editing || !r);
  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{item.product.name}</span>
        {r && !showForm && <Stars value={r.rating} size="text-sm" />}
      </div>
      {showForm ? (
        <form onSubmit={save} className="mt-2 space-y-2">
          <div className="flex items-center gap-2">
            <Stars value={rating} onChange={setRating} size="text-2xl" />
            <span className="text-xs text-gray-500">{rating ? ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'][rating] : 'Tap a star'}</span>
          </div>
          <Textarea rows={2} maxLength={1000} placeholder="What did you like or dislike? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex justify-end gap-2">
            {r && <Button type="button" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>}
            <Button disabled={busy || rating < 1}>{busy ? 'Saving…' : r ? 'Save changes' : 'Submit review'}</Button>
          </div>
        </form>
      ) : r && (
        <div className="mt-1 flex items-end justify-between gap-2">
          <p className="text-sm text-gray-700">{r.comment || <span className="text-gray-400">No comment</span>}</p>
          {editable && <Button variant="ghost" className="!py-1" onClick={() => { setRating(r.rating); setComment(r.comment ?? ''); setEditing(true); }}>Edit</Button>}
        </div>
      )}
    </li>
  );
}
