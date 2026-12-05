// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Executive DSS Charts (Bar, Line, Donut, Metric) with Leading/Lagging KPI
 * semantics and interactive cross-filtering for DX-Lab Tier-2 BI dashboards.
 */
import { cn } from '../../lib/utils';

export interface DssDatum {
  label: string;
  value: number;
  raw?: Record<string, unknown>;
}

const PALETTE = [
  '#2563EB', // blue-600
  '#0D9488', // teal-600
  '#7C3AED', // violet-600
  '#EA580C', // orange-600
  '#0891B2', // cyan-600
  '#DB2777', // pink-600
  '#059669', // emerald-600
  '#D97706', // amber-600
];

export function DssIndicatorBadge({ role }: { role?: 'leading' | 'lagging' | 'operational' }) {
  if (!role) return null;
  if (role === 'leading') {
    return (
      <span className="inline-flex items-center rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-800 ring-1 ring-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:ring-cyan-800">
        Leading · Dẫn dắt
      </span>
    );
  }
  if (role === 'lagging') {
    return (
      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 ring-1 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800">
        Lagging · Kết quả
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
      Vận hành
    </span>
  );
}

export function extractChartSeries(rows: Array<Record<string, unknown>>): DssDatum[] {
  if (!rows.length) return [];
  const sample = rows[0] || {};
  const keys = Object.keys(sample);
  const labelKey =
    keys.find((k) => ['key', 'label', 'name', 'category', 'status', 'period', 'district'].includes(k.toLowerCase())) ||
    keys.find((k) => typeof sample[k] === 'string') ||
    keys[0];
  const valueKey =
    keys.find((k) => ['count', 'total', 'value', 'sum', 'amount', 'metric', 'score'].includes(k.toLowerCase())) ||
    keys.find((k) => typeof sample[k] === 'number');

  return rows.slice(0, 14).map((row, idx) => {
    const label = String(row[labelKey] ?? `#${idx + 1}`).slice(0, 28);
    const val = valueKey ? Number(row[valueKey]) : 1;
    return {
      label,
      value: Number.isFinite(val) ? val : 0,
      raw: row,
    };
  });
}

export function DssDailyTrend({ rows }: {
  rows: Array<{ date: string; total: number; closed: number }>;
}) {
  if (!rows.length) return <p className="py-6 text-center text-xs text-dx-muted">Chưa có dữ liệu theo ngày.</p>;

  const firstDay = Date.parse(rows[0].date);
  const span = Date.parse(rows[rows.length - 1].date) - firstDay;
  const max = rows.reduce((highest, row) => Math.max(highest, row.total, row.closed), 1);
  const x = (date: string) => span ? 42 + (Date.parse(date) - firstDay) * 460 / span : 272;
  const y = (count: number) => 132 - count * 106 / max;
  return <>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-dx-muted">
      <span><span aria-hidden="true" className="mr-1.5 inline-block w-4 align-middle border-t-2 border-blue-600" />Tiếp nhận</span>
      <span><span aria-hidden="true" className="mr-1.5 inline-block w-4 align-middle border-t-2 border-dashed border-teal-600" />Hoàn tất</span>
    </div>
    <svg viewBox="0 0 544 176" className="w-full" role="img" aria-label="Số hồ sơ tiếp nhận và hoàn tất theo ngày UTC">
      <path d="M42 26H502 M42 132H502" stroke="currentColor" opacity=".2" />
      <text x="35" y="30" textAnchor="end" className="fill-dx-muted" fontSize="14">{max}</text>
      <text x="35" y="136" textAnchor="end" className="fill-dx-muted" fontSize="14">0</text>
      {(['total', 'closed'] as const).map((key) => (
        <g key={key} stroke={key === 'total' ? '#2563eb' : '#0d9488'}>
          <polyline points={rows.map(row => `${x(row.date)},${y(row[key])}`).join(' ')} fill="none"
            strokeWidth="3" strokeDasharray={key === 'closed' ? '7 5' : undefined} />
          {rows.length <= 16 && rows.map(row => key === 'closed'
            ? <rect key={row.date} x={x(row.date) - 3} y={y(row[key]) - 3} width="6" height="6" className="fill-dx-surface" strokeWidth="2" />
            : <circle key={row.date} cx={x(row.date)} cy={y(row[key])} r="3.5" className="fill-dx-surface" strokeWidth="2" />)}
        </g>
      ))}
      <text x={span ? 42 : 272} y="158" textAnchor={span ? 'start' : 'middle'} className="fill-dx-muted" fontSize="14">{rows[0].date}</text>
      {span > 0 && <text x="502" y="158" textAnchor="end" className="fill-dx-muted" fontSize="14">{rows[rows.length - 1].date}</text>}
    </svg>
    <details className="text-xs">
      <summary className="cursor-pointer font-medium text-dx-fg">Xem số liệu theo ngày</summary>
      <div className="max-h-56 overflow-auto">
        <table className="mt-2 w-full text-left">
          <thead className="sticky top-0 bg-dx-surface">
            <tr><th scope="col">Ngày UTC</th><th scope="col">Tiếp nhận</th><th scope="col">Hoàn tất</th></tr>
          </thead>
          <tbody>{rows.map(row => <tr key={row.date} className="border-t border-dx-line">
            <td className="py-1 tabular-nums">{row.date}</td><td>{row.total}</td><td>{row.closed}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}

export function DssChart({
  kind,
  rows,
  activeLabel,
  onSelectLabel,
}: {
  kind: string;
  rows: Array<Record<string, unknown>>;
  activeLabel?: string;
  onSelectLabel?: (label: string) => void;
}) {
  const series = extractChartSeries(rows);
  if (!series.length) {
    return <p className="py-6 text-center text-xs text-dx-muted">Chưa có dữ liệu biểu đồ.</p>;
  }

  if (kind === 'metric') {
    const total = series.reduce((acc, item) => acc + item.value, 0);
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {series.slice(0, 6).map((item, idx) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelectLabel?.(item.label)}
            className={cn(
              'rounded-xl border p-3 text-left transition',
              activeLabel === item.label
                ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/40'
                : 'border-dx-line bg-dx-subtle/40 hover:border-blue-300',
            )}
          >
            <p className="truncate text-[11px] font-medium text-dx-muted">{item.label}</p>
            <p className="mt-1 font-mono text-2xl font-bold" style={{ color: PALETTE[idx % PALETTE.length] }}>
              {item.value.toLocaleString('vi-VN')}
            </p>
          </button>
        ))}
        {series.length > 1 ? (
          <div className="rounded-xl border border-dashed border-dx-line bg-dx-surface p-3">
            <p className="text-[11px] font-medium text-dx-muted">Tổng hợp</p>
            <p className="mt-1 font-mono text-2xl font-bold text-dx-fg">{total.toLocaleString('vi-VN')}</p>
          </div>
        ) : null}
      </div>
    );
  }

  if (kind === 'donut' || kind === 'pie') {
    const sum = Math.max(
      1,
      series.reduce((acc, s) => acc + Math.max(0, s.value), 0),
    );
    let offset = 0;
    const radius = 56;
    const circ = 2 * Math.PI * radius;
    return (
      <div className="flex flex-wrap items-center gap-6">
        <svg viewBox="0 0 160 160" className="h-40 w-40 shrink-0" role="img" aria-label="Biểu đồ tỷ trọng">
          {series.map((item, idx) => {
            const frac = Math.max(0, item.value) / sum;
            const dash = frac * circ;
            const el = (
              <circle
                key={item.label}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={PALETTE[idx % PALETTE.length]}
                strokeWidth={activeLabel === item.label ? 26 : 22}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 80 80)"
                className="cursor-pointer transition-all"
                onClick={() => onSelectLabel?.(item.label)}
              />
            );
            offset += dash;
            return el;
          })}
          <text x="80" y="76" textAnchor="middle" className="fill-dx-muted text-[10px] font-semibold">
            TỔNG
          </text>
          <text x="80" y="96" textAnchor="middle" className="fill-dx-fg text-[16px] font-bold">
            {sum.toLocaleString('vi-VN')}
          </text>
        </svg>
        <div className="grid flex-1 gap-1.5 text-xs">
          {series.map((item, idx) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onSelectLabel?.(item.label)}
              className={cn(
                'flex items-center justify-between rounded-lg px-2 py-1 text-left transition',
                activeLabel === item.label ? 'bg-blue-50 font-semibold dark:bg-blue-950/40' : 'hover:bg-dx-subtle',
              )}
            >
              <span className="flex items-center gap-2 truncate">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: PALETTE[idx % PALETTE.length] }} />
                <span className="truncate text-dx-fg">{item.label}</span>
              </span>
              <span className="font-mono text-dx-muted">
                {item.value.toLocaleString('vi-VN')} ({Math.round((Math.max(0, item.value) / sum) * 100)}%)
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (kind === 'line' || kind === 'trend') {
    const maxVal = Math.max(1, ...series.map((s) => s.value));
    const width = 560;
    const height = 180;
    const padX = 28;
    const padY = 22;
    const step = series.length > 1 ? (width - padX * 2) / (series.length - 1) : 0;
    const pts = series.map((item, idx) => {
      const x = padX + idx * step;
      const y = height - padY - (Math.max(0, item.value) / maxVal) * (height - padY * 2);
      return { x, y, ...item };
    });
    const pathD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${pathD} L ${pts[pts.length - 1].x.toFixed(1)} ${height - padY} L ${pts[0].x.toFixed(1)} ${height - padY} Z`;
    return (
      <div className="space-y-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label="Biểu đồ xu hướng">
          <defs>
            <linearGradient id="dss-line-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563EB" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={areaD} fill="url(#dss-line-grad)" />
          <path d={pathD} fill="none" stroke="#2563EB" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {pts.map((p) => (
            <g key={p.label} className="cursor-pointer" onClick={() => onSelectLabel?.(p.label)}>
              <circle
                cx={p.x}
                cy={p.y}
                r={activeLabel === p.label ? 6.5 : 4.5}
                fill={activeLabel === p.label ? '#0D9488' : '#2563EB'}
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <text x={p.x} y={Math.max(12, p.y - 8)} textAnchor="middle" className="fill-dx-fg text-[10px] font-semibold">
                {p.value}
              </text>
              <text x={p.x} y={height - 4} textAnchor="middle" className="fill-dx-muted text-[9px]">
                {p.label.slice(0, 10)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  // Default: Horizontal Bar chart (crisp & readable for categorical/status breakdowns)
  const maxVal = Math.max(1, ...series.map((s) => s.value));
  return (
    <div className="space-y-2">
      {series.map((item, idx) => {
        const pct = Math.max(4, Math.round((Math.max(0, item.value) / maxVal) * 100));
        const selected = activeLabel === item.label;
        return (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelectLabel?.(item.label)}
            className={cn(
              'block w-full rounded-lg px-2 py-1.5 text-left transition',
              selected ? 'bg-blue-50 ring-1 ring-blue-300 dark:bg-blue-950/40 dark:ring-blue-700' : 'hover:bg-dx-subtle/70',
            )}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-dx-fg">{item.label}</span>
              <span className="font-mono font-semibold text-dx-fg">{item.value.toLocaleString('vi-VN')}</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, backgroundColor: PALETTE[idx % PALETTE.length] }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}
