import { useState } from 'react';
import { Badge, Button, Input, PageHeader, Select, Table, ago, date, useApi, useList, type Page } from '../ui';

const AREAS = [
  ['auth', 'Logins'], ['enterprises', 'Enterprises'], ['users', 'Users'], ['sellers', 'Sellers'], ['buyers', 'Buyers'],
  ['products', 'Products'], ['orders', 'Orders'], ['crm', 'CRM'], ['finance', 'Payments'], ['reviews', 'Reviews'],
];
const AREA_LABEL = Object.fromEntries(AREAS);

/** Security-relevant or destructive actions stand out in red. */
const ALERT = new Set(['auth.login_failed', 'auth.login_blocked', 'auth.session_revoked']);
const tone = (action: string) =>
  ALERT.has(action) || action.endsWith('.remove') ? 'bg-red-100 text-red-700'
    : action.startsWith('auth.') ? 'bg-violet-100 text-violet-700'
      : action.startsWith('orders.') || action.startsWith('finance.') ? 'bg-emerald-100 text-emerald-700'
        : 'bg-gray-100 text-gray-700';

// <input type="date"> gives a local calendar day; send the whole local day as an ISO range.
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

export default function Activity() {
  const [search, setSearch] = useState('');
  const [area, setArea] = useState('');
  const [enterpriseId, setEnterpriseId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = useList({ search, area, enterpriseId, from: dayStart(from), to: dayEnd(to) });
  const { data, loading, error, reload } = useApi<Page<any>>(`/activity${list.query}`);
  const enterprises = useApi<Page<any>>('/enterprises?limit=100&sort=name&order=asc');
  const filtered = search || area || enterpriseId || from || to;

  return (
    <>
      <PageHeader title="Activity" subtitle="Who did what across the platform: logins, failed logins and every change"
        action={<Button variant="secondary" onClick={reload}>Refresh</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input placeholder="Search person, email, text…" value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
        <Select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)} className="max-w-[10rem]">
          <option value="">All areas</option>
          {AREAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Select aria-label="Enterprise" value={enterpriseId} onChange={(e) => setEnterpriseId(e.target.value)} className="max-w-[12rem]">
          <option value="">All enterprises</option>
          {enterprises.data?.items.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm text-gray-600">From
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="w-auto" />
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-600">To
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="w-auto" />
        </label>
        {filtered && (
          <Button variant="ghost" onClick={() => { setSearch(''); setArea(''); setEnterpriseId(''); setFrom(''); setTo(''); }}>Clear filters</Button>
        )}
      </div>
      <Table rows={data?.items ?? null} total={data?.total} list={list} loading={loading} error={error}
        empty={filtered ? 'No activity matches these filters.' : 'No activity recorded yet.'} cols={[
          { h: 'When', sort: 'createdAt', c: (r) => <span title={date(r.createdAt)} className="whitespace-nowrap">{ago(r.createdAt)}</span> },
          { h: 'Who', sort: 'actorName', c: (r) => r.actorName
            ? <div><div className="font-medium">{r.actorName}</div><div className="flex items-center gap-1 text-xs text-gray-500">{r.actorRole && <Badge value={r.actorRole} />}</div></div>
            : <div className="text-gray-500">{r.actorEmail ?? 'System'}</div> },
          { h: 'Area', sort: 'action', c: (r) => (
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${tone(r.action)}`} title={r.action}>
              {AREA_LABEL[r.action.split('.')[0]] ?? r.action}
            </span>
          ) },
          { h: 'What happened', c: (r) => r.summary },
          { h: 'Enterprise', c: (r) => r.enterpriseName ?? '—' },
          { h: 'IP', c: (r) => <span className="font-mono text-xs text-gray-500">{r.ip?.replace('::ffff:', '') ?? '—'}</span> },
        ]} />
    </>
  );
}
