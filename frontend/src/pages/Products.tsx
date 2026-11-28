import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { api } from '../api';
import { useCart } from '../cart';
import { RestockModal, StockBadge } from '../restock';
import { RatingSummary, ReviewsModal } from '../reviews';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PAGE_SIZE, PageHeader, Pagination, Select, Skeleton, Table, Textarea, money, useApi, useList, useSubmit, type ListState, type Page } from '../ui';

export default function Products() {
  const { user } = useAuth();
  const isBuyer = user!.role === 'BUYER';
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  // ?lowStock=true (link from a low-stock notification) opens the page pre-filtered.
  const [params] = useSearchParams();
  const [lowStock, setLowStock] = useState(params.get('lowStock') === 'true');
  // ?reviews=<productId> (link from a review notification) opens that product's reviews.
  const [reviewsOf, setReviewsOf] = useState<string | null>(params.get('reviews'));
  const list = useList({ search, category, status, lowStock: lowStock ? 'true' : undefined });
  const { data, loading, error, reload } = useApi<Page<any>>(`/products${list.query}`);
  const categories = useApi<string[]>('/products/categories');

  const filters = (
    <div className="mb-4 flex flex-wrap gap-3">
      <Input placeholder="Search products…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
      <Select value={category} onChange={(e) => setCategory(e.target.value)} className="max-w-[12rem]">
        <option value="">All categories</option>
        {categories.data?.map((c) => <option key={c}>{c}</option>)}
      </Select>
      {!isBuyer && (
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[10rem]">
          <option value="">Any status</option><option>ACTIVE</option><option>INACTIVE</option>
        </Select>
      )}
      {!isBuyer && (
        <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm transition ${lowStock ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
          <input type="checkbox" className="accent-amber-600" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} />
          Low stock only
        </label>
      )}
    </div>
  );

  const page = isBuyer
    ? <Shop {...{ data, loading, error, reload, filters, list, onReviews: setReviewsOf }} />
    : <Manage {...{ data, loading, error, filters, list, onReviews: setReviewsOf, reload: () => { reload(); categories.reload(); } }} />;
  return <>{page}<ReviewsModal productId={reviewsOf} onClose={() => setReviewsOf(null)} /></>;
}

/* ---------- Buyer: browse + place order ---------- */
const SHOP_SORTS = [
  ['createdAt:desc', 'Newest first'],
  ['price:asc', 'Price: low to high'],
  ['price:desc', 'Price: high to low'],
  ['name:asc', 'Name: A to Z'],
];

function Shop({ data, loading, error, filters, list, onReviews }: { data: Page<any> | null; loading: boolean; error: string; reload: () => void; filters: React.ReactNode; list: ListState; onReviews: (id: string) => void }) {
  const cart = useCart();

  return (
    <>
      <PageHeader title="Shop" subtitle="Add products from any seller to your cart; checkout creates one order per seller"
        action={cart.count > 0 && <Button variant="secondary" onClick={cart.open}>View cart ({cart.count})</Button>} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        {filters}
        <Select aria-label="Sort products" value={`${list.sort.key}:${list.sort.order}`} className="mb-4 max-w-[13rem]"
          onChange={(e) => { const [k, o] = e.target.value.split(':'); list.setSort(k, o as 'asc' | 'desc'); }}>
          {SHOP_SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </div>
      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => <Card key={i}><Skeleton className="h-4 w-16" /><Skeleton className="mt-3 h-5 w-32" /><Skeleton className="mt-2 h-10 w-full" /><Skeleton className="mt-4 h-9 w-full" /></Card>)}
        </div>
      ) : error ? <ErrorBox msg={error} /> : !data?.items.length ? <Card><Empty text="No products match." /></Card> : (
        <>
        <div className={`grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${loading ? 'opacity-50' : ''}`}>
          {data.items.map((p: any, i: number) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.04 }}
              whileHover={{ y: -3 }} className="flex flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm hover:shadow-md">
              <span className="mb-2 self-start rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{p.category}</span>
              <h3 className="font-semibold">{p.name}</h3>
              <p className="mt-1 flex-1 text-sm text-gray-500">{p.description}</p>
              <div className="mt-2"><RatingSummary avg={p.ratingAvg} count={p.ratingCount} onClick={() => onReviews(p.id)} /></div>
              <p className="mt-1 text-xs text-gray-500">Sold by {p.seller.user.name}</p>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-lg font-semibold">{money(p.price)}</span>
                <span className={`text-xs ${p.stock ? 'text-emerald-600' : 'text-red-600'}`}>{p.stock ? `${p.stock} in stock` : 'Out of stock'}</span>
              </div>
              {(() => {
                const inCart = cart.qtyOf(p.id);
                return (
                  <Button className="mt-3" disabled={!p.stock || inCart >= p.stock} onClick={() => cart.add(p)}>
                    {!p.stock ? 'Out of stock' : inCart >= p.stock ? 'All in your cart' : inCart ? `Add another · ${inCart} in cart` : 'Add to cart'}
                  </Button>
                );
              })()}
            </motion.div>
          ))}
        </div>
        <Pagination page={list.page} total={data.total} limit={PAGE_SIZE} onChange={list.setPage} />
        </>
      )}
    </>
  );
}

/* ---------- Enterprise / Seller / Super Admin: CRUD ---------- */
const blank = { name: '', description: '', category: '', price: '', stock: '', lowStockThreshold: '5', status: 'ACTIVE', sellerId: '' };

function Manage({ data, loading, error, reload, filters, list, onReviews }: { data: Page<any> | null; loading: boolean; error: string; reload: () => void; filters: React.ReactNode; list: ListState; onReviews: (id: string) => void }) {
  const { user } = useAuth();
  const isSeller = user!.role === 'SELLER';
  const sellers = useApi<Page<any>>(isSeller ? null : '/sellers?limit=100&sort=name&order=asc');
  const [form, setForm] = useState<any>(null);
  const [restocking, setRestocking] = useState<any>(null);
  const { busy, run } = useSubmit();
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const { id, sellerId, ...rest } = form;
    const body = { ...rest, price: Number(rest.price), stock: Number(rest.stock), lowStockThreshold: Number(rest.lowStockThreshold), ...(!id && !isSeller && { sellerId }) };
    const ok = await run(() => api(id ? `/products/${id}` : '/products', { method: id ? 'PATCH' : 'POST', body }), id ? 'Product updated' : 'Product created');
    if (ok) { setForm(null); reload(); }
  };
  const remove = (p: any) => confirm(`Delete "${p.name}"?`) && run(() => api(`/products/${p.id}`, { method: 'DELETE' }), 'Product deleted').then(reload);

  return (
    <>
      <PageHeader title={isSeller ? 'My Products' : 'Products / Services'} action={<Button onClick={() => setForm(blank)}>+ New product</Button>} />
      {filters}
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error} empty="No products found." cols={[
        { h: 'Product', sort: 'name', c: (p: any) => <div><div className="font-medium">{p.name}</div><div className="max-w-xs truncate text-xs text-gray-500">{p.description}</div></div> },
        { h: 'Category', sort: 'category', c: (p: any) => p.category },
        { h: 'Price', sort: 'price', c: (p: any) => money(p.price) },
        { h: 'Stock', sort: 'stock', c: (p: any) => <span className="whitespace-nowrap"><span className={p.stock === 0 ? 'text-red-600' : ''}>{p.stock}</span><StockBadge p={p} /></span> },
        ...(!isSeller ? [{ h: 'Seller', c: (p: any) => p.seller.user.name }] : []),
        ...(user!.role === 'SUPER_ADMIN' ? [{ h: 'Enterprise', c: (p: any) => p.enterprise.name }] : []),
        { h: 'Rating', c: (p: any) => <RatingSummary avg={p.ratingAvg} count={p.ratingCount} onClick={() => onReviews(p.id)} /> },
        { h: 'Status', sort: 'status', c: (p: any) => <Badge value={p.status} /> },
        { h: '', className: 'text-right whitespace-nowrap', c: (p: any) => (
          <>
            <Button variant="ghost" onClick={() => setRestocking(p)}>Restock</Button>
            <Button variant="ghost" onClick={() => setForm({ id: p.id, name: p.name, description: p.description ?? '', category: p.category, price: p.price, stock: p.stock, lowStockThreshold: p.lowStockThreshold, status: p.status })}>Edit</Button>
            <Button variant="ghost" className="text-red-600" onClick={() => remove(p)}>Delete</Button>
          </>
        ) },
      ]} />

      <RestockModal product={restocking} onClose={() => setRestocking(null)} onDone={reload} />
      <Modal title={form?.id ? 'Edit product' : 'New product'} open={!!form} onClose={() => setForm(null)}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Name"><Input required minLength={2} value={form.name} onChange={set('name')} /></Field>
            <Field label="Description"><Textarea rows={2} value={form.description} onChange={set('description')} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category"><Input required minLength={2} value={form.category} onChange={set('category')} /></Field>
              <Field label="Status"><Select value={form.status} onChange={set('status')}><option>ACTIVE</option><option>INACTIVE</option></Select></Field>
              <Field label="Price (₹)"><Input required type="number" min={0} step="0.01" value={form.price} onChange={set('price')} /></Field>
              <Field label="Stock"><Input required type="number" min={0} step={1} value={form.stock} onChange={set('stock')} /></Field>
              <Field label="Low-stock alert at"><Input required type="number" min={0} step={1} value={form.lowStockThreshold} onChange={set('lowStockThreshold')} title="You get a notification when stock falls to this level" /></Field>
            </div>
            {!form.id && !isSeller && (
              <Field label="Seller">
                <Select required value={form.sellerId} onChange={set('sellerId')}>
                  <option value="">Select seller…</option>
                  {sellers.data?.items.map((s) => <option key={s.id} value={s.id}>{s.user.name}{user!.role === 'SUPER_ADMIN' ? ` (${s.enterprise.name})` : ''}</option>)}
                </Select>
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
              <Button disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
