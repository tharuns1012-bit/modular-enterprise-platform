import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Table, Textarea, date, useApi, useList, useSubmit, type Page } from '../ui';

const blank = { name: '', email: '', phone: '', address: '', status: 'ACTIVE', adminName: '', adminEmail: '', adminPassword: '' };
const STATUS_FILTERS = [['', 'All statuses'], ['PENDING', 'Waiting for approval'], ['ACTIVE', 'Active'], ['INACTIVE', 'Inactive'], ['REJECTED', 'Rejected']];
/** Only approved enterprises can be switched on/off or have their status edited. */
const reviewed = (e: any) => e.status === 'ACTIVE' || e.status === 'INACTIVE';

export default function Enterprises() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  // ?status=PENDING (link from a sign-up notification) opens the approval queue.
  const [status, setStatus] = useState(params.get('status') ?? '');
  const list = useList({ search, status });
  const { data, loading, error, reload } = useApi<Page<any>>(`/enterprises${list.query}`);
  const [form, setForm] = useState<typeof blank | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [rejecting, setRejecting] = useState<any>(null);
  const [reason, setReason] = useState('');
  const { busy, run } = useSubmit();
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form!, [k]: e.target.value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const { adminName, adminEmail, adminPassword, status: st, ...ent } = form!;
    const ok = await run(
      () => editing
        ? api(`/enterprises/${editing.id}`, { method: 'PATCH', body: { ...ent, ...(reviewed(editing) && { status: st }) } })
        : api('/enterprises', { method: 'POST', body: form }),
      editing ? 'Enterprise updated' : 'Enterprise created with admin login',
    );
    if (ok) { setForm(null); reload(); }
  };

  const toggle = (en: any) => run(() => api(`/enterprises/${en.id}`, { method: 'PATCH', body: { status: en.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' } }), 'Status updated').then(reload);
  const approve = (en: any) => run(() => api(`/enterprises/${en.id}/approve`, { method: 'POST' }), `${en.name} approved. Its admin can sign in now.`).then(reload);
  const reject = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => api(`/enterprises/${rejecting.id}/reject`, { method: 'POST', body: { reason } }), `${rejecting.name} rejected`)) {
      setRejecting(null); setReason(''); reload();
    }
  };
  const remove = (en: any) => confirm(`Delete "${en.name}" and ALL its data (sellers, buyers, products, orders)?`) &&
    run(() => api(`/enterprises/${en.id}`, { method: 'DELETE' }), 'Enterprise deleted').then(reload);

  return (
    <>
      <PageHeader title="Enterprises" subtitle="Businesses using the platform, and sign-ups waiting for approval"
        action={<Button onClick={() => { setEditing(null); setForm(blank); }}>+ New enterprise</Button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
        <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={`max-w-[13rem] ${status === 'PENDING' ? '!border-amber-300 !bg-amber-50' : ''}`}>
          {STATUS_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </div>
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error}
        empty={status === 'PENDING' ? 'No sign-ups are waiting for approval.' : 'No enterprises found.'} cols={[
          { h: 'Name', sort: 'name', c: (e) => <div><div className="font-medium">{e.name}</div><div className="text-xs text-gray-500">{e.email}</div></div> },
          { h: 'Phone', c: (e) => e.phone ?? '—' },
          { h: 'Sellers', c: (e) => e._count.sellers },
          { h: 'Buyers', c: (e) => e._count.buyers },
          { h: 'Products', c: (e) => e._count.products },
          { h: 'Orders', c: (e) => e._count.orders },
          { h: 'Status', sort: 'status', c: (e) => (
            <div>
              <Badge value={e.status === 'PENDING' ? 'PENDING' : e.status} />
              {e.status === 'PENDING' && <div className="mt-0.5 text-[11px] text-amber-700">Signed up, needs approval</div>}
              {e.status === 'REJECTED' && e.rejectionReason && <div className="mt-0.5 max-w-[14rem] truncate text-[11px] text-red-600" title={e.rejectionReason}>{e.rejectionReason}</div>}
            </div>
          ) },
          { h: 'Created', sort: 'createdAt', c: (e) => date(e.createdAt) },
          { h: '', className: 'text-right whitespace-nowrap', c: (e) => (
            <>
              {e.status === 'PENDING' ? (
                <>
                  <Button className="!bg-emerald-600 !py-1 hover:!bg-emerald-700" disabled={busy} onClick={() => approve(e)}>Approve</Button>
                  <Button variant="ghost" className="text-red-600" onClick={() => { setRejecting(e); setReason(''); }}>Reject</Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" onClick={() => { setEditing(e); setForm({ ...blank, ...e, phone: e.phone ?? '', address: e.address ?? '' }); }}>Edit</Button>
                  {reviewed(e) && <Button variant="ghost" onClick={() => toggle(e)}>{e.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}</Button>}
                </>
              )}
              <Button variant="ghost" className="text-red-600" onClick={() => remove(e)}>Delete</Button>
            </>
          ) },
        ]} />

      <Modal title={rejecting ? `Reject ${rejecting.name}` : ''} open={!!rejecting} onClose={() => setRejecting(null)}>
        {rejecting && (
          <form onSubmit={reject} className="space-y-4">
            <p className="text-sm text-gray-600">The applicant sees this reason when they try to sign in.</p>
            <Field label="Reason"><Textarea rows={3} required minLength={5} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Could not verify the business email" /></Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setRejecting(null)}>Cancel</Button>
              <Button variant="danger" disabled={busy || reason.trim().length < 5}>Reject sign-up</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal title={editing ? 'Edit enterprise' : 'New enterprise'} open={!!form} onClose={() => setForm(null)}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Enterprise name"><Input required minLength={2} value={form.name} onChange={set('name')} /></Field>
            <Field label="Business email"><Input required type="email" value={form.email} onChange={set('email')} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone"><Input value={form.phone} onChange={set('phone')} /></Field>
              {(!editing || reviewed(editing)) && (
                <Field label="Status"><Select value={form.status} onChange={set('status')}><option>ACTIVE</option><option>INACTIVE</option></Select></Field>
              )}
            </div>
            <Field label="Address"><Input value={form.address} onChange={set('address')} /></Field>
            {!editing && (
              <div className="space-y-3 rounded-lg bg-gray-50 p-4">
                <p className="text-sm font-medium">Enterprise admin login</p>
                <Field label="Admin name"><Input required minLength={2} value={form.adminName} onChange={set('adminName')} /></Field>
                <Field label="Admin email"><Input required type="email" value={form.adminEmail} onChange={set('adminEmail')} /></Field>
                <Field label="Admin password"><Input required type="password" minLength={6} value={form.adminPassword} onChange={set('adminPassword')} /></Field>
              </div>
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
