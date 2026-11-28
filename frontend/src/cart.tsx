import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { api } from './api';
import { useAuth } from './auth';
import { startPayment } from './pages/Orders';
import { Badge, Button, Drawer, money, shortId, useSubmit, useToast } from './ui';

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  stock: number;
  sellerId: string;
  sellerName: string;
  quantity: number;
}

interface CartCtx {
  items: CartItem[];
  count: number;
  qtyOf: (productId: string) => number;
  add: (p: any) => void;
  open: () => void;
}
const Ctx = createContext<CartCtx>(null!);
export const useCart = () => useContext(Ctx);

/**
 * Buyer's cart, kept in localStorage per user so it survives reloads (it holds no secrets).
 * Prices shown here are a snapshot; the server re-reads real prices and stock at checkout.
 */
export function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const key = `cart:${user!.id}`;
  const toast = useToast();
  const nav = useNavigate();
  const { busy, run } = useSubmit();
  const [items, setItems] = useState<CartItem[]>(() => JSON.parse(localStorage.getItem(key) ?? '[]'));
  const [drawer, setDrawer] = useState(false);
  const [placed, setPlaced] = useState<any[] | null>(null); // orders created by the last checkout

  useEffect(() => localStorage.setItem(key, JSON.stringify(items)), [key, items]);

  const qtyOf = (id: string) => items.find((i) => i.productId === id)?.quantity ?? 0;
  const setQty = (id: string, q: number) =>
    setItems((cur) => (q <= 0 ? cur.filter((i) => i.productId !== id) : cur.map((i) => (i.productId === id ? { ...i, quantity: Math.min(q, i.stock) } : i))));

  const add = (p: any) => {
    const inCart = qtyOf(p.id);
    if (inCart >= p.stock) return toast(`Only ${p.stock} of ${p.name} in stock`, 'error');
    setItems((cur) => inCart
      ? cur.map((i) => (i.productId === p.id ? { ...i, quantity: i.quantity + 1, stock: p.stock, price: Number(p.price) } : i))
      : [...cur, { productId: p.id, name: p.name, price: Number(p.price), stock: p.stock, sellerId: p.seller.id, sellerName: p.seller.user.name, quantity: 1 }]);
    // No "added" toast: the badge pop and the card's "N in cart" already confirm it (toasts stacked over the buttons).
  };

  // One group per seller = one order per seller after checkout.
  const groups = useMemo(() => {
    const m = new Map<string, { sellerName: string; items: CartItem[]; subtotal: number }>();
    for (const i of items) {
      const g = m.get(i.sellerId) ?? { sellerName: i.sellerName, items: [], subtotal: 0 };
      g.items.push(i);
      g.subtotal += i.price * i.quantity;
      m.set(i.sellerId, g);
    }
    return [...m.values()];
  }, [items]);
  const total = groups.reduce((s, g) => s + g.subtotal, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  const checkout = () => run(async () => {
    const res = await api<{ orders: any[] }>('/orders/checkout', { method: 'POST', body: { items: items.map(({ productId, quantity }) => ({ productId, quantity })) } });
    setItems([]);
    setPlaced(res.orders);
    window.dispatchEvent(new CustomEvent('app:notification')); // refresh lists/dashboard that are open
  }, groups.length > 1 ? `${groups.length} orders placed, one per seller` : 'Order placed');

  const pay = (orderId: string) => run(() => startPayment(orderId, nav), 'Redirecting to payment…');
  const close = () => { setDrawer(false); setPlaced(null); };

  return (
    <Ctx.Provider value={{ items, count, qtyOf, add, open: () => setDrawer(true) }}>
      {children}
      <Drawer title={placed ? 'Orders placed' : 'Your cart'} open={drawer} onClose={close}
        footer={placed ? (
          <Button variant="secondary" className="w-full" onClick={() => { close(); nav('/orders'); }}>View my orders</Button>
        ) : items.length > 0 && (
          <div className="space-y-3">
            <div className="flex justify-between text-base font-semibold"><span>Total</span><span>{money(total)}</span></div>
            {groups.length > 1 && <p className="text-xs text-gray-500">You'll get {groups.length} orders, one per seller, and pay each one separately.</p>}
            <Button className="w-full" disabled={busy} onClick={checkout}>{busy ? 'Placing orders…' : `Checkout · ${money(total)}`}</Button>
          </div>
        )}>
        {placed ? (
          <div className="space-y-3">
            <p className="text-sm text-gray-600">Each seller has their own order. Pay them one at a time:</p>
            {placed.map((o, i) => (
              <motion.div key={o.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }}
                className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <div className="font-medium">{shortId(o.id)} · {o.seller.user.name}</div>
                  <div className="text-xs text-gray-500">{o.items.length} item{o.items.length > 1 ? 's' : ''} · <Badge value={o.payment.status} /></div>
                </div>
                <Button disabled={busy} onClick={() => pay(o.id)}>Pay {money(o.totalAmount)}</Button>
              </motion.div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-500">Your cart is empty.<br />Add products from the shop.</div>
        ) : (
          <div className="space-y-5">
            {groups.map((g, gi) => (
              <section key={g.sellerName}>
                <div className="mb-2 flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold">Sold by {g.sellerName}</h3>
                  {groups.length > 1 && <span className="text-xs text-gray-400">Order {gi + 1} of {groups.length}</span>}
                </div>
                <ul className="divide-y rounded-lg border">
                  <AnimatePresence initial={false}>
                    {g.items.map((i) => (
                      <motion.li key={i.productId} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-3 p-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{i.name}</div>
                          <div className="text-xs text-gray-500">{money(i.price)} each</div>
                        </div>
                        <div className="flex items-center rounded-lg border" role="group" aria-label={`Quantity of ${i.name}`}>
                          <button className="px-2.5 py-1 text-gray-600 hover:bg-gray-50" onClick={() => setQty(i.productId, i.quantity - 1)} aria-label="Decrease">−</button>
                          <span className="w-8 text-center text-sm tabular-nums">{i.quantity}</span>
                          <button className="px-2.5 py-1 text-gray-600 hover:bg-gray-50 disabled:opacity-30" disabled={i.quantity >= i.stock}
                            onClick={() => setQty(i.productId, i.quantity + 1)} aria-label="Increase">+</button>
                        </div>
                        <div className="w-20 text-right text-sm font-medium tabular-nums">{money(i.price * i.quantity)}</div>
                        <button className="text-gray-400 hover:text-red-600" onClick={() => setQty(i.productId, 0)} aria-label={`Remove ${i.name}`}>×</button>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
                <div className="mt-1 text-right text-xs text-gray-500">Subtotal {money(g.subtotal)}</div>
              </section>
            ))}
          </div>
        )}
      </Drawer>
    </Ctx.Provider>
  );
}

/** Header cart button for buyers; the count badge pops when it changes. */
export function CartButton() {
  const { count, open } = useCart();
  return (
    <button onClick={open} className="relative rounded-full p-2 text-gray-600 transition hover:bg-gray-100 hover:text-gray-900" aria-label={`Cart, ${count} item${count === 1 ? '' : 's'}`}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="9" cy="20" r="1.4" /><circle cx="18" cy="20" r="1.4" />
        <path d="M2.5 3h2.6l2.4 12.2a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6" />
      </svg>
      <AnimatePresence>
        {count > 0 && (
          <motion.span key={count} initial={{ scale: 0.4 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}
            className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[11px] font-semibold text-white">
            {count}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
