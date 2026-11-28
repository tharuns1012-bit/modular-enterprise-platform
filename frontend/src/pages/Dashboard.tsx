import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import { useOnNotification } from '../notifications';
import { RestockModal, StockBadge } from '../restock';
import { useState } from 'react';
import { Badge, Button, Card, ErrorBox, PageHeader, SkeletonCards, StatCard, Table, date, money, itemsLabel, shortId, useApi } from '../ui';

const STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'COMPLETED', 'CANCELLED', 'RETURNED'];

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApi<any>('/dashboard');
  useOnNotification(reload); // new order / payment: figures update live
  const [restocking, setRestocking] = useState<any>(null);
  if (loading && !data) return <SkeletonCards count={6} />;
  if (error) return <ErrorBox msg={error} />;
  const total = Math.max(1, ...Object.values<number>(data.ordersByStatus));

  return (
    <>
      <PageHeader title={`Welcome, ${user!.name}`} subtitle="Live figures from the database for your scope" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {data.cards.map((c: any) => (
          <div key={c.label} className={c.alert ? 'rounded-xl ring-2 ring-amber-300' : ''}>
            <StatCard label={c.label} value={c.alert ? <span className="text-amber-700">{c.value}</span> : c.money ? money(c.value) : c.value} />
          </div>
        ))}
      </div>

      {data.lowStock?.length > 0 && (
        <Card className="mt-6 border-amber-200 bg-amber-50/40">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold text-amber-900">Running low</h2>
            <Link to="/products?lowStock=true" className="text-sm text-amber-800 hover:underline">See all</Link>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.lowStock.map((p: any) => (
              <li key={p.id} className="flex items-center justify-between rounded-lg border border-amber-100 bg-white p-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{p.name}<StockBadge p={p} /></div>
                  <div className="text-xs text-gray-500">{p.stock} left · alert at {p.lowStockThreshold}{user!.role === 'ENTERPRISE' ? ` · ${p.seller.user.name}` : ''}</div>
                </div>
                <Button variant="secondary" className="ml-2 shrink-0 !py-1" onClick={() => setRestocking(p)}>Restock</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <RestockModal product={restocking} onClose={() => setRestocking(null)} onDone={reload} />

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <h2 className="mb-4 font-semibold">Orders by status</h2>
          <div className="space-y-3">
            {STATUSES.map((s) => {
              const n = data.ordersByStatus[s] ?? 0;
              return (
                <div key={s}>
                  <div className="mb-1 flex justify-between text-xs"><span>{s}</span><span className="font-medium">{n}</span></div>
                  <div className="h-2 rounded bg-gray-100"><div className="h-2 rounded bg-indigo-500" style={{ width: `${(n / total) * 100}%` }} /></div>
                </div>
              );
            })}
          </div>
        </Card>
        <div className="min-w-0 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Recent orders</h2>
            <Link to="/orders" className="text-sm text-indigo-600 hover:underline">View all</Link>
          </div>
          <Table rows={data.recentOrders} loading={false} error="" empty="No orders yet." cols={[
            { h: 'Order', c: (o: any) => shortId(o.id) },
            { h: 'Product', c: (o: any) => itemsLabel(o) },
            { h: 'Buyer', c: (o: any) => o.buyer.user.name },
            { h: 'Total', c: (o: any) => money(o.totalAmount) },
            { h: 'Status', c: (o: any) => <Badge value={o.status} /> },
            { h: 'Date', c: (o: any) => date(o.createdAt) },
          ]} />
        </div>
      </div>
    </>
  );
}
