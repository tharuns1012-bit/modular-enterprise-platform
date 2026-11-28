import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { Button, Field, Input, Modal, useSubmit } from './ui';

export interface StockItem { id: string; name: string; stock: number; lowStockThreshold: number }

/** "Out" / "Low" pill next to a stock number (nothing when stock is healthy). */
export function StockBadge({ p }: { p: StockItem }) {
  if (p.stock <= 0) return <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700">Out</span>;
  if (p.stock <= p.lowStockThreshold) return <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">Low</span>;
  return null;
}

/** Add stock to one product (atomic increment on the server). */
export function RestockModal({ product, onClose, onDone }: { product: StockItem | null; onClose: () => void; onDone: () => void }) {
  const [add, setAdd] = useState(10);
  const { busy, run } = useSubmit();
  // Suggest enough to get comfortably back above the alert level.
  useEffect(() => {
    if (product) setAdd(Math.max(10, product.lowStockThreshold * 3 - product.stock));
  }, [product]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api(`/products/${product!.id}/restock`, { method: 'PATCH', body: { add } }), `Restocked ${product!.name} (+${add})`)) {
      onDone();
      onClose();
    }
  };

  return (
    <Modal title={product ? `Restock ${product.name}` : ''} open={!!product} onClose={onClose}>
      {product && (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-gray-600">In stock now: <b>{product.stock}</b> · alert level: {product.lowStockThreshold}</p>
          <Field label="Units to add"><Input type="number" min={1} max={10000} step={1} required autoFocus value={add} onChange={(e) => setAdd(Number(e.target.value))} /></Field>
          <div className="flex justify-between rounded-lg bg-gray-50 p-3 text-sm">
            <span>After restock</span><span className="font-semibold tabular-nums">{product.stock} → {product.stock + (add || 0)}</span>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button disabled={busy || !(add >= 1)}>{busy ? 'Saving…' : 'Restock'}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
