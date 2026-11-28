import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorBox, Spinner, money, shortId, useApi } from '../ui';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Printable invoice for a paid order. "Print / Save as PDF" uses the browser's own print dialog,
 * so there is no PDF library: the print: styles hide the toolbar and drop the card styling.
 */
export default function Invoice() {
  const { id } = useParams();
  const { data: inv, loading, error } = useApi<any>(`/orders/${id}/invoice`);

  // The PDF file name defaults to the page title.
  useEffect(() => {
    if (inv) document.title = `${inv.invoiceNumber} · ${inv.enterprise.name}`;
    return () => { document.title = 'Enterprise Platform'; };
  }, [inv]);

  return (
    <div className="min-h-screen bg-gray-100 px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-3xl items-center justify-between print:hidden">
        <Link to="/orders" className="text-sm text-indigo-600 hover:underline">← Back to orders</Link>
        {inv && <Button onClick={() => window.print()}>Print / Save as PDF</Button>}
      </div>

      {loading && !inv ? <Spinner /> : error ? (
        <div className="mx-auto max-w-3xl"><ErrorBox msg={error} /></div>
      ) : inv && (
        <article className="relative mx-auto max-w-3xl overflow-hidden rounded-xl bg-white p-10 shadow-sm print:max-w-none print:rounded-none print:p-0 print:shadow-none">
          {inv.status === 'REFUNDED' && (
            <div className="pointer-events-none absolute right-8 top-24 rotate-[-14deg] rounded-lg border-4 border-red-500 px-4 py-1 text-3xl font-black tracking-widest text-red-500/80" aria-label="Refunded">
              REFUNDED
            </div>
          )}

          <header className="flex flex-wrap items-start justify-between gap-6 border-b pb-6">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{inv.enterprise.name}</h1>
              <div className="mt-1 space-y-0.5 text-sm text-gray-600">
                {inv.enterprise.address && <div>{inv.enterprise.address}</div>}
                <div>{inv.enterprise.email}{inv.enterprise.phone && ` · ${inv.enterprise.phone}`}</div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-3xl font-light uppercase tracking-widest text-gray-400">Invoice</div>
              <div className="mt-1 font-mono text-lg font-semibold">{inv.invoiceNumber}</div>
              <div className="text-sm text-gray-600">Issued {day(inv.issuedAt)}</div>
              <span className={`mt-2 inline-block rounded-full px-3 py-0.5 text-xs font-semibold ${inv.status === 'PAID' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                {inv.status === 'PAID' ? 'Paid' : 'Refunded'}
              </span>
            </div>
          </header>

          <section className="grid gap-6 py-6 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs font-semibold uppercase text-gray-400">Billed to</div>
              <div className="mt-1 font-medium text-gray-900">{inv.buyer.name}</div>
              <div className="text-gray-600">{inv.buyer.email}</div>
              {inv.buyer.phone && <div className="text-gray-600">{inv.buyer.phone}</div>}
              {inv.buyer.address && <div className="text-gray-600">{inv.buyer.address}</div>}
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-gray-400">Sold by</div>
              <div className="mt-1 font-medium text-gray-900">{inv.seller.name}</div>
              <div className="text-gray-600">on behalf of {inv.enterprise.name}</div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-gray-400">Order</div>
              <div className="mt-1 font-mono text-gray-900">{shortId(inv.order.id)}</div>
              <div className="text-gray-600">Placed {day(inv.order.createdAt)}</div>
              <div className="text-gray-600">Paid via {inv.payment.method}{inv.payment.reference && ` · ref ${inv.payment.reference}`}</div>
            </div>
          </section>

          <table className="w-full text-sm">
            <thead>
              <tr className="border-y bg-gray-50 text-left text-xs uppercase text-gray-500 print:bg-transparent">
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">Item</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Unit price</th>
                <th className="px-3 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {inv.lines.map((l: any, i: number) => (
                <tr key={i}>
                  <td className="px-3 py-2.5 text-gray-500">{i + 1}</td>
                  <td className="px-3 py-2.5"><div className="font-medium">{l.product}</div><div className="text-xs text-gray-500">{l.category}</div></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{l.quantity}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(l.unitPrice)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-gray-900">
                <td colSpan={4} className="px-3 py-3 text-right font-semibold">Total{inv.status === 'REFUNDED' ? ' (refunded)' : ' paid'}</td>
                <td className="px-3 py-3 text-right text-lg font-bold tabular-nums">{money(inv.total)}</td>
              </tr>
            </tfoot>
          </table>

          <footer className="mt-10 border-t pt-4 text-xs text-gray-500">
            <p>Prices are inclusive of applicable taxes. This is a computer-generated invoice and needs no signature.</p>
            <p className="mt-1">Payment transaction: <span className="font-mono">{inv.payment.transactionId ?? '—'}</span></p>
          </footer>
        </article>
      )}
    </div>
  );
}
