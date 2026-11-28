import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Table, date, useApi, useList, useSubmit, type Page } from '../ui';

/** Super Admin view of every login on the platform. Sellers/Buyers are created from their own pages. */
export default function Users() {
  const { user: me } = useAuth();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const list = useList({ search, role });
  const { data, loading, error, reload } = useApi<Page<any>>(`/users${list.query}`);
  const enterprises = useApi<Page<any>>('/enterprises?limit=100&sort=name&order=asc');
  const [form, setForm] = useState<any>(null);
  const { busy, run } = useSubmit();
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...form, enterpriseId: form.role === 'ENTERPRISE' ? form.enterpriseId : undefined };
    if (await run(() => api('/users', { method: 'POST', body }), 'User created')) { setForm(null); reload(); }
  };
  const toggle = (u: any) => run(() => api(`/users/${u.id}`, { method: 'PATCH', body: { isActive: !u.isActive } }), u.isActive ? 'User disabled' : 'User enabled').then(reload);
  const remove = (u: any) => confirm(`Delete ${u.email}?`) && run(() => api(`/users/${u.id}`, { method: 'DELETE' }), 'User deleted').then(reload);

  return (
    <>
      <PageHeader title="Users" subtitle="All platform logins" action={<Button onClick={() => setForm({ name: '', email: '', password: '', role: 'ENTERPRISE', enterpriseId: '' })}>+ New admin user</Button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input placeholder="Search name or email…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
        <Select value={role} onChange={(e) => setRole(e.target.value)} className="max-w-[12rem]">
          <option value="">All roles</option>
          {['SUPER_ADMIN', 'ENTERPRISE', 'SELLER', 'BUYER'].map((r) => <option key={r}>{r}</option>)}
        </Select>
      </div>
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error} empty="No users found." cols={[
        { h: 'Name', sort: 'name', c: (u) => <div><div className="font-medium">{u.name}</div><div className="text-xs text-gray-500">{u.email}</div></div> },
        { h: 'Role', sort: 'role', c: (u) => <Badge value={u.role} /> },
        { h: 'Enterprise', c: (u) => u.enterprise?.name ?? '—' },
        { h: 'Status', c: (u) => <Badge value={u.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
        { h: 'Created', sort: 'createdAt', c: (u) => date(u.createdAt) },
        { h: '', className: 'text-right whitespace-nowrap', c: (u) => u.id === me!.id ? <span className="text-xs text-gray-400">You</span> : (
          <>
            <Button variant="ghost" onClick={() => toggle(u)}>{u.isActive ? 'Disable' : 'Enable'}</Button>
            <Button variant="ghost" className="text-red-600" onClick={() => remove(u)}>Delete</Button>
          </>
        ) },
      ]} />

      <Modal title="New admin user" open={!!form} onClose={() => setForm(null)}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Name"><Input required minLength={2} value={form.name} onChange={set('name')} /></Field>
            <Field label="Email"><Input required type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Password"><Input required type="password" minLength={6} value={form.password} onChange={set('password')} /></Field>
            <Field label="Role">
              <Select value={form.role} onChange={set('role')}><option value="ENTERPRISE">ENTERPRISE (admin of an enterprise)</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></Select>
            </Field>
            {form.role === 'ENTERPRISE' && (
              <Field label="Enterprise">
                <Select required value={form.enterpriseId} onChange={set('enterpriseId')}>
                  <option value="">Select enterprise…</option>
                  {enterprises.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </Select>
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
              <Button disabled={busy}>{busy ? 'Saving…' : 'Create'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
