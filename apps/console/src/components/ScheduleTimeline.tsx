// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo } from 'react';

const DAY_MS = 86_400_000;
const MAX_DAYS = 180;
const LABEL_WIDTH = 224;
const DAY_WIDTH = 36;
const LANE_HEIGHT = 28;
const BAR_HEIGHT = 22;
const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export interface ScheduleItem {
  id: string;
  title: string;
  status: string;
  startDate?: string;
  endDate?: string;
  assignee?: string;
}

export interface ScheduleGroup {
  value: string;
  label: string;
  role?: string;
  items: ScheduleItem[];
}

interface ScheduleTimelineProps {
  groups: ScheduleGroup[];
  onSelect?: (id: string) => void;
  emptyLabel?: string;
}

function startOfDay(value: number): number {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function addDays(value: number, amount: number): number {
  const date = new Date(value);
  date.setDate(date.getDate() + amount);
  return date.getTime();
}

function isWeekend(value: number): boolean {
  const day = new Date(value).getDay();
  return day === 0 || day === 6;
}

function dayNumber(value: number): string {
  return String(new Date(value).getDate()).padStart(2, '0');
}

function monthNumber(value: number): string {
  return String(new Date(value).getMonth() + 1).padStart(2, '0');
}

function shortDate(value?: string): string {
  const time = parseDate(value);
  if (!Number.isFinite(time)) return value || '—';
  return formatDay(time);
}

function formatDay(value: number): string {
  return `${dayNumber(value)}/${monthNumber(value)}`;
}

/** Parse `YYYY-MM-DD` as local midnight so day columns line up in every timezone. */
function parseDate(value?: string): number {
  if (!value) return NaN;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
  return Date.parse(value);
}

const STATUS_BAR: Record<string, string> = {
  done: 'bg-emerald-500/90 hover:bg-emerald-500',
  doing: 'bg-sky-500/90 hover:bg-sky-500',
  todo: 'bg-amber-500/90 hover:bg-amber-500',
};

const STATUS_LABEL: Record<string, string> = {
  done: 'Xong',
  doing: 'Đang làm',
  todo: 'Cần làm',
};

interface PlacedTask {
  item: ScheduleItem;
  lane: number;
}

export type { PlacedTask };

/** Greedy interval packing: overlapping tasks land on different vertical lanes. */
export function packScheduleLanes(items: ScheduleItem[], fallbackStart: number): { placed: PlacedTask[]; lanes: number } {
  const sorted = [...items].sort((a, b) => {
    const aStart = a.startDate ? parseDate(a.startDate) : fallbackStart;
    const bStart = b.startDate ? parseDate(b.startDate) : fallbackStart;
    const aEnd = a.endDate ? parseDate(a.endDate) : aStart;
    const bEnd = b.endDate ? parseDate(b.endDate) : bStart;
    return aStart - bStart || aEnd - bEnd || a.title.localeCompare(b.title);
  });
  const laneEnds: number[] = [];
  const placed: PlacedTask[] = [];
  for (const item of sorted) {
    const rawStart = item.startDate ? parseDate(item.startDate) : fallbackStart;
    const start = Number.isFinite(rawStart) ? rawStart : fallbackStart;
    const rawEnd = item.endDate ? parseDate(item.endDate) + DAY_MS : start + DAY_MS;
    const end = Number.isFinite(rawEnd) ? Math.max(rawEnd, start + DAY_MS) : start + DAY_MS;
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    placed.push({ item, lane });
  }
  return { placed, lanes: Math.max(1, laneEnds.length) };
}

export function ScheduleTimeline({ groups, onSelect, emptyLabel = 'Chưa có task nào có ngày bắt đầu/kết thúc để vẽ lịch.' }: ScheduleTimelineProps) {
  const datedItems = useMemo(() => groups.flatMap((group) => group.items).filter((item) => item.startDate || item.endDate), [groups]);

  const range = useMemo(() => {
    const times = datedItems.flatMap((item) => [item.startDate, item.endDate].filter(Boolean).map((value) => parseDate(value as string))).filter(Number.isFinite);
    if (!times.length) return null;
    const min = Math.min(...times);
    const max = Math.max(...times, min + DAY_MS);
    return { start: addDays(startOfDay(min), -1), end: addDays(startOfDay(max), 1) };
  }, [datedItems]);

  const days = useMemo(() => {
    if (!range) return [];
    const list: number[] = [];
    for (let time = range.start; time <= range.end && list.length < MAX_DAYS; time = addDays(time, 1)) {
      list.push(time);
    }
    return list.length ? list : [range.start];
  }, [range]);

  const months = useMemo(() => {
    const result: Array<{ key: string; label: string; count: number }> = [];
    for (const day of days) {
      const date = new Date(day);
      const key = `${date.getFullYear()}-${date.getMonth()}`;
      const current = result[result.length - 1];
      if (current && current.key === key) {
        current.count += 1;
      } else {
        result.push({ key, label: `Tháng ${date.getMonth() + 1} · ${date.getFullYear()}`, count: 1 });
      }
    }
    return result;
  }, [days]);

  const today = startOfDay(Date.now());
  const firstDay = days[0] ?? today;
  const totalSpan = Math.max(DAY_MS, days.length * DAY_MS);

  const visibleGroups = groups.filter((group) => group.items.some((item) => item.startDate || item.endDate));
  if (!visibleGroups.length) {
    return <p className="mt-3 text-xs text-dx-muted">{emptyLabel}</p>;
  }

  const position = (item: ScheduleItem) => {
    const parsedStart = item.startDate ? parseDate(item.startDate) : NaN;
    const parsedEnd = item.endDate ? parseDate(item.endDate) : NaN;
    const start = Number.isFinite(parsedStart) ? parsedStart : firstDay;
    const end = Number.isFinite(parsedEnd) ? parsedEnd + DAY_MS : start + DAY_MS;
    const left = Math.max(0, Math.min(100, ((Math.min(start, end) - firstDay) / totalSpan) * 100));
    const right = Math.max(0, Math.min(100, ((Math.max(start, end) - firstDay) / totalSpan) * 100));
    return { left, width: Math.max(2, right - left) };
  };

  return (
    <div className="mt-3">
      <div className="overflow-auto rounded-xl border border-dx-line" style={{ maxHeight: 520 }}>
        <div style={{ minWidth: LABEL_WIDTH + days.length * DAY_WIDTH }}>
          <div className="sticky top-0 z-20 bg-dx-surface">
            <div className="flex border-b border-dx-line/70">
              <div className="sticky left-0 z-30 flex w-56 shrink-0 items-end bg-dx-surface px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                Người làm
              </div>
              <div className="flex flex-1">
                {months.map((month) => (
                  <div
                    key={month.key}
                    className="border-l border-dx-line/60 py-1 text-center text-[10px] font-semibold text-dx-fg"
                    style={{ flexGrow: month.count, flexBasis: 0 }}
                  >
                    {month.label}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex border-b border-dx-line">
              <div className="sticky left-0 z-30 w-56 shrink-0 bg-dx-surface px-2 py-1 text-[10px] text-dx-muted">
                {days.length} ngày · {formatDay(firstDay)} → {formatDay(days[days.length - 1])}
              </div>
              <div className="flex flex-1">
                {days.map((day) => {
                  const weekend = isWeekend(day);
                  const isToday = day === today;
                  return (
                    <div
                      key={day}
                      className={`flex flex-col items-center justify-center border-l border-dx-line/50 py-1 leading-tight ${
                        isToday
                          ? 'bg-teal-100/70 text-teal-800 dark:bg-teal-900/40 dark:text-teal-200'
                          : weekend
                            ? 'bg-dx-subtle/80 text-dx-muted'
                            : 'text-dx-muted'
                      }`}
                      style={{ flexGrow: 1, flexBasis: 0 }}
                    >
                      <span className="text-[9px] font-semibold uppercase">{isToday ? 'Nay' : WEEKDAYS[new Date(day).getDay()]}</span>
                      <span className="font-mono text-[10px]">{dayNumber(day)}/{monthNumber(day)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {visibleGroups.map((group) => {
            const { placed, lanes } = packScheduleLanes(group.items, firstDay);
            const rowHeight = lanes * LANE_HEIGHT + 8;
            return (
              <div key={group.value} className="flex border-b border-dx-line/60 last:border-b-0">
                <div className="sticky left-0 z-10 flex w-56 shrink-0 flex-col justify-center gap-0.5 border-r border-dx-line/60 bg-dx-surface px-2" style={{ height: rowHeight }}>
                  <p className="truncate text-xs font-semibold" title={group.label}>{group.label}</p>
                  <p className="truncate text-[10px] text-dx-muted">
                    {group.role ? `${group.role} · ` : ''}{group.items.length} task · {lanes} làn
                  </p>
                </div>
                <div className="relative flex-1" style={{ height: rowHeight }}>
                  <div className="absolute inset-0 flex">
                    {days.map((day) => {
                      const isToday = day === today;
                      return (
                        <div
                          key={day}
                          className={`h-full border-l border-dx-line/40 ${
                            isToday ? 'bg-teal-50/80 dark:bg-teal-950/25' : isWeekend(day) ? 'bg-dx-subtle/50' : ''
                          }`}
                          style={{ flexGrow: 1, flexBasis: 0 }}
                        />
                      );
                    })}
                  </div>
                  {placed.map(({ item, lane }) => {
                    const { left, width } = position(item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelect?.(item.id)}
                        className={`absolute overflow-hidden rounded-md text-left shadow-sm transition-all ${STATUS_BAR[item.status] || 'bg-slate-400'} hover:z-10 hover:ring-2 hover:ring-white/70`}
                        style={{
                          left: `${left}%`,
                          width: `${width}%`,
                          top: lane * LANE_HEIGHT + 3,
                          height: BAR_HEIGHT,
                        }}
                        title={`${item.title} · ${shortDate(item.startDate)} → ${shortDate(item.endDate)} · ${STATUS_LABEL[item.status] || item.status}`}
                      >
                        <span className="flex h-full items-center truncate px-1.5 text-[10px] font-medium text-white">
                          {item.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-dx-muted">
        {(['todo', 'doing', 'done'] as const).map((status) => (
          <span key={status} className="inline-flex items-center gap-1">
            <span className={`inline-block h-2 w-2 rounded-full ${STATUS_BAR[status]}`} />
            {STATUS_LABEL[status]}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm border border-dx-line bg-dx-subtle" /> Cuối tuần
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-teal-100 ring-1 ring-teal-400 dark:bg-teal-900/50" /> Hôm nay
        </span>
        <span>Hàng = người làm · cột = ngày · task chồng nhau xếp thành nhiều làn dọc.</span>
      </div>
    </div>
  );
}
