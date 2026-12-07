// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

import { apiError } from '../errors';

export interface DssRow {
  id: string;
  title: string;
  assignee: string;
  priority: string;
  category: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  handlingNote: string;
  requiredSkills?: string[];
  currentLagHours: number;
  slaBreached: boolean;
  createdMs: number;
}

export function dssRange(query: Record<string, unknown>) {
  const period = query.period;
  if (period !== undefined && (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))) {
    throw apiError(400, 'invalid_request', 'period must be a calendar month (YYYY-MM)');
  }
  const days = query.days !== undefined ? Math.max(0, Math.min(3650, Number(query.days) || 0)) : 30;
  const slaHours = query.slaHours !== undefined ? Math.max(1, Math.min(720, Number(query.slaHours) || 48)) : 48;
  return { period, days, slaHours };
}

interface DssSignals {
  trustScorePct: number | null;
  pendingApprovals: number;
  runningProcesses: number;
}

export type DssHandlingSuggestion = {
  action: 'escalate' | 'assign' | 'review' | 'monitor';
  riskPct: number | null;
  sampleSize: number;
  basis: 'category' | 'source' | null;
};

function handlingSuggestions(rows: DssRow[], history: DssRow[], slaHours: number) {
  // Among completed cases still open at the current age, count how many later crossed the SLA.
  const durations: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (const row of history) {
    if (!row.closedAt) continue;
    const hours = (Date.parse(row.closedAt) - row.createdMs) / 3_600_000;
    if (!Number.isFinite(hours) || hours < 0) continue;
    durations.push(hours);
    const sameCategory = byCategory.get(row.category) ?? [];
    sameCategory.push(hours);
    byCategory.set(row.category, sameCategory);
  }

  const sortHours = (a: number, b: number) => a - b;
  durations.sort(sortHours);
  for (const hours of byCategory.values()) hours.sort(sortHours);
  const countFrom = (hours: number[], age: number, strict = false) => {
    let start = 0;
    let end = hours.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (hours[mid] < age || (strict && hours[mid] === age)) start = mid + 1;
      else end = mid;
    }
    return hours.length - start;
  };
  const result = new Map<string, DssHandlingSuggestion>();
  for (const row of rows) {
    const age = row.currentLagHours;
    const unassigned = !row.assignee.trim() || row.assignee === 'Chưa phân công';
    if (row.slaBreached) {
      result.set(row.id, { action: 'escalate', riskPct: null, sampleSize: 0, basis: null });
      continue;
    }
    const peers = byCategory.get(row.category) ?? [];
    const peerCount = Number.isFinite(age) ? countFrom(peers, age) : 0;
    const similar = peerCount >= 5;
    const sampleSize = similar ? peerCount : Number.isFinite(age) ? countFrom(durations, age) : 0;
    const late = Math.min(sampleSize, countFrom(similar ? peers : durations, slaHours, true));
    const riskPct = sampleSize >= 5 ? Math.round(100 * (1 + late) / (2 + sampleSize)) : null;
    result.set(row.id, {
      action: unassigned ? 'assign' : ((riskPct ?? 0) >= 60 || age >= 0.8 * slaHours) ? 'review' : 'monitor',
      riskPct,
      sampleSize,
      basis: riskPct === null ? null : similar ? 'category' : 'source',
    });
  }
  return result;
}

export function summarizeDss(
  allNormalized: DssRow[],
  query: Record<string, unknown>,
  { period, days, slaHours }: ReturnType<typeof dssRange>,
  nowMs: number,
  { trustScorePct, pendingApprovals, runningProcesses }: DssSignals,
) {
  const filterStatus = typeof query.status === 'string' && query.status.trim() ? query.status.trim() : undefined;
  const filterPriority = typeof query.priority === 'string' && query.priority.trim() ? query.priority.trim() : undefined;
  const filterAssignee = typeof query.assignee === 'string' && query.assignee.trim() ? query.assignee.trim() : undefined;
  const cutoffMs = days > 0 ? nowMs - days * 86_400_000 : 0;
  const dateFiltered = allNormalized.filter((row) => period ? row.createdAt.slice(0, 7) === period && Number.isFinite(row.createdMs) : !cutoffMs || row.createdMs >= cutoffMs);
  const assignees = [...new Set(dateFiltered.map((r) => r.assignee))].sort();
  const priorities = [...new Set(dateFiltered.map((r) => r.priority))].sort();
  const categories = [...new Set(dateFiltered.map((r) => r.category))].sort();
  const statuses = [...new Set(dateFiltered.map((r) => r.status))].sort();

  const rows = dateFiltered
    .filter((r) => (!filterStatus || r.status === filterStatus))
    .filter((r) => (!filterPriority || r.priority === filterPriority))
    .filter((r) => (!filterAssignee || r.assignee === filterAssignee))
    .filter((r) => {
      const dim = query.crossDim;
      if (!dim) return true;
      if (dim === 'date') return r.createdAt.slice(0, 10) === query.crossValue;
      return (dim === 'category' || dim === 'priority' || dim === 'assignee') && r[dim] === query.crossValue;
    })
    .filter((r) => !query.category || r.category === query.category)
    .filter((r) => !query.date || r.createdAt.slice(0, 10) === query.date)
    .filter((r) => String(query.onlyOverdue) !== 'true' || r.slaBreached);

  const completedRows = rows.filter((r) => r.status === 'done');
  const openRows = rows.filter((r) => r.status !== 'done');
  const overdueRows = openRows.filter((r) => r.slaBreached);
  const evidence = allNormalized.filter(row => row.status === 'done' && row.closedAt &&
    Date.parse(row.closedAt) <= nowMs && (!period || row.closedAt.slice(0, 7) <= period));
  const suggestions = handlingSuggestions(openRows, evidence, slaHours);
  const measured = completedRows.filter(r => Number.isFinite(r.currentLagHours));
  const slaMetCompleted = measured.filter((r) => r.currentLagHours <= slaHours).length;

  const avgCycleHours = measured.length > 0
    ? Math.round((measured.reduce((acc, r) => acc + r.currentLagHours, 0) / measured.length) * 10) / 10
    : null;
  const measuredOpen = openRows.filter(r => Number.isFinite(r.currentLagHours));
  const avgOpenLagHours = measuredOpen.length > 0
    ? Math.round((measuredOpen.reduce((acc, r) => acc + r.currentLagHours, 0) / measuredOpen.length) * 10) / 10
    : null;

  const dayMap = new Map<string, { date: string; total: number; open: number; closed: number }>();
  function day(date: string) {
    const point = dayMap.get(date) ?? { date, total: 0, open: 0, closed: 0 };
    dayMap.set(date, point);
    return point;
  }
  for (const row of rows) {
    if (Number.isFinite(row.createdMs)) {
      const received = day(row.createdAt.slice(0, 10));
      received.total++;
      if (row.status !== 'done') received.open++;
    }
    if (row.closedAt && (!period || row.closedAt.startsWith(period))) day(row.closedAt.slice(0, 10)).closed++;
  }
  const timeSeries = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const arrivals = timeSeries.filter(point => point.total > 0);
  const half = Math.floor(arrivals.length / 2);
  const previous = arrivals.slice(0, half).reduce((sum, point) => sum + point.total, 0);
  const recent = half ? arrivals.slice(-half).reduce((sum, point) => sum + point.total, 0) : 0;
  const trendDeltaPct = previous ? Math.round((recent - previous) * 100 / previous) : null;
  const nextPeriodForecast = trendDeltaPct === null ? null : Math.max(0, Math.round(rows.length * (1 + trendDeltaPct / 100)));

  const groupCount = (list: string[]) => {
    const map = new Map<string, number>();
    for (const item of list) map.set(item, (map.get(item) || 0) + 1);
    return [...map.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  };

  const workloadMap = new Map<string, { label: string; openCount: number; totalCount: number; overdueCount: number }>();
  for (const r of rows) {
    const cur = workloadMap.get(r.assignee) || { label: r.assignee, openCount: 0, totalCount: 0, overdueCount: 0 };
    cur.totalCount += 1;
    if (r.status !== 'done') cur.openCount += 1;
    if (r.slaBreached) cur.overdueCount += 1;
    workloadMap.set(r.assignee, cur);
  }
  const workloadByAssignee = [...workloadMap.values()].sort((a, b) => b.openCount - a.openCount || b.totalCount - a.totalCount);

  return {
    lagging: {
      totalReceived: rows.length,
      completedCount: completedRows.length,
      completionRatePct: rows.length > 0 ? Math.round((completedRows.length / rows.length) * 100) : null,
      avgCycleHours,
      slaMetPct: measured.length > 0 ? Math.round((slaMetCompleted / measured.length) * 100) : null,
      trustScorePct,
    },
    leading: {
      backlogCount: openRows.length,
      backlogRatePct: rows.length > 0 ? Math.round((openRows.length / rows.length) * 100) : null,
      overdueCount: overdueRows.length,
      pendingApprovals,
      runningProcesses,
      avgOpenLagHours,
    },
    maturity: {
      level: 3,
      nextPeriodForecast,
      trendDeltaPct,
    },
    timeSeries,
    byPriority: groupCount(rows.map((r) => r.priority)),
    byCategory: groupCount(rows.map((r) => r.category)),
    workloadByAssignee,
    facets: { assignees, priorities, categories, statuses },
    suggestions: Object.fromEntries(suggestions),
    items: rows
      .sort((a, b) => Number(b.slaBreached) - Number(a.slaBreached) || b.currentLagHours - a.currentLagHours)
      .map(({ createdMs: _ignored, ...rest }) => rest),
  };
}
