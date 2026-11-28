import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Spinner, Table, Textarea, date, money, shortId, itemsLabel, useApi, useList, useSubmit, type Page } from '../ui';

/** CRM = buyers (customers) + their orders + communication notes. */
export default function Crm() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const list = useList({ search, status });
  const { data, loading, error, reload } = useApi<Page<any>>(`/crm/customers${list.query}`);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="CRM" subtitle="Customers, contact info, orders and communication notes" />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input placeholder="Search customers…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[12rem]">
          <option value="">All statuses</option><option>LEAD</option><option>ACTIVE</option><option>INACTIVE</option>
        </Select>
      </div>
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error} empty="No customers found." cols={[
        { h: 'Customer', sort: 'name', c: (b) => <div><div className="font-medium">{b.user.name}</div><div className="text-xs text-gray-500">{b.user.email}</div></div> },
        { h: 'Phone', c: (b) => b.phone ?? '—' },
        { h: 'Orders', c: (b) => b._count.orders },
        { h: 'Total spent', c: (b) => money(b.totalSpent) },
        { h: 'Last order', c: (b) => (b.lastOrderAt ? date(b.lastOrderAt) : '—') },
        { h: 'Notes', c: (b) => b._count.notes },
        { h: 'Status', sort: 'status', c: (b) => <Badge value={b.status} /> },
        { h: '', className: 'text-right', c: (b) => <Button variant="ghost" onClick={() => setOpenId(b.id)}>Open</Button> },
      ]} />
      {openId && <CustomerModal id={openId} onClose={() => { setOpenId(null); reload(); }} />}
    </>
  );
}

function CustomerModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: c, loading, reload } = useApi<any>(`/crm/customers/${id}`);
  const [note, setNote] = useState('');
  const { busy, run } = useSubmit();

  const addNote = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api(`/crm/customers/${id}/notes`, { method: 'POST', body: { note } }), 'Note added')) { setNote(''); reload(); }
  };
  // Customer status lives on the Buyer record — reuse the buyers API, no duplicate data.
  const setStatus = (status: string) => run(() => api(`/buyers/${id}`, { method: 'PATCH', body: { status } }), 'Status updated').then(reload);

  return (
    <Modal wide title={c ? c.user.name : 'Customer'} open onClose={onClose}>
      {loading && !c ? <Spinner /> : c && (
        <div className="space-y-6">
          <div className="grid gap-4 text-sm sm:grid-cols-4">
            <div><div className="text-xs uppercase text-gray-400">Email</div>{c.user.email}</div>
            <div><div className="text-xs uppercase text-gray-400">Phone</div>{c.phone ?? '—'}</div>
            <div><div className="text-xs uppercase text-gray-400">Address</div>{c.address ?? '—'}</div>
            <Field label="Status">
              <Select value={c.status} onChange={(e) => setStatus(e.target.value)}><option>LEAD</option><option>ACTIVE</option><option>INACTIVE</option></Select>
            </Field>
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Orders</h3>
            <Table rows={c.orders} loading={false} error="" empty="No orders yet." cols={[
              { h: 'Order', c: (o: any) => shortId(o.id) },
              { h: 'Product', c: (o: any) => itemsLabel(o) },
              { h: 'Total', c: (o: any) => money(o.totalAmount) },
              { h: 'Status', c: (o: any) => <Badge value={o.status} /> },
              { h: 'Payment', c: (o: any) => <Badge value={o.payment?.status ?? 'PENDING'} /> },
              { h: 'Date', c: (o: any) => date(o.createdAt) },
            ]} />
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Communication notes</h3>
            <form onSubmit={addNote} className="mb-3 flex gap-2">
              <div className="flex-1"><Textarea rows={2} required maxLength={2000} placeholder="e.g. Called about bulk discount…" value={note} onChange={(e) => setNote(e.target.value)} /></div>
              <Button disabled={busy || !note.trim()}>Add</Button>
            </form>
            {c.notes.length ? (
              <ul className="space-y-2">
                {c.notes.map((n: any) => (
                  <li key={n.id} className="rounded-lg border bg-gray-50 p-3 text-sm">
                    <p>{n.note}</p>
                    <p className="mt-1 text-xs text-gray-500">{n.author.name} · {date(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-gray-500">No notes yet.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}
