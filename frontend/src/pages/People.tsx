import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Table, date, useApi, useList, useSubmit, type Page } from '../ui';

/** Sellers and Buyers share the same shape (a login + a profile), so one page serves both. */
export default function People({ kind }: { kind: 'sellers' | 'buyers' }) {
  const { user, can } = useAuth();
  const isBuyers = kind === 'buyers';
  const canManage = can('SUPER_ADMIN', 'ENTERPRISE');
  const [search, setSearch] = useState('');
  const list = useList({ search });
  const { data, loading, error, reload } = useApi<Page<any>>(`/${kind}${list.query}`);
  const enterprises = useApi<Page<any>>(user!.role === 'SUPER_ADMIN' ? '/enterprises?limit=100&sort=name&order=asc' : null);
  const [form, setForm] = useState<any | null>(null);
  const { busy, run } = useSubmit();
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const label = isBuyers ? 'Buyer' : 'Seller';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const { id, name, email, password, enterpriseId, phone, address, status } = form;
    const body = id
      ? { name, phone, ...(isBuyers ? { address, status } : { status }) }
      : { name, email, password, phone, ...(isBuyers && { address, status }), ...(enterpriseId && { enterpriseId }) };
    const ok = await run(() => api(id ? `/${kind}/${id}` : `/${kind}`, { method: id ? 'PATCH' : 'POST', body }), `${label} saved`);
    if (ok) { setForm(null); reload(); }
  };
  const remove = (p: any) => confirm(`Delete ${p.user.name}?`) && run(() => api(`/${kind}/${p.id}`, { method: 'DELETE' }), `${label} deleted`).then(reload);

  return (
    <>
      <PageHeader
        title={isBuyers ? (user!.role === 'SELLER' ? 'My Buyers' : 'Buyers') : 'Sellers'}
        subtitle={isBuyers ? (user!.role === 'SELLER' ? 'Customers who ordered your products' : 'Customers of the enterprise') : 'People who sell products for the enterprise'}
        action={canManage && <Button onClick={() => setForm({ name: '', email: '', password: '', phone: '', address: '', status: isBuyers ? 'ACTIVE' : undefined, enterpriseId: '' })}>+ New {label.toLowerCase()}</Button>}
      />
      <Input placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-4 max-w-sm" />
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error} empty={`No ${kind} found.`} cols={[
        { h: 'Name', sort: 'name', c: (p) => <div><div className="font-medium">{p.user.name}</div><div className="text-xs text-gray-500">{p.user.email}</div></div> },
        { h: 'Phone', c: (p) => p.phone ?? '—' },
        ...(user!.role === 'SUPER_ADMIN' ? [{ h: 'Enterprise', c: (p: any) => p.enterprise.name }] : []),
        ...(isBuyers ? [{ h: 'Address', c: (p: any) => p.address ?? '—' }] : [{ h: 'Products', c: (p: any) => p._count.products }]),
        { h: 'Orders', c: (p) => p._count.orders },
        { h: 'Status', sort: 'status', c: (p) => <Badge value={p.status} /> },
        { h: 'Joined', sort: 'createdAt', c: (p) => date(p.createdAt) },
        { h: 'Login', c: (p) => (p.user.isActive ? 'Enabled' : 'Disabled') },
        ...(canManage ? [{ h: '', className: 'text-right whitespace-nowrap', c: (p: any) => (
          <>
            <Button variant="ghost" onClick={() => setForm({ id: p.id, name: p.user.name, phone: p.phone ?? '', address: p.address ?? '', status: p.status })}>Edit</Button>
            <Button variant="ghost" className="text-red-600" onClick={() => remove(p)}>Delete</Button>
          </>
        ) }] : []),
      ]} />

      <Modal title={form?.id ? `Edit ${label.toLowerCase()}` : `New ${label.toLowerCase()}`} open={!!form} onClose={() => setForm(null)}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Full name"><Input required minLength={2} value={form.name} onChange={set('name')} /></Field>
            {!form.id && (
              <>
                <Field label="Email (login)"><Input required type="email" value={form.email} onChange={set('email')} /></Field>
                <Field label="Password"><Input required type="password" minLength={6} value={form.password} onChange={set('password')} /></Field>
                {user!.role === 'SUPER_ADMIN' && (
                  <Field label="Enterprise">
                    <Select required value={form.enterpriseId} onChange={set('enterpriseId')}>
                      <option value="">Select enterprise…</option>
                      {enterprises.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </Select>
                  </Field>
                )}
              </>
            )}
            <Field label="Phone"><Input value={form.phone} onChange={set('phone')} /></Field>
            {isBuyers && <Field label="Address"><Input value={form.address} onChange={set('address')} /></Field>}
            {(isBuyers || form.id) && (
              <Field label={isBuyers ? 'Customer status' : 'Status (inactive disables login)'}>
                <Select value={form.status} onChange={set('status')}>
                  {(isBuyers ? ['LEAD', 'ACTIVE', 'INACTIVE'] : ['ACTIVE', 'INACTIVE']).map((s) => <option key={s}>{s}</option>)}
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
