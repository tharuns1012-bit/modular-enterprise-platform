import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { useOnNotification } from '../notifications';
import { Card, ErrorBox, PageHeader, SkeletonCards, StatCard, money, useApi } from '../ui';

// Validated categorical slots 1-2 (dataviz palette, light surface): identity, never rank.
const SALES = '#2a78d6';
const REVENUE = '#eb6834';
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const inrShort = (v: number) => `₹${compact.format(v)}`;
const monthName = (ym: string, opts: Intl.DateTimeFormatOptions = { month: 'short' }) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', opts);
const dayName = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Round an axis maximum up to 1/2/2.5/5 × 10^k so gridlines land on clean values. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 2.5, 5, 10].find((m) => m * p >= v) ?? 10) * p;
}

/** Bar with 4px rounded top corners and a square base sitting on the baseline. */
function barPath(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Width of a container, kept in sync on resize, so SVG text stays crisp instead of scaling. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measure right away: ResizeObserver only reports on painted frames (not in a background tab).
    setW(Math.floor(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

/** Floating tooltip positioned over the chart (HTML so text wraps and reads well). */
const Tip = ({ x, children }: { x: number; children: ReactNode }) => (
  <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-md" style={{ left: x }}>
    {children}
  </div>
);
const Swatch = ({ color }: { color: string }) => <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden="true" />;

type Axis = { max: number; ticks: number[] };
const axis = (max: number, count = 4): Axis => {
  const m = niceMax(max);
  return { max: m, ticks: Array.from({ length: count + 1 }, (_, i) => (m / count) * i) };
};

const M = { top: 16, right: 8, bottom: 26, left: 52 }; // chart margins

const EmptyChart = ({ text }: { text: string }) => (
  <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-gray-200 text-sm text-gray-500">{text}</div>
);

/* ---------------------------------------------------------------- monthly sales vs revenue */
type MonthRow = { month: string; sales: number; revenue: number; orders: number };
// Wrapper decides empty vs chart; the chart part owns its size observer, so it measures whenever it mounts
// (e.g. when the first order arrives live on a page that started empty).
function MonthlyChart({ rows }: { rows: MonthRow[] }) {
  if (rows.every((r) => !r.sales && !r.revenue)) return <EmptyChart text="No sales in the last 12 months yet. Bars appear here as orders come in." />;
  return <MonthlyBars rows={rows} />;
}

function MonthlyBars({ rows }: { rows: MonthRow[] }) {
  const { ref, w } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const H = 260;
  const plotW = Math.max(0, w - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const ax = axis(Math.max(...rows.map((r) => Math.max(r.sales, r.revenue))));
  const group = plotW / rows.length;
  const bar = Math.max(3, Math.min(18, (group - 10) / 2));
  const y = (v: number) => M.top + plotH - (v / ax.max) * plotH;
  const everyOther = group < 34;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={`Sales and revenue for the last 12 months. Latest month: sales ${money(rows[rows.length - 1].sales)}, revenue ${money(rows[rows.length - 1].revenue)}.`}>
          {ax.ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} stroke={t ? '#f1f1ef' : '#d4d4d0'} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-gray-500 text-[11px] tabular-nums">{inrShort(t)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const gx = M.left + i * group;
            const cx = gx + group / 2;
            return (
              <g key={r.month}>
                {hover === i && <rect x={gx + 2} y={M.top} width={group - 4} height={plotH} rx={4} className="fill-gray-100" />}
                {[[r.sales, SALES, cx - bar - 1], [r.revenue, REVENUE, cx + 1]].map(([v, color, x], k) => (
                  (v as number) > 0 && (
                    <motion.path key={k} d={barPath(x as number, y(v as number), bar, M.top + plotH - y(v as number))} fill={color as string}
                      initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.5, delay: i * 0.03 }}
                      style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }} />
                  )
                ))}
                {(!everyOther || (rows.length - 1 - i) % 2 === 0) && (
                  <text x={cx} y={H - 8} textAnchor="middle" className="fill-gray-500 text-[11px]">
                    {r.month.endsWith('-01') ? monthName(r.month, { month: 'short', year: '2-digit' }) : monthName(r.month)}
                  </text>
                )}
                {/* Hit target: the whole column, taller and wider than the bars. */}
                <rect x={gx} y={M.top} width={group} height={plotH + M.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <Tip x={Math.min(Math.max(M.left + hover * group + group / 2, 90), w - 90)}>
          <div className="mb-1 font-medium text-gray-900">{monthName(rows[hover].month, { month: 'long', year: 'numeric' })}</div>
          <div className="flex items-center gap-2 text-gray-700"><Swatch color={SALES} />Sales <span className="ml-auto pl-3 tabular-nums">{money(rows[hover].sales)}</span></div>
          <div className="flex items-center gap-2 text-gray-700"><Swatch color={REVENUE} />Revenue <span className="ml-auto pl-3 tabular-nums">{money(rows[hover].revenue)}</span></div>
          <div className="mt-1 text-gray-500">{rows[hover].orders} order{rows[hover].orders === 1 ? '' : 's'}</div>
        </Tip>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- orders per day */
type DayRow = { day: string; orders: number };
function DailyChart({ rows }: { rows: DayRow[] }) {
  if (rows.every((r) => !r.orders)) return <EmptyChart text="No orders in the last 30 days." />;
  return <DailyBars rows={rows} />;
}

function DailyBars({ rows }: { rows: DayRow[] }) {
  const { ref, w } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const H = 180;
  const plotW = Math.max(0, w - M.left - M.right);
  const plotH = H - M.top - M.bottom;
  const max = Math.max(...rows.map((r) => r.orders));
  const ax = axis(Math.max(4, max), 4);
  const slot = plotW / rows.length;
  const bar = Math.max(2, slot - 2); // 2px surface gap between adjacent bars
  const y = (v: number) => M.top + plotH - (v / ax.max) * plotH;

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={`Orders placed per day for the last 30 days; busiest day had ${max}.`}>
          {ax.ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} stroke={t ? '#f1f1ef' : '#d4d4d0'} />
              <text x={M.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-gray-500 text-[11px] tabular-nums">{t}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const x = M.left + i * slot + 1;
            return (
              <g key={r.day}>
                {r.orders > 0 && (
                  <motion.path d={barPath(x, y(r.orders), bar, M.top + plotH - y(r.orders))} fill={hover === i ? '#1c5cab' : SALES}
                    initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.4, delay: i * 0.015 }}
                    style={{ transformBox: 'fill-box', transformOrigin: 'bottom' }} />
                )}
                {/* weekly ticks, but never crowding the "Today" label at the end */}
                {((i % 7 === 0 && i < rows.length - 4) || i === rows.length - 1) && (
                  <text x={x + bar / 2} y={H - 8} textAnchor="middle" className="fill-gray-500 text-[11px]">{i === rows.length - 1 ? 'Today' : dayName(r.day)}</text>
                )}
                <rect x={M.left + i * slot} y={M.top} width={slot} height={plotH + M.bottom} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <Tip x={Math.min(Math.max(M.left + hover * slot + slot / 2, 60), w - 60)}>
          <div className="font-medium text-gray-900">{dayName(rows[hover].day)}</div>
          <div className="text-gray-700 tabular-nums">{rows[hover].orders} order{rows[hover].orders === 1 ? '' : 's'}</div>
        </Tip>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- top products */
function TopProducts({ rows }: { rows: { id: string; name: string; units: number; sales: number }[] }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-gray-500">No sales in the last 12 months.</p>;
  const max = rows[0].sales;
  return (
    <ol className="space-y-3">
      {rows.map((p, i) => (
        <li key={p.id}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-gray-800"><span className="mr-2 text-gray-400 tabular-nums">{i + 1}</span>{p.name}</span>
            <span className="shrink-0 tabular-nums text-gray-600">{money(p.sales)} · {p.units} unit{p.units === 1 ? '' : 's'}</span>
          </div>
          <div className="h-2 rounded-full bg-gray-100">
            <motion.div className="h-2 rounded-full" style={{ background: SALES }} initial={{ width: 0 }} animate={{ width: `${(p.sales / max) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.08 }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/* ---------------------------------------------------------------- page */
export default function Analytics() {
  const { data, loading, error, reload } = useApi<any>(`/analytics?tz=${encodeURIComponent(TZ)}`);
  useOnNotification(useCallback(() => reload(), [reload])); // new order / payment: charts update live

  if (loading && !data) return <><PageHeader title="Analytics" /><SkeletonCards count={4} /></>;
  if (error) return <ErrorBox msg={error} />;
  const t = data.totals;

  return (
    <>
      <PageHeader title="Analytics" subtitle={`Same numbers as Finance, grouped by month and day (${data.timeZone})`} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Sales · last 12 months" value={money(t.sales)} />
        <StatCard label="Revenue collected · 12 months" value={money(t.revenue)} />
        <StatCard label="Average order" value={money(t.averageOrder)} />
        <StatCard label="Orders · last 30 days" value={t.ordersLast30Days} />
      </div>

      <Card className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Sales vs revenue collected, by month</h2>
          <div className="flex gap-4 text-xs text-gray-600">
            <span className="flex items-center gap-1.5"><Swatch color={SALES} />Sales (orders placed)</span>
            <span className="flex items-center gap-1.5"><Swatch color={REVENUE} />Revenue (payments received)</span>
          </div>
        </div>
        <MonthlyChart rows={data.monthly} />
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-indigo-600">Show as table</summary>
          <table className="mt-2 w-full text-left text-xs">
            <thead className="text-gray-500"><tr><th className="py-1 font-medium">Month</th><th className="text-right font-medium">Orders</th><th className="text-right font-medium">Sales</th><th className="text-right font-medium">Revenue</th></tr></thead>
            <tbody className="divide-y tabular-nums">
              {data.monthly.map((r: any) => (
                <tr key={r.month}><td className="py-1">{monthName(r.month, { month: 'long', year: 'numeric' })}</td><td className="text-right">{r.orders}</td><td className="text-right">{money(r.sales)}</td><td className="text-right">{money(r.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <h2 className="mb-3 font-semibold">Orders placed per day · last 30 days</h2>
          <DailyChart rows={data.daily} />
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="mb-4 font-semibold">Top products · last 12 months</h2>
          <TopProducts rows={data.topProducts} />
        </Card>
      </div>
    </>
  );
}
