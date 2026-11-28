import { useAuth } from '../auth';
import { Badge, ErrorBox, PageHeader, SkeletonCards, StatCard, Table, date, money, itemsLabel, shortId, useApi, useList, type Page } from '../ui';

/** Order -> Payment -> Revenue, scoped to the caller (platform / enterprise / seller). */
export default function Finance() {
  const { user } = useAuth();
  const summary = useApi<any>('/finance/summary');
  const list = useList({}, 'updatedAt');
  const payments = useApi<Page<any>>(`/finance/payments${list.query}`);
  const s = summary.data;

  return (
    <>
      <PageHeader title={user!.role === 'SELLER' ? 'My Sales' : 'Finance'} subtitle="Revenue counts only captured (paid) payments" />
      {summary.error ? <ErrorBox msg={summary.error} /> : !s ? <SkeletonCards count={4} /> : (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label={`Total Sales (${s.totalOrders} orders)`} value={money(s.totalSales)} />
          <StatCard label={`Revenue · ${s.paidOrders} paid orders`} value={<span className="text-emerald-600">{money(s.revenue)}</span>} />
          <StatCard label={`Pending Payments · ${s.pendingOrders} orders`} value={<span className="text-amber-600">{money(s.pendingPayments)}</span>} />
          <StatCard label="Refunded" value={money(s.refunded)} />
        </div>
      )}
      <h2 className="mb-3 font-semibold">Payments</h2>
      <Table rows={payments.data?.items ?? null} total={payments.data?.total} list={list} loading={payments.loading} error={payments.error} empty="No payments yet." cols={[
        { h: 'Order', c: (p) => shortId(p.orderId) },
        { h: 'Product', c: (p) => itemsLabel(p.order) },
        { h: 'Buyer', c: (p) => p.order.buyer.user.name },
        ...(user!.role !== 'SELLER' ? [{ h: 'Seller', c: (p: any) => p.order.seller.user.name }] : []),
        ...(user!.role === 'SUPER_ADMIN' ? [{ h: 'Enterprise', c: (p: any) => p.order.enterprise.name }] : []),
        { h: 'Amount', sort: 'amount', c: (p) => money(p.amount) },
        { h: 'Payment', sort: 'status', c: (p) => <Badge value={p.status} /> },
        { h: 'Method', c: (p) => p.method ?? '—' },
        { h: 'Invoice', c: (p) => p.invoiceNumber
          ? <a href={`/invoice/${p.orderId}`} target="_blank" rel="noopener" className="font-mono text-xs text-indigo-600 hover:underline">{p.invoiceNumber}</a>
          : <span className="text-gray-400">—</span> },
        { h: 'Order status', c: (p) => <Badge value={p.order.status} /> },
        { h: 'Paid at', sort: 'paidAt', c: (p) => (p.paidAt ? date(p.paidAt) : '—') },
      ]} />
    </>
  );
}
