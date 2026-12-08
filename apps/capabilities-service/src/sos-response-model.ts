// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { apiError } from './errors';
import { suggestAssignments, OPTIMIZATION_LIMITS } from './optimization';
import type { CapabilityRecord, StoredDocument } from './platform';

export const DAMAGE_FIELDS = [
  'casualties', 'deaths', 'injuries', 'missing', 'affected_people', 'evacuated_people',
  'damaged_structures', 'destroyed_structures', 'rescued_people', 'resources_deployed',
] as const;
export const SOS_RESPONSE_CAPABILITIES = ['personnel', 'vehicle', 'medical_supply', 'rescue_equipment', 'shelter', 'communications', 'food_supply'] as const;
const PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
type DamageField = typeof DAMAGE_FIELDS[number];
export type ResourceOption = {
  id: string;
  name: string;
  kind: string;
  district?: string;
  quantity?: number;
  unit?: string;
  version: number;
};
export type ActionDraft = {
  id: string; title: string; description: string; priority: typeof PRIORITIES[number];
  capability: typeof SOS_RESPONSE_CAPABILITIES[number]; resourceId: string | null; ownerRole: string; assigneeId: string | null;
};
export type PlanContent = { title: string; summary: string; tasks: ActionDraft[]; participantIds: string[] };
export type DamageValue = { value: number | null; source?: { id: string; version: number }; correction?: string };
export type Damage = Record<DamageField, DamageValue>;
export type Evidence = { id: string; version: number };

export function isTraining(row: Record<string, unknown>) {
  const metadata = row.metadata as Record<string, unknown> | undefined;
  return row.demo === true || row.training_only === true || row.source === 'dx-lab-demo' || metadata?.training_only === true;
}

export function textField(value: unknown, field: string, max: number, required = true): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if ((required && !clean) || clean.length > max) {
    throw apiError(400, 'invalid_request', field + ' is missing or too long', { field, max });
  }
  return clean;
}

export function planContent(body: Record<string, unknown>, generated = false): PlanContent {
  if (!Array.isArray(body.tasks) || body.tasks.length < 1 || body.tasks.length > 12) {
    throw apiError(400, 'invalid_request', 'a response plan requires 1–12 tasks');
  }
  const participants = generated ? [] : body.participantIds ?? [];
  if (!Array.isArray(participants) || participants.length > 30 || participants.some(id => typeof id !== 'string' || !id || id.length > 250)) {
    throw apiError(400, 'invalid_request', 'select up to 30 participants from the organization directory');
  }
  const tasks = body.tasks.map((raw, index): ActionDraft => {
    const task = raw as Partial<ActionDraft> | null;
    if (!task || !PRIORITIES.includes(task.priority!) || !SOS_RESPONSE_CAPABILITIES.includes(task.capability!)) {
      throw apiError(400, 'invalid_request', 'each task needs a valid priority and resource type', { task: index + 1 });
    }
    return { id: 'action-' + (index + 1), title: textField(task.title, 'task title', 160),
      description: textField(task.description, 'task description', 1000), priority: task.priority!,
      ownerRole: textField(task.ownerRole, 'responsible role', 120, false),
      assigneeId: generated || !task.assigneeId ? null : textField(task.assigneeId, 'task assignee', 250),
      capability: task.capability!, resourceId: generated || !task.resourceId ? null : textField(task.resourceId, 'resource', 180) };
  });
  const participantIds = [...new Set<string>([...participants, ...tasks.flatMap(task => task.assigneeId ?? [])])];
  if (participantIds.length > 30) throw apiError(400, 'invalid_request', 'the plan may include up to 30 selected participants');
  return { title: textField(body.title, 'plan title', 180), summary: textField(body.summary, 'plan summary', 6000),
    tasks, participantIds };
}

export function resourceOptions(rows: StoredDocument<CapabilityRecord>[], training: boolean): ResourceOption[] {
  return rows.flatMap(({ data: { data }, id, version }) => {
    if (isTraining(data) !== training || !['available', 'ready', 'idle', 'standby'].includes(String(data.status)) ||
      (typeof data.available_quantity === 'number' && data.available_quantity < 1) ||
      !SOS_RESPONSE_CAPABILITIES.includes(data.resource_type as typeof SOS_RESPONSE_CAPABILITIES[number])) return [];
    return [{ id, name: String(data.name || data.resource_code || id), kind: String(data.resource_type), version,
      ...(typeof data.available_quantity === 'number' && { quantity: data.available_quantity }),
      ...(typeof data.capacity_unit === 'string' && data.capacity_unit.trim() && { unit: data.capacity_unit.trim().slice(0, 40) }),
      ...(typeof data.district === 'string' && data.district.trim() && { district: data.district.trim() }) }];
  });
}

/** One unit per task until a supervisor dispatches it through the existing approval flow. */
export function allocatePlan(plan: PlanContent, available: ResourceOption[], district?: string): PlanContent {
  const eligible = available.slice(0, OPTIMIZATION_LIMITS.maxResources);
  const result = suggestAssignments({
    resources: eligible.map(row => ({ id: row.id, capacity: 1, skills: [row.kind] })),
    demands: plan.tasks.map(task => ({ id: task.id, priority: PRIORITIES.indexOf(task.priority) + 1, requiredSkills: [task.capability] })),
    // These are ranking costs, not distances or travel-time estimates.
    options: { costMatrix: plan.tasks.map(() => eligible.map(resource =>
      district && resource.district?.toLowerCase() === district.toLowerCase() ? 0 : 1)) },
  });
  const assigned = new Map(result.assignments.map(item => [item.demandId, item.resourceId]));
  return { ...plan, tasks: plan.tasks.map(task => ({ ...task, resourceId: assigned.get(task.id) ?? null })) };
}

export function checkAllocation(tasks: ActionDraft[], available: ResourceOption[]) {
  const resources = new Map(available.map(row => [row.id, row.kind]));
  const assigned = new Set<string>();
  for (const task of tasks) {
    if (!task.resourceId) continue;
    if (resources.get(task.resourceId) !== task.capability || assigned.has(task.resourceId)) {
      throw apiError(409, 'resource_allocation_changed', 'a proposed resource is unavailable, incompatible or assigned twice', { task: task.title });
    }
    assigned.add(task.resourceId);
  }
}

export function reportedDamage(rows: StoredDocument<CapabilityRecord>[]) {
  const confirmed = rows.filter(row => ['published', 'archived'].includes(String(row.data.data.status)));
  const date = (row: StoredDocument<CapabilityRecord>) =>
    Date.parse(String(row.data.data.reporting_period_end || row.data.data.published_at || row.data.updatedAt)) || 0;
  confirmed.sort((a, b) => date(b) - date(a) || b.version - a.version || a.id.localeCompare(b.id));
  const values = Object.fromEntries(DAMAGE_FIELDS.map(key => [key, { value: null }])) as Damage;
  for (const row of confirmed) {
    const source = row.data.data;
    const nested = [source.numbers, source.snapshot, source].filter(item => item && typeof item === 'object') as Record<string, unknown>[];
    for (const key of DAMAGE_FIELDS) {
      if (values[key].source) continue;
      const count = nested.map(item => item[key]).find(value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
      if (typeof count === 'number') values[key] = { value: count, source: { id: row.id, version: row.version } };
    }
  }
  return { values, sourceReports: confirmed.map(({ id, version }) => ({ id, version })) };
}

export function correctedDamage(current: Damage, value: unknown): Damage {
  if (value === undefined) return current;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw apiError(400, 'invalid_request', 'invalid damage corrections');
  const result = { ...current };
  for (const [key, raw] of Object.entries(value)) {
    if (!DAMAGE_FIELDS.includes(key as DamageField) || !raw || typeof raw !== 'object') {
      throw apiError(400, 'invalid_request', 'unknown damage metric');
    }
    const edit = raw as Record<string, unknown>;
    if (edit.value !== null && (typeof edit.value !== 'number' || !Number.isSafeInteger(edit.value) || edit.value < 0)) {
      throw apiError(400, 'invalid_request', 'damage metrics require a nonnegative integer or unknown');
    }
    result[key as DamageField] = { value: edit.value as number | null, source: current[key as DamageField].source,
      correction: textField(edit.reason, 'correction reason', 500) };
  }
  return result;
}

export function inferenceJson(value: string) {
  const clean = value.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i, '').trim();
  const fenced = clean.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const parsed: unknown = JSON.parse(fenced?.[1] ?? clean);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid JSON object');
  return parsed as Record<string, unknown>;
}
