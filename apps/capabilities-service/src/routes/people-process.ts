// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * P-layer business modules: people/KPIs/timesheets (#36), forms and process
 * definitions (#37), projects/portfolio with HITL stage gates (#38).
 */
import { createHash } from "node:crypto";
import { Express } from "express";
import type { SynapseOneClient } from "@synapseone/sdk";
import { SynapseOneError } from "@synapseone/sdk";
import { CallerPrincipal, hasWriteScope, isAdmin, isTenantAdmin } from "../auth";
import { decideApproval } from "./approvals";
import { ServiceConfig } from "../config";
import { apiError } from "../errors";
import { validateObjectSchema, validateFormValues } from "../form-schema";
import { withDatasetRecordWrite } from "../dataset-contracts";
import { handler } from "../http";
import { parsePagination } from "../pagination";
import {
  COLLECTIONS,
  CapabilityRecord,
  DatasetRecord,
  QueryOptions,
  StoredDocument,
  correlationIdOf,
  getDocumentOrNull,
  isConflict,
  queryDocuments,
  recordAudit,
} from "../platform";
import {
  accessibleDataset, authenticatedReadContext, canReadCapabilityRecord, expectedVersion,
  readContext, requireVersionMatch, setVersionHeaders, writeContext,
} from "./shared";
import { readTaskSourceField, type TaskSourceMapping } from "../task-source";
import { recordLineageEdge } from "./data-insights";
import { workspaceAccess } from "../workspace-access";
import { workspaceTenant, type WorkspaceMemberRecord } from "../workspace-plugins";
import {
  createScoped,
  dateValue,
  getScoped,
  listScoped,
  newId,
  nowIso,
  objectValue,
  optionalString,
  requiredString,
  stringArray,
  updateScoped,
  type ScopedRecord,
} from "./module-helpers";

interface PersonRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  subject: string;
  name: string;
  email?: string;
  orgUnitId?: string;
  manager?: string;
  title?: string;
  active?: boolean;
  status?: string;
}
interface KpiRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  owner: string;
  period: string;
  start: number;
  target: number;
  unit?: string;
}
interface KpiCheckinRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  kpiId: string;
  value: number;
  note?: string;
  at: string;
}
interface TimesheetRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  personId: string;
  period: string;
  entries: Array<{
    projectId?: string;
    date: string;
    hours: number;
    note?: string;
  }>;
  status: "draft" | "submitted" | "approved" | "rejected";
  approvalId?: string;
  submittedAt?: string;
  decidedAt?: string;
  decidedBy?: string;
  note?: string;
}
interface FormRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  description?: string;
  version: number;
  schema: Record<string, any>;
  published: boolean;
  targetDatasetId?: string;
  requireApproval?: boolean;
  approverRoles?: string[];
  processId?: string;
  public?: boolean;
  pokaYoke?: Record<string, "vn_phone" | "email" | "non_empty" | "positive_number">;
  versions: Array<{
    version: number;
    schema: Record<string, any>;
    changelog?: string;
    at: string;
    by: string;
  }>;
}
interface ProcessRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  version: number;
  published: boolean;
  nodes: any[];
  connections: Record<string, any>;
  slaMinutes?: number;
  versions: Array<{
    version: number;
    nodes: any[];
    connections: Record<string, any>;
    at: string;
  }>;
}
interface ProcessInstanceRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  processId: string;
  processVersion: number;
  definition?: Pick<ProcessRecord, "nodes" | "connections">;
  status: "running" | "completed" | "cancelled";
  currentNode: string;
  history: Array<{ node: string; at: string; by?: string; action?: string }>;
  input: Record<string, any>;
  assignee?: string;
}
interface ProjectRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  program?: string;
  startDate: string;
  endDate: string;
  budget?: number;
  status?: "active" | "completed" | "archived";
  archivedAt?: string;
  stage: number;
  gates: Array<{
    id: string;
    name: string;
    order: number;
    approverRoles: string[];
    status: "pending" | "submitted" | "approved" | "rejected";
    approvalId?: string;
  }>;
}
interface IntakeDecision {
  kind: "llm-intake";
  intentId: string;
  priority: number;
  quote?: string;
}
interface AssignmentDecision {
  kind: "grasp-assignment";
  planId: string;
  expectedVersion: number;
  assignee: string;
}
interface TaskHistoryEntry {
  at: string;
  by: string;
  action: "create" | "status" | "assignee" | "update";
  from?: string;
  to?: string;
  note?: string;
  decision?: AssignmentDecision;
}
interface ProjectTaskRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  projectId: string;
  title: string;
  assignee?: string;
  priority?: number | string;
  requiredSkills?: string[];
  intake?: IntakeDecision & { fingerprint: string };
  incidentId?: string;
  source?: { app: string; datasetId: string; recordId: string };
  assetId?: string;
  assetName?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  startDate?: string;
  endDate?: string;
  estimateHours?: number;
  status: "todo" | "doing" | "done";
  history?: TaskHistoryEntry[];
}
interface DependencyRecord {
  id: string;
  tenant: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  projectId: string;
  from: string;
  to: string;
}
interface ApprovalLike {
  id: string;
  tenant: string;
  title: string;
  module: string;
  action: string;
  entityType?: string;
  entityId?: string;
  requester: string;
  approverRoles: string[];
  requiredApprovals: number;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decisions: Array<{
    actor: string;
    decision: "approve" | "reject";
    note?: string;
    at: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

type TaskSourceFields = Pick<ProjectTaskRecord, "source" | "incidentId" | "assetId" | "assetName" | "location" | "latitude" | "longitude">;

async function linkedTaskContext({
  caller, client, principal,
}: Awaited<ReturnType<typeof writeContext>>, value: unknown): Promise<TaskSourceFields | undefined> {
  if (value === null || value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw apiError(400, "invalid_request", "source must be an object with app and recordId");
  }
  const { app, recordId } = value as Record<string, unknown>;
  if (typeof app !== "string" || !/^[a-z0-9][a-z0-9-]{1,47}$/.test(app) ||
      typeof recordId !== "string" || !recordId.trim() || recordId.length > 128) {
    throw apiError(400, "invalid_request", "source must identify an application and record");
  }
  // Custom registry links belong to the organization project workspace. Built-in
  // products retain their separate membership and incident link contracts.
  if (principal.workspaceApp || ["dx", "city", "sos"].includes(app)) {
    throw apiError(404, "record_not_found", "task source not found");
  }
  const tenant = principal.org || principal.tenantKey;
  const workspace = await getDocumentOrNull<{ tenant: string; taskSource?: TaskSourceMapping }>(
    client, COLLECTIONS.workspaceApps, `ws-app:${tenant}:${app}`,
  );
  if (workspace?.data.tenant !== tenant || !workspace.data.taskSource) {
    throw apiError(404, "record_not_found", "task source not found");
  }
  const { datasetId, fields } = workspace.data.taskSource;
  const { data: dataset } = await accessibleDataset(client, datasetId, caller, "records");
  if (dataset.tenant !== tenant || /^(city|sos)-/.test(datasetId)) {
    throw apiError(404, "record_not_found", "task source not found");
  }
  const rows = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
    where: { datasetId, id: recordId },
    limit: 2,
  });
  const row = rows.items.find(({ data }) => data.datasetId === datasetId && data.id === recordId && !data.deletedAt)?.data;
  if (!row || !canReadCapabilityRecord(dataset, caller, row)) {
    throw apiError(404, "record_not_found", "task source not found");
  }
  const source = { app, datasetId, recordId };
  // Organization tasks may have a wider audience than their source dataset.
  // Keep private source contents in the dataset, behind its own read guard.
  if (!dataset.public || dataset.status !== "published" || row.published === false) return { source };
  const field = (key: keyof typeof fields) => readTaskSourceField(row.data, fields[key]);
  const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) || undefined : undefined;
  return {
    source,
    assetId: text(field("assetId"), 128),
    assetName: text(field("assetName"), 200),
    location: text(field("location"), 500),
    latitude: finiteCoordinate(field("latitude"), -90, 90),
    longitude: finiteCoordinate(field("longitude"), -180, 180),
  };
}

async function incidentTaskContext(
  client: SynapseOneClient,
  incidentId: string | undefined,
  config: ServiceConfig,
  principal: CallerPrincipal,
): Promise<TaskSourceFields | undefined> {
  if (!incidentId) return undefined;
  const app = principal.workspaceApp ?? (principal.tenantKey.endsWith(":common:sos") ? "sos" : "city");
  const datasetId = config.incidentTaskDatasets?.[app] ?? `${app}-incidents`;
  const dataset = await getDocumentOrNull<{ tenant?: string }>(
    client,
    COLLECTIONS.datasets,
    datasetId,
  );
  const baseTenant =
    principal.org || principal.sourceTenantKey || principal.tenantKey.split(":")[0];
  if (!dataset || (dataset.data.tenant && dataset.data.tenant !== baseTenant) ||
      (/^(city|sos)-/.test(datasetId) && !datasetId.startsWith(app + "-"))) {
    throw apiError(404, "record_not_found", "incident not found");
  }
  const result = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
    where: { datasetId, id: incidentId },
    limit: 2,
  });
  const incident = result.items.find(({ data }) => data.datasetId === datasetId && data.id === incidentId && !data.deletedAt)?.data;
  if (!incident) throw apiError(404, "record_not_found", "incident not found");
  const data = incident.data || {};
  const location = data.location && typeof data.location === "object"
    ? data.location as Record<string, unknown>
    : undefined;
  const address = String(location?.address || data.address || location?.description || "").trim();
  const coordinates = location?.coordinates && typeof location.coordinates === "object"
    ? location.coordinates as Record<string, unknown>
    : undefined;
  const geometry = location?.geometry && typeof location.geometry === "object"
    ? location.geometry as Record<string, unknown>
    : undefined;
  const point = Array.isArray(geometry?.coordinates) ? geometry.coordinates : [];
  return {
    incidentId,
    assetId: optionalString(data.asset_id, "asset_id", 128),
    assetName: optionalString(data.asset_name, "asset_name", 200),
    location: address || undefined,
    latitude: finiteCoordinate(coordinates?.latitude ?? data.latitude ?? point[1], -90, 90),
    longitude: finiteCoordinate(coordinates?.longitude ?? data.longitude ?? point[0], -180, 180),
  };
}

const ASSIGNABLE_ROLES = new Set(["operator", "technician"]);

function normalized(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function finiteCoordinate(value: unknown, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return undefined;
  return number;
}

function estimateHoursValue(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1000) {
    throw apiError(400, "invalid_request", "estimateHours must be a finite number between 0 and 1000");
  }
  return number;
}

async function cityUserRows(client: SynapseOneClient, liveOnly = false): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  for (let offset = 0; offset < 5000; offset += 500) {
    const page = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
      where: { datasetId: "city-users" },
      limit: 500,
      offset,
    });
    rows.push(...page.items.flatMap(({ data }) => liveOnly && data.deletedAt ? [] : [data.data ?? {}]));
    if (page.items.length < 500 || offset + 500 >= page.total) break;
  }
  return rows;
}

function assigneeAliases(row: Record<string, unknown>): string[] {
  return [row.username, row.email, row.id, row.full_name, row.name, row.subject]
    .map(normalized)
    .filter(Boolean);
}

function isAssignableRoleValue(value: unknown): boolean {
  return ASSIGNABLE_ROLES.has(normalized(value));
}

/**
 * Task assignees must resolve to an active operator/technician in the caller's
 * product directory. Legacy values already stored on a task remain readable and
 * can be cleared, but new assignments cannot bypass the directory.
 */
async function assertAssignable(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  assignee: string | undefined,
  mode: "standard" | "decision" = "standard",
): Promise<void> {
  const raw = normalized(assignee);
  if (!raw) return;
  if (mode === "decision") {
    const directory = await decisionTaskDirectory(client, principal);
    if (directory.some((person) => person.id === assignee)) return;
    throw apiError(400, "invalid_request", "the assignee is not eligible in this task workspace");
  }
  const city = await cityUserRows(client);
  const cityMatch = city.find((row) => {
    if (!assigneeAliases(row).includes(raw)) return false;
    if (!isAssignableRoleValue(row.role || row.workspaceRole || row.title)) return false;
    return normalized(row.status || "active") === "active";
  });
  if (cityMatch) return;
  const people = await collectAllScoped<PersonRecord>(
    client,
    COLLECTIONS.people,
    principal,
  );
  const personMatch = people.find((person) => {
    const aliases = [person.subject, person.email, person.name, person.id].map(normalized);
    return aliases.includes(raw) && isAssignableRoleValue(person.title);
  });
  if (personMatch) return;
  throw apiError(
    400,
    "invalid_request",
    `assignee "${assignee}" is not an active operator or technician`,
  );
}

interface TaskDecisionResource {
  id: string;
  name: string;
  aliases: string[];
}

async function listDecisionDocuments<T extends { tenant: string }>(
  client: SynapseOneClient,
  collection: string,
  tenant: string,
  where?: QueryOptions["where"],
): Promise<Array<StoredDocument<T>>> {
  const items: Array<StoredDocument<T>> = [];
  let offset = 0;
  for (;;) {
    const page = await queryDocuments<T>(client, collection, {
      where: where ? { and: [{ tenant }, where] } : { tenant },
      orderBy: { field: "id", direction: "asc" },
      limit: 500,
      offset,
    });
    items.push(...page.items.filter((item) => item.data.tenant === tenant));
    offset += page.items.length;
    if (page.items.length === 0 || offset >= page.total) return items;
  }
}

async function decisionTaskDirectory(
  client: SynapseOneClient,
  principal: CallerPrincipal,
): Promise<TaskDecisionResource[]> {
  const people = (await listDecisionDocuments<PersonRecord>(client, COLLECTIONS.people, principal.tenantKey))
    .map(({ data }) => data);
  const isActivePerson = (person: PersonRecord) => person.active !== false && (!person.status || normalized(person.status) === "active");
  const peopleByAlias = new Map<string, PersonRecord>();
  for (const person of people) {
    for (const alias of [person.subject, person.email, person.id].map(normalized).filter(Boolean)) {
      if (!peopleByAlias.has(alias)) peopleByAlias.set(alias, person);
    }
  }

  const app = principal.workspaceApp;
  const resources = new Map<string, TaskDecisionResource>();
  function add(id: string, name: string, aliases: string[]) {
    if (!id || id.length > 128 || resources.has(normalized(id))) return;
    resources.set(normalized(id), { id, name, aliases: [...new Set([normalized(id), ...aliases].filter(Boolean))] });
  }

  if (!app) {
    for (const person of people.filter((item) => isActivePerson(item) && isAssignableRoleValue(item.title))) {
      add((person.subject || person.email || person.id).trim(), person.name, [person.email, person.name, person.id].map(normalized));
    }
  } else {
    const sourceTenant = principal.sourceTenantKey || workspaceTenant(principal);
    const memberships = await listDecisionDocuments<WorkspaceMemberRecord>(client, COLLECTIONS.workspaceMembers, sourceTenant);
    // City profiles may enrich a verified City grant. The dataset never grants
    // access to an identity from a different organization or workspace app.
    const cityDataset = app === "city"
      ? await getDocumentOrNull<DatasetRecord>(client, COLLECTIONS.datasets, "city-users")
      : null;
    const cityProfiles = cityDataset?.data.tenant === sourceTenant && cityDataset.data.status !== "revoked"
      ? await cityUserRows(client, true)
      : [];
    const profilesByAlias = new Map<string, Record<string, unknown>>();
    for (const profile of cityProfiles) {
      for (const alias of [profile.subject, profile.username, profile.email, profile.id].map(normalized).filter(Boolean)) {
        if (!profilesByAlias.has(alias)) profilesByAlias.set(alias, profile);
      }
    }
    for (const { data: member } of memberships) {
      const roles = member.productRoles?.[app];
      if (typeof member.subject !== "string" || !Array.isArray(roles) ||
          !roles.some((role) => isAssignableRoleValue(role) || (app === "sos" && normalized(role) === "responder"))) continue;
      const id = member.subject.trim();
      const person = peopleByAlias.get(normalized(id));
      if (person && !isActivePerson(person)) continue;
      const cityProfile = profilesByAlias.get(normalized(id)) || profilesByAlias.get(normalized(person?.email));
      if (cityProfile && normalized(cityProfile.status || "active") !== "active") continue;
      const name = person?.name || String(cityProfile?.full_name || cityProfile?.name || id);
      add(id, name, [person?.email, person?.name, person?.id, ...assigneeAliases(cityProfile || {})].map(normalized));
    }
  }

  return [...resources.values()].sort((left, right) => left.name.localeCompare(right.name, "vi") || left.id.localeCompare(right.id));
}

function decisionTaskPriority(value: ProjectTaskRecord["priority"]): number | undefined {
  const priority = normalized(value);
  if (/^[1-5]$/.test(priority)) return Number(priority);
  switch (priority) {
    case "critical":
    case "urgent": return 5;
    case "high": return 4;
    case "medium":
    case "normal": return 3;
    case "low": return 2;
    case "minor": return 1;
    default: return undefined;
  }
}

function decisionTaskSkills(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const skills = [...new Set(value.flatMap((item: unknown) => {
    if (typeof item !== "string") return [];
    const skill = item.trim();
    return skill && skill.length <= 64 ? [skill] : [];
  }))].slice(0, 32);
  return skills.length ? skills : undefined;
}

function isDecisionProjectOpen(project: ProjectRecord): boolean {
  return !project.archivedAt && (project.status === undefined || project.status === "active");
}

function decisionRequestBody(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((field) => !allowed.includes(field))) {
    throw apiError(400, "invalid_request", "unsupported fields in task decision request");
  }
  return value as Record<string, unknown>;
}

function decisionUuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw apiError(400, "invalid_request", `decision.${field} must be a UUID`);
  }
  return value.toLowerCase();
}

function intakeDecision(body: Record<string, unknown>): IntakeDecision {
  decisionRequestBody(body, ["title", "decision"]);
  const decision = decisionRequestBody(body.decision, ["kind", "intentId", "priority", "quote"]);
  const { priority } = decision;
  if (decision.kind !== "llm-intake" || typeof priority !== "number" ||
      !Number.isInteger(priority) || priority < 1 || priority > 5) {
    throw apiError(400, "invalid_request", "intake decision requires kind llm-intake and priority 1–5");
  }
  if (decision.quote !== undefined && typeof decision.quote !== "string") {
    throw apiError(400, "invalid_request", "decision.quote must be text");
  }
  const quote = optionalString(decision.quote, "decision.quote", 600);
  return { kind: "llm-intake", intentId: decisionUuid(decision.intentId, "intentId"), priority, ...(quote ? { quote } : {}) };
}

function decisionHash(...parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

async function collectAllScoped<T extends Record<string, any>>(
  client: SynapseOneClient,
  collection: string,
  principal: CallerPrincipal,
  where: Record<string, unknown> = {},
): Promise<Array<T & ScopedRecord>> {
  const items: Array<T & ScopedRecord> = [];
  let total = 0;
  do {
    const page = await listScoped<T>(client, collection, principal, {
      where,
      limit: 1000,
      offset: items.length,
    });
    total = page.total;
    items.push(...page.items);
    if (!page.items.length) break;
  } while (items.length < total);
  return items;
}

async function collectScopedTasks(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  where: Record<string, unknown> = {},
): Promise<{ items: Array<ProjectTaskRecord & ScopedRecord>; total: number }> {
  const items = await collectAllScoped<ProjectTaskRecord>(
    client,
    COLLECTIONS.projectTasks,
    principal,
    where,
  );
  return { items, total: items.length };
}

/**
 * Canonical set of aliases for active, assignable operators. Seed data and the
 * operator suggester use the same directory contract as task writes, so demo
 * records never point at fabricated usernames.
 */
async function assignableAliasSet(
  client: SynapseOneClient,
  principal: CallerPrincipal,
): Promise<Set<string>> {
  const aliases = new Set<string>();
  try {
    for (const row of await cityUserRows(client)) {
      if (!isAssignableRoleValue(row.role || row.workspaceRole || row.title)) continue;
      if (normalized(row.status || "active") !== "active") continue;
      for (const alias of assigneeAliases(row)) aliases.add(alias);
    }
  } catch {
    /* City directory is optional for non-city tenants. */
  }
  try {
    const people = await collectAllScoped<PersonRecord>(client, COLLECTIONS.people, principal);
    for (const person of people) {
      if (!isAssignableRoleValue(person.title)) continue;
      for (const alias of [person.subject, person.email, person.name, person.id]) {
        if (normalized(alias)) aliases.add(normalized(alias));
      }
    }
  } catch {
    /* People directory is optional for tenants that only use City users. */
  }
  return aliases;
}

function validatePeriod(period: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
    throw apiError(400, "invalid_request", "period must be YYYY-MM");
  return period;
}

function hasCycle(
  tasks: string[],
  dependencies: Array<{ from: string; to: string }>,
): boolean {
  const graph = new Map<string, string[]>();
  for (const id of tasks) graph.set(id, []);
  for (const dep of dependencies) graph.get(dep.from)?.push(dep.to);
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (node: string): boolean => {
    if (visiting.has(node)) return true;
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const next of graph.get(node) || []) if (visit(next)) return true;
    visiting.delete(node);
    visited.add(node);
    return false;
  };
  return tasks.some((id) => visit(id));
}

export function registerPeopleProcessRoutes(
  app: Express,
  config: ServiceConfig,
): void {
  // ================= People / KPIs / timesheets =================
  app.post(
    "/v1/capabilities/people",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const person = (await createScoped(
        client,
        COLLECTIONS.people,
        principal,
        {
          subject: requiredString(b.subject, "subject", 1, 128),
          name: requiredString(b.name, "name", 1, 200),
          email: optionalString(b.email, "email", 320),
          orgUnitId: optionalString(b.orgUnitId, "orgUnitId", 128),
          manager: optionalString(b.manager, "manager", 128),
          title: optionalString(b.title, "title", 160),
        } as any,
      )) as unknown as PersonRecord;
      res.status(201).json({ person });
    }),
  );

  app.get(
    "/v1/capabilities/people",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { items } = await listScoped<PersonRecord>(
        client,
        COLLECTIONS.people,
        principal,
        { limit: 1000 },
      );
      if (isTenantAdmin(principal)) {
        res.json({ items, total: items.length });
        return;
      }
      // App managers/admins coordinate the whole team: they see the full
      // directory even without Tier-1 organization administration. Other
      // members only see their own entry and people they manage.
      try {
        const grants = await workspaceAccess(client, workspaceTenant(principal), principal);
        const elevated = [...(grants.city || []), ...(grants.sos || [])].some((role) =>
          ["admin", "manager", "operator"].includes(role),
        );
        if (elevated) {
          res.json({ items, total: items.length });
          return;
        }
      } catch {
        /* fall through to the scoped view */
      }
      const visible = items.filter(
        (person) =>
          person.subject === principal.subject ||
          person.manager === principal.subject,
      );
      res.json({ items: visible, total: visible.length });
    }),
  );

  app.post(
    "/v1/capabilities/org-units",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const unit = await createScoped(client, COLLECTIONS.orgUnits, principal, {
        name: requiredString(b.name, "name", 1, 160),
        parentId: optionalString(b.parentId, "parentId", 128),
        manager: optionalString(b.manager, "manager", 128),
      } as any);
      res.status(201).json({ orgUnit: unit });
    }),
  );

  app.get(
    "/v1/capabilities/org-units",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { items } = await listScoped(
        client,
        COLLECTIONS.orgUnits,
        principal,
        { limit: 500 },
      );
      res.json({ items, total: items.length });
    }),
  );

  app.post(
    "/v1/capabilities/kpis",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const start = Number(b.start ?? 0);
      const target = Number(b.target);
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(target) ||
        target === start
      ) {
        throw apiError(
          400,
          "invalid_request",
          "start and target must be finite numbers and differ",
        );
      }
      const kpi = (await createScoped(client, COLLECTIONS.kpis, principal, {
        name: requiredString(b.name, "name", 1, 200),
        owner: optionalString(b.owner, "owner", 128) || principal.subject,
        period: requiredString(b.period, "period", 1, 32),
        start,
        target,
        unit: optionalString(b.unit, "unit", 32),
      } as any)) as unknown as KpiRecord;
      res.status(201).json({ kpi });
    }),
  );

  app.get(
    "/v1/capabilities/kpis",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { items } = await listScoped<KpiRecord>(
        client,
        COLLECTIONS.kpis,
        principal,
        { limit: 500 },
      );
      const checkins = await queryDocuments<KpiCheckinRecord>(
        client,
        COLLECTIONS.kpiCheckins,
        { where: { tenant: principal.tenantKey }, limit: 5000 },
      );
      const withProgress = items.map((kpi) => {
        const latest = checkins.items
          .map((item) => item.data)
          .filter((c) => c.kpiId === kpi.id)
          .sort((a, b) => b.at.localeCompare(a.at))[0];
        const progress = latest
          ? Math.max(
              0,
              Math.min(
                2,
                (latest.value - kpi.start) / (kpi.target - kpi.start),
              ),
            )
          : 0;
        return {
          ...kpi,
          latestValue: latest?.value ?? null,
          progress: Number(progress.toFixed(4)),
          checkedInAt: latest?.at ?? null,
        };
      });
      res.json({ items: withProgress, total: withProgress.length });
    }),
  );

  app.post(
    "/v1/capabilities/kpis/:id/checkins",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: kpi } = await getScoped<KpiRecord>(
        client,
        COLLECTIONS.kpis,
        String(req.params.id),
        principal,
        "kpi_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const value = Number(b.value);
      if (!Number.isFinite(value))
        throw apiError(400, "invalid_request", "value must be a finite number");
      const checkin = (await createScoped(
        client,
        COLLECTIONS.kpiCheckins,
        principal,
        {
          kpiId: kpi.id,
          value,
          note: optionalString(b.note, "note", 2000),
          at: dateValue(b.at, "at") || nowIso(),
        } as any,
      )) as unknown as KpiCheckinRecord;
      const progress = Math.max(
        0,
        Math.min(2, (value - kpi.start) / (kpi.target - kpi.start)),
      );
      res.status(201).json({ checkin, progress: Number(progress.toFixed(4)) });
    }),
  );

  app.post(
    "/v1/capabilities/timesheets",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const personId = requiredString(b.personId, "personId", 1, 128);
      const { record: person } = await getScoped<PersonRecord>(
        client,
        COLLECTIONS.people,
        personId,
        principal,
        "person_not_found",
      );
      if (
        !isTenantAdmin(principal) &&
        person.subject !== principal.subject &&
        person.manager !== principal.subject
      ) {
        throw apiError(
          403,
          "forbidden",
          "only the person or their manager may submit a timesheet",
        );
      }
      const period = validatePeriod(requiredString(b.period, "period", 7, 7));
      const existing = await queryDocuments<TimesheetRecord>(
        client,
        COLLECTIONS.timesheets,
        {
          where: { tenant: principal.tenantKey, personId, period },
          limit: 10,
        },
      );
      if (existing.items.some((item) => item.data.status === "approved")) {
        throw apiError(
          409,
          "period_locked",
          "this period is already approved and locked",
        );
      }
      if (existing.items.some((item) => item.data.status === "submitted")) {
        throw apiError(
          409,
          "timesheet_pending",
          "a timesheet for this period is already awaiting approval",
        );
      }
      const entries = Array.isArray(b.entries)
        ? b.entries.slice(0, 200).map((entry: any) => {
            const date = dateValue(entry?.date, "entry.date");
            const hours = Number(entry?.hours);
            if (!date || !Number.isFinite(hours) || hours <= 0 || hours > 24)
              throw apiError(
                400,
                "invalid_request",
                "each entry needs a valid date and 0<hours≤24",
              );
            return {
              date,
              hours,
              ...(entry.projectId
                ? { projectId: String(entry.projectId) }
                : {}),
              ...(entry.note ? { note: String(entry.note).slice(0, 500) } : {}),
            };
          })
        : [];
      if (!entries.length)
        throw apiError(400, "invalid_request", "entries[] is required");
      const timesheet = (await createScoped(
        client,
        COLLECTIONS.timesheets,
        principal,
        {
          personId,
          period,
          entries,
          status: "draft",
        } as any,
      )) as unknown as TimesheetRecord;
      res.status(201).json({ timesheet });
    }),
  );

  app.post(
    "/v1/capabilities/timesheets/:id/submit",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record, version } = await getScoped<TimesheetRecord>(
        client,
        COLLECTIONS.timesheets,
        String(req.params.id),
        principal,
        "timesheet_not_found",
      );
      if (record.status !== "draft" && record.status !== "rejected")
        throw apiError(
          409,
          "invalid_transition",
          "only draft or rejected timesheets can be submitted",
        );
      const personDoc = await getDocumentOrNull<PersonRecord>(
        client,
        COLLECTIONS.people,
        record.personId,
      );
      const approver = personDoc?.data.manager;
      const now = nowIso();
      const approval: ApprovalLike = {
        id: newId(),
        tenant: principal.tenantKey,
        title: `Timesheet ${record.period}`,
        module: "people.timesheet",
        action: "timesheet.approve",
        entityType: "timesheet",
        entityId: record.id,
        requester: principal.subject,
        approverRoles: approver ? [approver] : ["manager"],
        requiredApprovals: 1,
        status: "pending",
        decisions: [],
        createdAt: now,
        updatedAt: now,
      };
      await client.base.createDocument(COLLECTIONS.approvals, {
        id: approval.id,
        data: approval as unknown as Record<string, unknown>,
      });
      const updated = await updateScoped(
        client,
        COLLECTIONS.timesheets,
        record.id,
        principal,
        {
          status: "submitted",
          approvalId: approval.id,
          submittedAt: now,
        } as any,
        version,
      );
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "people.timesheet.submit",
        correlationId: correlationIdOf(req),
        details: { timesheetId: record.id, approvalId: approval.id },
      });
      res.status(202).json({ timesheet: updated, approval });
    }),
  );

  app.post(
    "/v1/capabilities/timesheets/:id/decide",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record } = await getScoped<TimesheetRecord>(
        client,
        COLLECTIONS.timesheets,
        String(req.params.id),
        principal,
        "timesheet_not_found",
      );
      if (!record.approvalId) throw apiError(409, "invalid_transition", "timesheet has no approval");
      const approval = await decideApproval(client, principal, record.approvalId, req.body || {});
      const decision = req.body.decision;
      const { record: updated } = await getScoped<TimesheetRecord>(client, COLLECTIONS.timesheets, record.id, principal);
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "people.timesheet.decide",
        correlationId: correlationIdOf(req),
        details: { timesheetId: record.id, decision },
      });
      res.json({ timesheet: updated, approval });
    }),
  );

  app.get(
    "/v1/capabilities/timesheets",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const where: Record<string, unknown> = {};
      if (req.query.personId) where.personId = String(req.query.personId);
      if (req.query.period)
        where.period = validatePeriod(String(req.query.period));
      if (req.query.status) where.status = String(req.query.status);
      const { items } = await listScoped<TimesheetRecord>(
        client,
        COLLECTIONS.timesheets,
        principal,
        { where, limit: 1000 },
      );
      const people = await queryDocuments<PersonRecord>(
        client,
        COLLECTIONS.people,
        { where: { tenant: principal.tenantKey }, limit: 2000 },
      );
      const personById = new Map(
        people.items.map((item) => [item.data.id, item.data]),
      );
      const visible = isTenantAdmin(principal)
        ? items
        : items.filter((ts) => {
            const person = personById.get(ts.personId);
            return (
              ts.createdBy === principal.subject ||
              person?.subject === principal.subject ||
              person?.manager === principal.subject
            );
          });
      res.json({ items: visible, total: visible.length });
    }),
  );

function validatePokaYokeValues(
  pokaYoke: Record<string, string> | undefined,
  values: Record<string, any>,
): string[] {
  if (!pokaYoke || typeof pokaYoke !== "object") return [];
  const errors: string[] = [];
  for (const [field, rule] of Object.entries(pokaYoke)) {
    const raw = values[field];
    const text = raw === undefined || raw === null ? "" : String(raw).trim();
    if (rule === "non_empty" && !text) {
      errors.push(`${field}: không được để trống (Poka-Yoke)`);
    } else if (rule === "vn_phone" && text && !/^(0|\+84)[35789]\d{8}$/.test(text.replace(/[\s.-]/g, ""))) {
      errors.push(`${field}: số điện thoại Việt Nam không hợp lệ (ví dụ 0912345678)`);
    } else if (rule === "email" && text && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
      errors.push(`${field}: địa chỉ email không hợp lệ`);
    } else if (rule === "positive_number") {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0) errors.push(`${field}: phải là số dương > 0`);
    }
  }
  return errors;
}

  // ================= Forms / processes =================
  app.post(
    "/v1/capabilities/forms",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const schema = objectValue(b.schema, "schema", 200_000);
      validateObjectSchema(schema);
      const formPara = ['projects', 'areas', 'resources', 'archive'].includes(String(b.para || '').toLowerCase())
        ? String(b.para).toLowerCase()
        : 'resources';
      const form = (await createScoped(client, COLLECTIONS.forms, principal, {
        name: requiredString(b.name, "name", 1, 200),
        description: optionalString(b.description, "description", 1000),
        version: 1,
        schema,
        para: formPara,
        published: b.published === true,
        ...(b.targetDatasetId ? { targetDatasetId: optionalString(b.targetDatasetId, "targetDatasetId", 128) } : {}),
        ...(b.requireApproval === true ? { requireApproval: true } : {}),
        ...(Array.isArray(b.approverRoles) ? { approverRoles: stringArray(b.approverRoles, "approverRoles", 20) } : {}),
        ...(b.processId ? { processId: optionalString(b.processId, "processId", 128) } : {}),
        ...(b.public === true ? { public: true } : {}),
        ...(b.pokaYoke && typeof b.pokaYoke === "object" ? { pokaYoke: b.pokaYoke } : {}),
        versions: [],
      } as any)) as unknown as FormRecord;
      res.status(201).json({ form });
    }),
  );

  app.get(
    "/v1/capabilities/forms",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { items } = await listScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        principal,
        { limit: 500 },
      );
      res.json({ items, total: items.length });
    }),
  );

  app.get(
    "/v1/capabilities/forms/:id",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record } = await getScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        String(req.params.id),
        principal,
        "form_not_found",
      );
      res.json({ form: record });
    }),
  );

  app.post(
    "/v1/capabilities/forms/:id/versions",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: form } = await getScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        String(req.params.id),
        principal,
        "form_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const schema = objectValue(b.schema, "schema", 200_000);
      validateObjectSchema(schema);
      const versions = [
        ...(form.versions || []),
        {
          version: form.version,
          schema: form.schema,
          changelog: optionalString(b.changelog, "changelog", 500),
          at: nowIso(),
          by: principal.subject,
        },
      ].slice(-50);
      const updated = await updateScoped(
        client,
        COLLECTIONS.forms,
        form.id,
        principal,
        {
          schema,
          version: form.version + 1,
          versions,
          published: b.published === true ? true : form.published,
        } as any,
      );
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "process.form.version",
        correlationId: correlationIdOf(req),
        details: { formId: form.id, version: form.version + 1 },
      });
      res.status(201).json({ form: updated });
    }),
  );

  app.post(
    "/v1/capabilities/forms/:id/validate",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record: form } = await getScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        String(req.params.id),
        principal,
        "form_not_found",
      );
      const values = objectValue((req.body || {}).values, "values", 200_000);
      const errors = [
        ...validateFormValues(form.schema, values),
        ...validatePokaYokeValues(form.pokaYoke, values),
      ];
      res.json({ valid: errors.length === 0, errors, version: form.version });
    }),
  );

  async function processFormSubmission(
    client: SynapseOneClient,
    form: FormRecord,
    principal: CallerPrincipal,
    values: Record<string, any>,
    correlationId: string,
  ) {
    const errors = [
      ...validateFormValues(form.schema, values),
      ...validatePokaYokeValues(form.pokaYoke, values),
    ];
    if (errors.length) {
      throw apiError(422, "form_validation_failed", errors[0], { errors });
    }
    const now = nowIso();
    let targetRecordId: string | undefined;
    if (form.targetDatasetId) {
      const dsDoc = await getDocumentOrNull<any>(client, COLLECTIONS.datasets, form.targetDatasetId);
      if (dsDoc && dsDoc.data.tenant === form.tenant) {
        const id = newId();
        await withDatasetRecordWrite(client, form.targetDatasetId, async (validate, beforeWrite) => {
          await validate({ id, data: values });
          await beforeWrite();
          await client.base.createDocument(COLLECTIONS.records, {
            id,
            data: {
              id,
              datasetId: form.targetDatasetId,
              data: values,
              published: false,
              createdAt: now,
              updatedAt: now,
              provenance: { formId: form.id, formVersion: form.version, submittedBy: principal.subject },
            },
          });
        });
        targetRecordId = id;
        await recordLineageEdge(client, principal, { type: "form", id: form.id }, { type: "dataset", id: form.targetDatasetId }, "ingests_form");
      }
    }
    let approvalId: string | undefined;
    if (form.requireApproval) {
      approvalId = newId();
      await client.base.createDocument(COLLECTIONS.approvals, {
        id: approvalId,
        data: {
          id: approvalId,
          tenant: form.tenant,
          title: `Form submission: ${form.name}`,
          module: "forms",
          action: "form.submit",
          entityType: "form",
          entityId: form.id,
          payload: { values, targetRecordId },
          requester: principal.subject,
          approverRoles: form.approverRoles?.length ? form.approverRoles : ["moderator", "manager", "admin"],
          requiredApprovals: 1,
          status: "pending",
          decisions: [],
          createdAt: now,
          updatedAt: now,
        },
      });
    }
    const submission = await createScoped(client, COLLECTIONS.formSubmissions, principal, {
      formId: form.id,
      formVersion: form.version,
      values,
      status: approvalId ? "awaiting_approval" : "recorded",
      ...(targetRecordId ? { datasetId: form.targetDatasetId, recordId: targetRecordId } : {}),
      ...(approvalId ? { approvalId } : {}),
    } as any);
    await recordAudit(client, config, {
      actor: principal.subject,
      tenant: principal.tenantKey,
      action: "process.form.submit",
      ...(form.targetDatasetId ? { datasetId: form.targetDatasetId } : {}),
      ...(targetRecordId ? { recordId: targetRecordId } : {}),
      correlationId,
      details: { formId: form.id, submissionId: (submission as any).id, approvalId },
    });
    return { submission, recordId: targetRecordId, approvalId };
  }

  app.post(
    "/v1/capabilities/forms/:id/submit",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: form } = await getScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        String(req.params.id),
        principal,
        "form_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const values = objectValue(b.values ?? b, "values", 200_000);
      const out = await processFormSubmission(client, form, principal, values, correlationIdOf(req));
      res.status(201).json(out);
    }),
  );

  app.get(
    "/v1/capabilities/forms/:id/submissions",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record: form } = await getScoped<FormRecord>(
        client,
        COLLECTIONS.forms,
        String(req.params.id),
        principal,
        "form_not_found",
      );
      const result = await queryDocuments<any>(client, COLLECTIONS.formSubmissions, {
        where: { tenant: principal.tenantKey, formId: form.id },
        orderBy: { field: "createdAt", direction: "desc" },
        limit: 200,
      });
      res.json({ items: result.items.map((d) => d.data), total: result.items.length });
    }),
  );

  app.get(
    "/v1/capabilities/forms/:id/public",
    handler(async (req, res) => {
      const { client } = await readContext(req, config);
      const found = await getDocumentOrNull<FormRecord>(client, COLLECTIONS.forms, String(req.params.id));
      if (!found || !found.data.public || !found.data.published) {
        throw apiError(404, "form_not_found", "public form not found");
      }
      const { id, name, description, version, schema, pokaYoke } = found.data;
      res.json({ form: { id, name, description, version, schema, ...(pokaYoke ? { pokaYoke } : {}) } });
    }),
  );

  app.post(
    "/v1/capabilities/forms/:id/public-submit",
    handler(async (req, res) => {
      const { caller, client } = await readContext(req, config);
      const found = await getDocumentOrNull<FormRecord>(client, COLLECTIONS.forms, String(req.params.id));
      if (!found || !found.data.public || !found.data.published) {
        throw apiError(404, "form_not_found", "public form not found");
      }
      const principal: CallerPrincipal = caller.principal || {
        type: "apikey",
        subject: "public-intake",
        tenantKey: found.data.tenant,
        scopes: ["write"],
        kind: "anonymous",
      };
      const b = (req.body || {}) as Record<string, unknown>;
      const values = objectValue(b.values ?? b, "values", 200_000);
      const out = await processFormSubmission(client, found.data, { ...principal, tenantKey: found.data.tenant }, values, correlationIdOf(req));
      res.status(201).json({ ok: true, submissionId: (out.submission as any).id, approvalId: out.approvalId });
    }),
  );

  app.post(
    "/v1/capabilities/processes",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const nodes = Array.isArray(b.nodes) ? b.nodes : [];
      if (!nodes.length || nodes.length > 100)
        throw apiError(
          400,
          "invalid_request",
          "nodes must contain 1..100 entries",
        );
      const validTypes = new Set([
        "start",
        "userTask",
        "decision",
        "timer",
        "end",
      ]);
      for (const node of nodes) {
        if (
          !node ||
          typeof node !== "object" ||
          !validTypes.has(String(node.type)) ||
          !String(node.id || "").trim()
        ) {
          throw apiError(
            400,
            "invalid_request",
            "each process node needs id and type start|userTask|decision|timer|end",
          );
        }
      }
      const process = (await createScoped(
        client,
        COLLECTIONS.processes,
        principal,
        {
          name: requiredString(b.name, "name", 1, 200),
          version: 1,
          published: b.published === true,
          nodes,
          connections: objectValue(b.connections, "connections", 100_000),
          slaMinutes:
            b.slaMinutes === undefined ? undefined : Number(b.slaMinutes),
          versions: [],
        } as any,
      )) as unknown as ProcessRecord;
      res.status(201).json({ process });
    }),
  );

  app.get(
    "/v1/capabilities/processes",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { items } = await listScoped<ProcessRecord>(
        client,
        COLLECTIONS.processes,
        principal,
        { limit: 500 },
      );
      res.json({ items, total: items.length });
    }),
  );

  app.post(
    "/v1/capabilities/processes/:id/versions",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: process, version } = await getScoped<ProcessRecord>(
        client,
        COLLECTIONS.processes,
        String(req.params.id),
        principal,
        "process_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const nodes = Array.isArray(b.nodes) ? b.nodes : process.nodes;
      const versions = [
        ...(process.versions || []),
        {
          version: process.version,
          nodes: process.nodes,
          connections: process.connections,
          at: nowIso(),
        },
      ];
      const updated = await updateScoped(
        client,
        COLLECTIONS.processes,
        process.id,
        principal,
        {
          nodes,
          connections: b.connections
            ? objectValue(b.connections, "connections", 100_000)
            : process.connections,
          version: process.version + 1,
          versions,
          published: b.published === true ? true : process.published,
        } as any,
        version,
      );
      res.status(201).json({ process: updated });
    }),
  );

  app.post(
    "/v1/capabilities/processes/:id/start",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: process } = await getScoped<ProcessRecord>(
        client,
        COLLECTIONS.processes,
        String(req.params.id),
        principal,
        "process_not_found",
      );
      if (!process.published)
        throw apiError(
          409,
          "process_not_published",
          "publish the process before starting it",
        );
      const b = (req.body || {}) as Record<string, unknown>;
      const start = process.nodes.find((node) => node.type === "start");
      if (!start)
        throw apiError(400, "invalid_process", "process has no start node");
      const input = objectValue(b.input, "input", 100_000);
      const assignment =
        b.assignment && typeof b.assignment === "object"
          ? (b.assignment as Record<string, unknown>)
          : {};
      const mode = String(assignment.mode || "user");
      let assignee: string | undefined;
      if (mode === "user")
        assignee = optionalString(assignment.value, "assignment.value", 128);
      else if (mode === "role")
        assignee = `role:${requiredString(assignment.value, "assignment.value", 1, 128)}`;
      else if (mode === "expression")
        assignee =
          String(input[String(assignment.value || "")] || "") || undefined;
      else if (mode === "roundRobin") {
        const staff = stringArray(
          assignment.candidates,
          "assignment.candidates",
          100,
        );
        if (staff.length) {
          const prior = await queryDocuments<ProcessInstanceRecord>(
            client,
            COLLECTIONS.processInstances,
            { where: { tenant: principal.tenantKey, processId: process.id }, limit: 1000 },
          );
          assignee = staff[prior.items.length % staff.length];
        }
      }
      const instance = (await createScoped(
        client,
        COLLECTIONS.processInstances,
        principal,
        {
          processId: process.id,
          processVersion: process.version,
          definition: { nodes: process.nodes, connections: process.connections },
          status: "running",
          currentNode: String(start.id),
          input,
          history: [
            {
              node: String(start.id),
              at: nowIso(),
              by: principal.subject,
              action: "start",
            },
          ],
          ...(assignee ? { assignee } : {}),
        } as any,
      )) as unknown as ProcessInstanceRecord;
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "process.instance.start",
        correlationId: correlationIdOf(req),
        details: {
          processId: process.id,
          instanceId: instance.id,
          version: process.version,
        },
      });
      res.status(201).json({ instance });
    }),
  );

  app.post(
    "/v1/capabilities/process-instances/:id/transition",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: instance, version } = await getScoped<ProcessInstanceRecord>(
        client,
        COLLECTIONS.processInstances,
        String(req.params.id),
        principal,
        "instance_not_found",
      );
      if (instance.status !== "running")
        throw apiError(
          409,
          "invalid_transition",
          "process instance is not running",
        );
      let definition = instance.definition;
      if (!definition) {
        const { record: process } = await getScoped<ProcessRecord>(
          client, COLLECTIONS.processes, instance.processId, principal, "process_not_found",
        );
        const pinned = process.version === instance.processVersion ? process
          : process.versions?.find((item) => item.version === instance.processVersion);
        if (!pinned) throw apiError(409, "invalid_transition", "the pinned process version is unavailable");
        definition = { nodes: pinned.nodes, connections: pinned.connections };
      }
      const b = (req.body || {}) as Record<string, unknown>;
      const action = String(b.action || "complete");
      const allowed = Array.isArray(
        (definition.connections as any)?.[instance.currentNode]?.main,
      )
        ? ((definition.connections as any)[instance.currentNode].main as Array<
            Array<{ node: string }>
          >)
        : [];
      const target =
        action === "cancel"
          ? "end"
          : String(b.node || allowed.flat()[0]?.node || "");
      if (!target)
        throw apiError(
          409,
          "invalid_transition",
          "no valid transition from the current node",
        );
      const known = definition.nodes.some((node) => String(node.id) === target);
      if (!known)
        throw apiError(
          409,
          "invalid_transition",
          `unknown target node '${target}'`,
        );
      const legal =
        action === "cancel" ||
        allowed.flat().some((edge) => edge.node === target);
      if (!legal)
        throw apiError(
          409,
          "invalid_transition",
          `'${target}' is not reachable from '${instance.currentNode}'`,
        );
      const isEnd =
        definition.nodes.find((node) => String(node.id) === target)?.type ===
        "end";
      const updated = await updateScoped(
        client,
        COLLECTIONS.processInstances,
        instance.id,
        principal,
        {
          definition,
          currentNode: target,
          status:
            action === "cancel" || isEnd
              ? action === "cancel"
                ? "cancelled"
                : "completed"
              : "running",
          history: [
            ...instance.history,
            { node: target, at: nowIso(), by: principal.subject, action },
          ],
        } as any,
        version,
      );
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: `process.instance.${action}`,
        correlationId: correlationIdOf(req),
        details: {
          instanceId: instance.id,
          from: instance.currentNode,
          to: target,
        },
      });
      res.json({ instance: updated });
    }),
  );

  app.get(
    "/v1/capabilities/process-instances",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const where: Record<string, unknown> = {};
      if (req.query.processId) where.processId = String(req.query.processId);
      if (req.query.status) where.status = String(req.query.status);
      const { items } = await listScoped<ProcessInstanceRecord>(
        client,
        COLLECTIONS.processInstances,
        principal,
        { where, limit: 1000 },
      );
      const procs = await listScoped<ProcessRecord>(client, COLLECTIONS.processes, principal, { limit: 500 });
      const slaMap = new Map(procs.items.map((p) => [p.id, p.slaMinutes]));
      const nowMs = Date.now();
      const annotated = items.map((inst) => {
        const sla = slaMap.get(inst.processId);
        const createdMs = Date.parse(inst.createdAt);
        const overdue = Boolean(sla && sla > 0 && inst.status === "running" && Number.isFinite(createdMs) && nowMs - createdMs > sla * 60_000);
        return { ...inst, overdue, ...(sla ? { slaMinutes: sla } : {}) };
      });
      res.json({ items: annotated, total: annotated.length });
    }),
  );

  // ================= Projects =================
  app.post(
    "/v1/capabilities/projects",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const startDate = dateValue(b.startDate, "startDate");
      const endDate = dateValue(b.endDate, "endDate");
      if (!startDate || !endDate)
        throw apiError(
          400,
          "invalid_request",
          "startDate and endDate are required",
        );
      if (new Date(startDate).getTime() > new Date(endDate).getTime())
        throw apiError(
          400,
          "invalid_request",
          "startDate must be before endDate",
        );
      const project = (await createScoped(
        client,
        COLLECTIONS.projects,
        principal,
        {
          name: requiredString(b.name, "name", 1, 200),
          program: optionalString(b.program, "program", 200),
          startDate,
          endDate,
          budget: b.budget === undefined ? undefined : Number(b.budget),
          stage: 1,
          gates: [],
        } as any,
      )) as unknown as ProjectRecord;
      res.status(201).json({ project });
    }),
  );

  app.get(
    "/v1/capabilities/projects",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { limit, offset } = parsePagination(req, 200);
      res.json(
        await listScoped<ProjectRecord>(
          client,
          COLLECTIONS.projects,
          principal,
          { limit, offset },
        ),
      );
    }),
  );

  app.get(
    "/v1/capabilities/projects/:id",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const tasks = await queryDocuments<ProjectTaskRecord>(
        client,
        COLLECTIONS.projectTasks,
        {
          where: { tenant: principal.tenantKey, projectId: project.id },
          limit: 1000,
        },
      );
      const dependencies = await queryDocuments<DependencyRecord>(
        client,
        COLLECTIONS.projectDependencies,
        {
          where: { tenant: principal.tenantKey, projectId: project.id },
          limit: 1000,
        },
      );
      const milestones = await queryDocuments(client, COLLECTIONS.milestones, {
        where: { tenant: principal.tenantKey, projectId: project.id },
        limit: 500,
      });
      const raid = await queryDocuments(client, COLLECTIONS.raid, {
        where: { tenant: principal.tenantKey, projectId: project.id },
        limit: 500,
      });
      res.json({
        project,
        tasks: tasks.items.map((item) => item.data),
        dependencies: dependencies.items.map((item) => item.data),
        milestones: milestones.items.map((item) => item.data),
        raid: raid.items.map((item) => item.data),
      });
    }),
  );

  app.patch(
    "/v1/capabilities/projects/:id",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const startDate =
        b.startDate !== undefined
          ? dateValue(b.startDate, "startDate")
          : project.startDate;
      const endDate =
        b.endDate !== undefined
          ? dateValue(b.endDate, "endDate")
          : project.endDate;
      if (
        !startDate ||
        !endDate ||
        new Date(startDate).getTime() > new Date(endDate).getTime()
      ) {
        throw apiError(
          400,
          "invalid_request",
          "startDate must be before endDate",
        );
      }
      if (b.stage !== undefined) {
        const nextStage = Number(b.stage);
        if (!Number.isInteger(nextStage) || nextStage < 1)
          throw apiError(
            400,
            "invalid_request",
            "stage must be a positive integer",
          );
        const blocking = (project.gates || []).find(
          (gate) => gate.order < nextStage && gate.status !== "approved",
        );
        if (blocking)
          throw apiError(
            409,
            "stage_gate_blocked",
            `stage gate '${blocking.name}' must be approved first`,
          );
      }
      const updated = await updateScoped(
        client,
        COLLECTIONS.projects,
        project.id,
        principal,
        {
          ...(b.name !== undefined
            ? { name: requiredString(b.name, "name", 1, 200) }
            : {}),
          ...(b.program !== undefined
            ? { program: optionalString(b.program, "program", 200) }
            : {}),
          ...(b.startDate !== undefined ? { startDate } : {}),
          ...(b.endDate !== undefined ? { endDate } : {}),
          ...(b.budget !== undefined ? { budget: Number(b.budget) } : {}),
          ...(b.stage !== undefined ? { stage: Number(b.stage) } : {}),
        } as any,
      );
      res.json({ project: updated });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/archive",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const lockFiles = b.lockFiles === true;
      const now = nowIso();
      const updated = await updateScoped(
        client,
        COLLECTIONS.projects,
        project.id,
        principal,
        { status: "archived", archivedAt: now } as any,
      );

      const projNodeId = `proj:${project.id}`;
      const [filesRes, dsRes, formsRes, reportsRes, pagesRes, ragRes] = await Promise.all([
        queryDocuments<any>(client, COLLECTIONS.files, { where: { tenant: principal.tenantKey }, limit: 1000 }),
        queryDocuments<any>(client, COLLECTIONS.datasets, { where: { tenant: principal.tenantKey }, limit: 1000 }),
        listScoped<any>(client, COLLECTIONS.forms, principal, { limit: 500 }),
        listScoped<any>(client, COLLECTIONS.reports, principal, { limit: 500 }),
        queryDocuments<any>(client, COLLECTIONS.pages, { where: { tenant: principal.tenantKey }, limit: 1000 }),
        listScoped<any>(client, COLLECTIONS.ragDocuments, principal, { limit: 500 }),
      ]);

      let archivedAssets = 0;
      for (const doc of filesRes.items) {
        const f = doc.data;
        if (f.deletedAt) continue;
        if (f.paraNodeId === projNodeId || f.projectId === project.id) {
          const patch: Record<string, unknown> = {
            ...f,
            para: "archive",
            paraNodeId: "arch:projects",
            updatedAt: now,
          };
          if (lockFiles && !f.immutable) {
            patch.immutable = true;
            patch.legalHoldReason = `Project archived: ${project.name}`;
            patch.lockedAt = now;
            patch.lockedBy = principal.subject;
          }
          await client.base.updateDocument(COLLECTIONS.files, f.id, { data: patch });
          archivedAssets++;
        }
      }
      for (const doc of dsRes.items) {
        const d = doc.data;
        if (d.paraNodeId === projNodeId || d.projectId === project.id) {
          await client.base.updateDocument(COLLECTIONS.datasets, d.id, {
            data: { ...d, para: "archive", paraNodeId: "arch:projects", updatedAt: now },
          });
          archivedAssets++;
        }
      }
      for (const form of formsRes.items) {
        if ((form as any).paraNodeId === projNodeId || (form as any).projectId === project.id) {
          await updateScoped(client, COLLECTIONS.forms, form.id, principal, { para: "archive", paraNodeId: "arch:projects" } as any);
          archivedAssets++;
        }
      }
      for (const rep of reportsRes.items) {
        if ((rep as any).paraNodeId === projNodeId || (rep as any).projectId === project.id) {
          await updateScoped(client, COLLECTIONS.reports, rep.id, principal, { para: "archive", paraNodeId: "arch:projects" } as any);
          archivedAssets++;
        }
      }
      for (const doc of pagesRes.items) {
        const p = doc.data;
        if (p.paraNodeId === projNodeId || p.projectId === project.id) {
          await client.base.updateDocument(COLLECTIONS.pages, p.id, {
            data: { ...p, folder: "archive", paraNodeId: "arch:projects", updatedAt: now },
          });
          archivedAssets++;
        }
      }
      for (const ragDoc of ragRes.items) {
        if ((ragDoc as any).paraNodeId === projNodeId) {
          await updateScoped(client, COLLECTIONS.ragDocuments, ragDoc.id, principal, {
            para: "archive",
            paraNodeId: "arch:projects",
          } as any);
          archivedAssets++;
        }
      }

      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "project.archive",
        correlationId: correlationIdOf(req),
        details: { projectId: project.id, lockFiles, archivedAssets },
      });
      res.json({ project: updated, archivedAssets });
    }),
  );

  // Shared task board: the same tenant-scoped tasks used by Projects.
  app.get(
    "/v1/capabilities/project-tasks",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { limit, offset } = parsePagination(req, 200);
      const projectId =
        typeof req.query.projectId === "string"
          ? req.query.projectId
          : undefined;
      const status = typeof req.query.status === "string" ? req.query.status : "";
      const assigneeRaw = typeof req.query.assignee === "string" ? req.query.assignee.trim() : "";
      const searchRaw =
        typeof req.query.search === "string"
          ? req.query.search
          : typeof req.query.q === "string"
            ? req.query.q
            : "";
      const search = searchRaw.trim().toLowerCase();
      const mineRaw =
        typeof req.query.mine === "string"
          ? req.query.mine.toLowerCase()
          : typeof req.query.my === "string"
            ? req.query.my.toLowerCase()
            : "";
      const mineOnly = ["1", "true", "mine", "me"].includes(mineRaw);
      const hasFilter = Boolean(status || assigneeRaw || search || mineOnly);
      if (!hasFilter) {
        res.json(
          await listScoped<ProjectTaskRecord>(
            client,
            COLLECTIONS.projectTasks,
            principal,
            {
              limit,
              offset,
              where: {
                ...(projectId ? { projectId } : {}),
              },
            },
          ),
        );
        return;
      }
      const identities = new Set(
        [principal.subject, principal.userId, principal.email, principal.username]
          .filter((value): value is string => typeof value === "string" && Boolean(value))
          .map(normalized),
      );
      const collected = await collectScopedTasks(
        client,
        principal,
        projectId ? { projectId } : {},
      );
      const filtered = collected.items.filter((task) => {
        if (status && task.status !== status) return false;
        if (assigneeRaw) {
          if (normalized(assigneeRaw) === "unassigned") {
            if (normalized(task.assignee)) return false;
          } else if (normalized(task.assignee) !== normalized(assigneeRaw)) {
            return false;
          }
        }
        if (mineOnly) {
          const owned =
            identities.has(normalized(task.assignee)) ||
            identities.has(normalized(task.createdBy));
          if (!owned) return false;
        }
        if (search) {
          const haystack =
            `${task.title || ""} ${task.assignee || ""} ${task.projectId || ""} ${task.assetName || ""} ${task.location || ""}`.toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      });
      res.json({
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        limit,
        offset,
      });
    }),
  );

  app.get(
    "/v1/capabilities/project-tasks/overview",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      res.json(await collectScopedTasks(client, principal));
    }),
  );

  app.get(
    "/v1/capabilities/project-tasks/decision-context",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { limit, offset } = parsePagination(req, 200);
      if (req.query.projectId !== undefined && typeof req.query.projectId !== "string") {
        throw apiError(400, "invalid_request", "projectId must be text");
      }
      const projectId = optionalString(req.query.projectId, "projectId", 128);
      const [projects, openTasks, directory] = await Promise.all([
        listDecisionDocuments<ProjectRecord>(client, COLLECTIONS.projects, principal.tenantKey),
        listDecisionDocuments<ProjectTaskRecord>(client, COLLECTIONS.projectTasks, principal.tenantKey,
          { field: "status", op: "in", value: ["todo", "doing"] }),
        decisionTaskDirectory(client, principal),
      ]);
      const projectChoices = projects.map(({ data }) => data).filter(isDecisionProjectOpen)
        .sort((left, right) => left.name.localeCompare(right.name, "vi") || left.id.localeCompare(right.id));
      const openProjects = new Set(projectChoices.map((project) => project.id));
      if (projectId && !openProjects.has(projectId)) {
        throw apiError(404, "project_not_found", "active project not found in this task workspace");
      }

      const active = openTasks.filter(({ data }) => openProjects.has(data.projectId) && (data.status === "todo" || data.status === "doing"));
      const scoped = active.filter(({ data }) => !projectId || data.projectId === projectId);
      const assigneeCounts = new Map<string, number>();
      for (const { data } of active) {
        if (!data.assignee) continue;
        const alias = normalized(data.assignee);
        assigneeCounts.set(alias, (assigneeCounts.get(alias) || 0) + 1);
      }
      const resources = directory.map(({ id, name, aliases }) => ({
        id, name, activeCount: aliases.reduce((count, alias) => count + (assigneeCounts.get(alias) || 0), 0),
      }));
      const sorted = scoped.sort((left, right) =>
        String(left.data.endDate || "\uffff").localeCompare(String(right.data.endDate || "\uffff")) || left.id.localeCompare(right.id));
      const items = sorted.slice(offset, offset + limit).map(({ data, version }) => ({
        id: data.id, title: data.title, projectId: data.projectId, status: data.status,
        assignee: data.assignee, priority: decisionTaskPriority(data.priority),
        requiredSkills: decisionTaskSkills(data.requiredSkills), endDate: data.endDate, version,
      }));
      res.setHeader("cache-control", "no-store");
      res.json({
        projects: projectChoices.map(({ id, name }) => ({ id, name })),
        items, resources, permissions: { canWrite: hasWriteScope(principal) }, total: scoped.length,
      });
    }),
  );

  app.get(
    "/v1/capabilities/project-tasks/:id",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record: task, version } = await getScoped<ProjectTaskRecord>(
        client,
        COLLECTIONS.projectTasks,
        String(req.params.id),
        principal,
        "task_not_found",
      );
      setVersionHeaders(res, version);
      res.json({ task, version });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/tasks",
    handler(async (req, res) => {
      const context = await writeContext(req, config);
      const { principal, client } = context;
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      if (b.decision !== undefined) {
        const decision = intakeDecision(b);
        if (typeof b.title !== "string") throw apiError(400, "invalid_request", "title must be text");
        const title = requiredString(b.title, "title", 1, 240);
        if (project.tenant !== principal.tenantKey) throw apiError(404, "project_not_found", "project not found");
        const id = `dss-intake-${decisionHash(principal.tenantKey, principal.subject, decision.intentId)}`;
        const fingerprint = decisionHash(project.id, title, decision);
        let stored = await getDocumentOrNull<ProjectTaskRecord>(client, COLLECTIONS.projectTasks, id);
        let created = false;
        if (!stored) {
          if (!isDecisionProjectOpen(project)) {
            throw apiError(409, "version_conflict", "the project is closed for DSS intake");
          }
          try {
            await createScoped(client, COLLECTIONS.projectTasks, principal, {
              id, projectId: project.id, title, status: "todo", priority: decision.priority,
              intake: { ...decision, fingerprint },
              history: [{ at: nowIso(), by: principal.subject, action: "create", to: "todo", note: "llm-intake" }],
            });
            created = true;
          } catch (error) {
            if (!isConflict(error)) throw error;
          }
          stored = await getDocumentOrNull<ProjectTaskRecord>(client, COLLECTIONS.projectTasks, id);
        }
        const task = stored?.data;
        if (!task || task.tenant !== principal.tenantKey || task.createdBy !== principal.subject ||
            task.intake?.fingerprint !== fingerprint) {
          throw apiError(409, "idempotency_key_reuse", "the intake intent is already used for another task request");
        }
        await recordAudit(client, config, {
          actor: task.createdBy, tenant: task.tenant, action: "project.task.create", at: task.createdAt,
          correlationId: correlationIdOf(req),
          details: { projectId: task.projectId, taskId: task.id, decision: decision.kind, intentId: decision.intentId, priority: decision.priority },
        }, decisionHash("project.task.create", task.id));
        setVersionHeaders(res, stored?.version);
        res.status(created ? 201 : 200).json({ task, version: stored?.version });
        return;
      }
      const startDate = dateValue(b.startDate, "startDate");
      const endDate = dateValue(b.endDate, "endDate");
      if (
        startDate &&
        endDate &&
        new Date(startDate).getTime() > new Date(endDate).getTime()
      ) {
        throw apiError(
          400,
          "invalid_request",
          "task startDate must be before endDate",
        );
      }
      const nextAssignee = optionalString(b.assignee, "assignee", 128);
      await assertAssignable(client, principal, nextAssignee);
      const status = b.status === undefined ? "todo" : String(b.status);
      if (!["todo", "doing", "done"].includes(status)) {
        throw apiError(400, "invalid_request", "status must be todo, doing or done");
      }
      const estimateHours = estimateHoursValue(b.estimateHours);
      const hasLatitude = b.latitude !== undefined && b.latitude !== "";
      const hasLongitude = b.longitude !== undefined && b.longitude !== "";
      if (hasLatitude !== hasLongitude) {
        throw apiError(400, "invalid_request", "latitude and longitude must be supplied together");
      }
      const explicitLatitude = hasLatitude ? finiteCoordinate(b.latitude, -90, 90) : undefined;
      const explicitLongitude = hasLongitude ? finiteCoordinate(b.longitude, -180, 180) : undefined;
      if ((hasLatitude && explicitLatitude === undefined) || (hasLongitude && explicitLongitude === undefined)) {
        throw apiError(400, "invalid_request", "latitude or longitude is out of range");
      }
      const now = nowIso();
      if (b.source !== undefined && b.incident_id !== undefined) {
        throw apiError(400, "invalid_request", "supply only one task source");
      }
      const incidentContext = b.source !== undefined
        ? await linkedTaskContext(context, b.source)
        : await incidentTaskContext(client, optionalString(b.incident_id, "incident_id", 128), config, principal);
      const explicitAssetId = optionalString(b.asset_id, "asset_id", 128);
      const assetOverride = Boolean(
        incidentContext?.assetId &&
        explicitAssetId &&
        normalized(explicitAssetId) !== normalized(incidentContext.assetId),
      );
      const createNote = [
        nextAssignee ? `assignee=${nextAssignee}` : "",
        assetOverride ? `asset_override=${explicitAssetId}` : "",
      ].filter(Boolean).join("; ");
      const task = (await createScoped(
        client,
        COLLECTIONS.projectTasks,
        principal,
        {
          projectId: project.id,
          title: requiredString(b.title, "title", 1, 240),
          ...(nextAssignee ? { assignee: nextAssignee } : {}),
          incidentId: incidentContext?.incidentId,
          source: incidentContext?.source,
          assetId: explicitAssetId || incidentContext?.assetId,
          assetName: optionalString(b.asset_name, "asset_name", 200) || incidentContext?.assetName,
          location: optionalString(b.location, "location", 500) || incidentContext?.location,
          latitude: explicitLatitude ?? incidentContext?.latitude,
          longitude: explicitLongitude ?? incidentContext?.longitude,
          startDate,
          endDate,
          estimateHours,
          status,
          history: [
            {
              at: now,
              by: principal.subject,
              action: "create",
              to: status,
              ...(createNote ? { note: createNote } : {}),
            },
          ],
        } as any,
      )) as unknown as ProjectTaskRecord;
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "project.task.create",
        correlationId: correlationIdOf(req),
        details: { projectId: project.id, taskId: task.id, assignee: task.assignee, status: task.status, incidentId: task.incidentId, source: task.source, assetId: task.assetId, assetOverride, location: task.location },
      });
      res.status(201).json({ task });
    }),
  );

  app.patch(
    "/v1/capabilities/project-tasks/:id",
    handler(async (req, res) => {
      const context = await writeContext(req, config);
      const { principal, client } = context;
      const b = (req.body || {}) as Record<string, unknown>;
      const assigneeProvided = b.assignee !== undefined;
      const nextAssignee: string | undefined = !assigneeProvided
        ? undefined
        : b.assignee === null || b.assignee === ""
          ? ""
          : optionalString(b.assignee, "assignee", 128);
      let assignment: AssignmentDecision | undefined;
      if (b.decision !== undefined) {
        decisionRequestBody(b, ["assignee", "ifVersion", "decision"]);
        const decision = decisionRequestBody(b.decision, ["kind", "planId"]);
        const requestedVersion = expectedVersion(req, b);
        if (decision.kind !== "grasp-assignment" || typeof b.assignee !== "string" || !nextAssignee) {
          throw apiError(400, "invalid_request", "assignment decision requires kind grasp-assignment and a selected assignee");
        }
        if (requestedVersion === undefined || !Number.isSafeInteger(requestedVersion)) {
          throw apiError(400, "invalid_request", "assignment decision requires the task version");
        }
        assignment = {
          kind: "grasp-assignment", planId: decisionUuid(decision.planId, "planId"),
          expectedVersion: requestedVersion, assignee: nextAssignee,
        };
      }
      const auditAssignment = async (task: ProjectTaskRecord, event: TaskHistoryEntry & { decision: AssignmentDecision }) => {
        const { planId, expectedVersion, assignee } = event.decision;
        await recordAudit(client, config, {
          actor: event.by, tenant: task.tenant, action: "project.task.update", at: event.at,
          correlationId: correlationIdOf(req),
          details: {
            projectId: task.projectId, taskId: task.id, fields: ["assignee"],
            fromAssignee: event.from, toAssignee: assignee, decision: event.decision.kind, planId, expectedVersion,
          },
        }, decisionHash("project.task.assignment", task.id, planId));
      };
      let nextStatus: ProjectTaskRecord["status"] | undefined;
      const statusProvided = b.status !== undefined;
      if (statusProvided) {
        const value = String(b.status);
        if (!["todo", "doing", "done"].includes(value)) {
          throw apiError(400, "invalid_request", "status must be todo, doing or done");
        }
        nextStatus = value as ProjectTaskRecord["status"];
      }
      const startProvided = b.startDate !== undefined;
      const endProvided = b.endDate !== undefined;
      const requestedStartDate = startProvided ? dateValue(b.startDate, "startDate") : undefined;
      const requestedEndDate = endProvided ? dateValue(b.endDate, "endDate") : undefined;
      const estimateProvided = b.estimateHours !== undefined;
      const nextEstimate = estimateProvided ? estimateHoursValue(b.estimateHours) : undefined;
      const hasLatitude = b.latitude !== undefined;
      const hasLongitude = b.longitude !== undefined;
      if (hasLatitude !== hasLongitude) {
        throw apiError(400, "invalid_request", "latitude and longitude must be supplied together");
      }
      const explicitLatitude = hasLatitude
        ? b.latitude === "" ? undefined : finiteCoordinate(b.latitude, -90, 90)
        : undefined;
      const explicitLongitude = hasLongitude
        ? b.longitude === "" ? undefined : finiteCoordinate(b.longitude, -180, 180)
        : undefined;
      if ((hasLatitude && b.latitude !== "" && explicitLatitude === undefined) ||
          (hasLongitude && b.longitude !== "" && explicitLongitude === undefined)) {
        throw apiError(400, "invalid_request", "latitude or longitude is out of range");
      }
      const incidentProvided = b.incident_id !== undefined;
      const nextIncidentId = !incidentProvided
        ? undefined
        : b.incident_id === null || b.incident_id === ""
          ? undefined
          : optionalString(b.incident_id, "incident_id", 128);
      if (b.source !== undefined && b.incident_id !== undefined) {
        throw apiError(400, "invalid_request", "supply only one task source");
      }
      const sourceProvided = b.source !== undefined;
      const nextSource = sourceProvided ? await linkedTaskContext(context, b.source) : undefined;
      const titleProvided = b.title !== undefined;
      const requestedTitle = titleProvided ? requiredString(b.title, "title", 1, 240) : undefined;
      const assetIdProvided = b.asset_id !== undefined;
      const requestedAssetId = assetIdProvided
        ? b.asset_id === "" ? undefined : optionalString(b.asset_id, "asset_id", 128)
        : undefined;
      const assetNameProvided = b.asset_name !== undefined;
      const requestedAssetName = assetNameProvided
        ? b.asset_name === "" ? undefined : optionalString(b.asset_name, "asset_name", 200)
        : undefined;
      const locationProvided = b.location !== undefined;
      const requestedLocation = locationProvided
        ? b.location === "" ? undefined : optionalString(b.location, "location", 500)
        : undefined;

      // Optimistic concurrency is retried so two dispatchers editing different
      // fields both commit their history entries instead of one losing the CAS.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { record: task, version } = await getScoped<ProjectTaskRecord>(
          client,
          COLLECTIONS.projectTasks,
          String(req.params.id),
          principal,
          "task_not_found",
        );
        if (assignment) {
          if (task.tenant !== principal.tenantKey) throw apiError(404, "task_not_found", "task not found");
          const replay = task.history?.find((entry): entry is TaskHistoryEntry & { decision: AssignmentDecision } =>
            entry.decision?.kind === "grasp-assignment" && entry.decision.planId === assignment?.planId);
          if (replay) {
            if (replay.by !== principal.subject || replay.decision.expectedVersion !== assignment.expectedVersion ||
                replay.decision.assignee !== assignment.assignee) {
              throw apiError(409, "idempotency_key_reuse", "this plan already recorded a different task assignment");
            }
            if (task.assignee !== assignment.assignee) {
              throw apiError(409, "version_conflict", "the assignment was superseded by a later task change");
            }
            await auditAssignment(task, replay);
            setVersionHeaders(res, version);
            res.json({ task, version });
            return;
          }
          requireVersionMatch(assignment.expectedVersion, version, "task");
          const { record: project } = await getScoped<ProjectRecord>(client, COLLECTIONS.projects, task.projectId, principal, "project_not_found");
          if (project.tenant !== principal.tenantKey) throw apiError(404, "project_not_found", "project not found");
          if (!isDecisionProjectOpen(project) || (task.status !== "todo" && task.status !== "doing")) {
            throw apiError(409, "version_conflict", "the task is no longer available for assignment");
          }
          await assertAssignable(client, principal, assignment.assignee, "decision");
        } else if (nextAssignee && normalized(nextAssignee) !== normalized(task.assignee)) {
          await assertAssignable(client, principal, nextAssignee);
        }
        const nextStartDate = startProvided ? requestedStartDate : task.startDate;
        const nextEndDate = endProvided ? requestedEndDate : task.endDate;
        if (
          nextStartDate &&
          nextEndDate &&
          new Date(nextStartDate).getTime() > new Date(nextEndDate).getTime()
        ) {
          throw apiError(400, "invalid_request", "task startDate must be before endDate");
        }
        const incidentChanged = sourceProvided
          ? Boolean(task.incidentId) || JSON.stringify(nextSource?.source) !== JSON.stringify(task.source)
          : incidentProvided && (Boolean(task.source) || normalized(nextIncidentId) !== normalized(task.incidentId));
        const incidentContext = sourceProvided ? nextSource
          : incidentChanged ? await incidentTaskContext(client, nextIncidentId, config, principal) : undefined;
        const explicitUnlink = sourceProvided
          ? b.source === null
          : incidentProvided && (b.incident_id === null || b.incident_id === "");
        let incidentPatch: Record<string, unknown> = {};
        if (incidentChanged) {
          if (explicitUnlink) {
            incidentPatch = {
              incidentId: undefined,
              source: undefined,
              assetId: undefined,
              assetName: undefined,
              location: undefined,
              latitude: undefined,
              longitude: undefined,
            };
          } else {
            // Linking a new incident copies only the fields that incident
            // actually supplies; manual corrections survive missing fields.
            incidentPatch = {
              incidentId: incidentContext?.incidentId,
              source: incidentContext?.source,
              ...(incidentContext?.assetId !== undefined ? { assetId: incidentContext.assetId } : {}),
              ...(incidentContext?.assetName !== undefined ? { assetName: incidentContext.assetName } : {}),
              ...(incidentContext?.location !== undefined ? { location: incidentContext.location } : {}),
              ...(incidentContext?.latitude !== undefined ? { latitude: incidentContext.latitude } : {}),
              ...(incidentContext?.longitude !== undefined ? { longitude: incidentContext.longitude } : {}),
            };
          }
        }
        const patch: Record<string, unknown> = {
          ...(titleProvided ? { title: requestedTitle } : {}),
          ...(assigneeProvided ? { assignee: nextAssignee } : {}),
          ...(startProvided ? { startDate: nextStartDate } : {}),
          ...(endProvided ? { endDate: nextEndDate } : {}),
          ...(estimateProvided ? { estimateHours: nextEstimate } : {}),
          ...(statusProvided ? { status: nextStatus } : {}),
          ...incidentPatch,
          ...(assetIdProvided ? { assetId: requestedAssetId } : {}),
          ...(assetNameProvided ? { assetName: requestedAssetName } : {}),
          ...(locationProvided ? { location: requestedLocation } : {}),
          ...(hasLatitude ? { latitude: explicitLatitude } : {}),
          ...(hasLongitude ? { longitude: explicitLongitude } : {}),
        };
        const historyEntries: TaskHistoryEntry[] = [...(task.history || [])];
        const now = nowIso();
        const addHistory = (field: string, from: unknown, to: unknown) => {
          if (String(from ?? "") === String(to ?? "")) return;
          historyEntries.push({
            at: now,
            by: principal.subject,
            action: "update",
            from: from === undefined || from === null || from === "" ? "—" : String(from),
            to: to === undefined || to === null || to === "" ? "—" : String(to),
            note: field,
          });
        };
        const assignmentEvent = assignment ? {
          at: now, by: principal.subject, action: "assignee" as const,
          from: task.assignee || "Unassigned", to: assignment.assignee,
          note: `DSS plan ${assignment.planId}`, decision: assignment,
        } : null;
        if (assignmentEvent) {
          historyEntries.push(assignmentEvent);
        } else if (assigneeProvided && normalized(nextAssignee) !== normalized(task.assignee)) {
          historyEntries.push({
            at: now,
            by: principal.subject,
            action: "assignee",
            from: task.assignee || "Unassigned",
            to: nextAssignee || "Unassigned",
          });
        }
        if (statusProvided && nextStatus !== task.status) {
          historyEntries.push({
            at: now,
            by: principal.subject,
            action: "status",
            from: task.status,
            to: nextStatus,
          });
        }
        for (const [field, value] of Object.entries(patch)) {
          if (field === "assignee" || field === "status") continue;
          if (field === "source") addHistory(field, task.source && JSON.stringify(task.source), value && JSON.stringify(value));
          else addHistory(field, (task as any)[field], value);
        }
        const nextTask = {
          ...task,
          ...patch,
          updatedAt: now,
          ...(historyEntries.length !== (task.history || []).length
            ? { history: historyEntries.slice(-100) }
            : {}),
        };
        let saved: any;
        try {
          saved = await client.base.updateDocument(COLLECTIONS.projectTasks, task.id, {
            data: nextTask as unknown as Record<string, unknown>,
            ifVersion: version,
          });
        } catch (error) {
          if (error instanceof SynapseOneError && error.status === 409) {
            if (attempt < 2) continue;
            throw apiError(409, "version_conflict", "the task was modified by another request");
          }
          throw error;
        }
        if (assignmentEvent) {
          await auditAssignment(nextTask, assignmentEvent);
          setVersionHeaders(res, saved.version);
        } else if (historyEntries.length !== (task.history || []).length) {
          await recordAudit(client, config, {
            actor: principal.subject,
            tenant: principal.tenantKey,
            action: "project.task.update",
            correlationId: correlationIdOf(req),
            details: {
              taskId: task.id,
              projectId: task.projectId,
              fields: Object.keys(patch),
              fromAssignee: task.assignee,
              toAssignee: nextAssignee !== undefined ? nextAssignee : task.assignee,
              fromStatus: task.status,
              toStatus: nextStatus !== undefined ? nextStatus : task.status,
            },
          });
        }
        res.json({ task: saved.data, ...(assignmentEvent ? { version: saved.version } : {}) });
        return;
      }
    }),
  );

  // AI-assisted operator suggestion: deterministic workload heuristic.
  app.post(
    "/v1/capabilities/tasks/suggest-operator",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const b = (req.body || {}) as Record<string, unknown>;
      const projectId =
        typeof b.projectId === "string" && b.projectId.trim()
          ? b.projectId.trim()
          : undefined;
      const title = typeof b.title === "string" ? b.title.trim().slice(0, 240) : "";
      const estimateHours = estimateHoursValue(b.estimateHours);
      const { items: tasks } = await collectScopedTasks(
        client,
        principal,
        projectId ? { projectId } : {},
      );
      const city = await cityUserRows(client);
      const people = await collectAllScoped<PersonRecord>(
        client,
        COLLECTIONS.people,
        principal,
      );
      type Candidate = { label: string; aliases: string[] };
      const candidates = new Map<string, Candidate>();
      for (const row of city) {
        if (!isAssignableRoleValue(row.role || row.workspaceRole || row.title)) continue;
        if (normalized(row.status || "active") !== "active") continue;
        const key = normalized(row.username || row.email || row.id);
        if (!key) continue;
        candidates.set(key, {
          label: String(row.full_name || row.name || row.username || key),
          aliases: assigneeAliases(row),
        });
      }
      for (const person of people) {
        if (!isAssignableRoleValue(person.title)) continue;
        const personAliases = [person.subject, person.email, person.name, person.id]
          .map(normalized)
          .filter(Boolean);
        // Directory sources overlap: a City row may be keyed by username and
        // the People row by email. Merge every alias into one canonical
        // candidate instead of ranking the same person twice.
        const existing = [...candidates.values()].find((candidate) =>
          candidate.aliases.some((alias) => personAliases.includes(alias)),
        );
        if (existing) {
          existing.aliases = [...new Set([...existing.aliases, ...personAliases])];
          continue;
        }
        const key = normalized(person.email || person.name || person.subject);
        if (!key) continue;
        candidates.set(key, {
          label: person.name || person.email || person.subject,
          aliases: personAliases,
        });
      }
      const load = new Map<string, { active: number; todo: number; doing: number; hours: number; overdue: number }>();
      const ensure = (key: string) => {
        if (!load.has(key)) load.set(key, { active: 0, todo: 0, doing: 0, hours: 0, overdue: 0 });
        return load.get(key)!;
      };
      const now = Date.now();
      for (const task of tasks) {
        const raw = normalized(task.assignee);
        if (!raw) continue;
        let key = raw;
        for (const [candidateKey, candidate] of candidates) {
          if (candidate.aliases.includes(raw)) {
            key = candidateKey;
            break;
          }
        }
        const entry = ensure(key);
        if (task.status === "todo") { entry.active += 1; entry.todo += 1; }
        if (task.status === "doing") { entry.active += 1; entry.doing += 1; }
        if (task.status !== "done") {
          entry.hours += Number(task.estimateHours || 0);
          if (task.endDate && Number.isFinite(Date.parse(task.endDate)) && Date.parse(task.endDate) < now) entry.overdue += 1;
        }
      }
      if (!candidates.size) candidates.set("unassigned", { label: "Unassigned", aliases: [] });
      const requested = normalized(b.assignee);
      const scored = [...candidates.entries()].map(([key, info]) => {
        const stats = load.get(key) || { active: 0, todo: 0, doing: 0, hours: 0, overdue: 0 };
        const projectedHours = stats.hours + (estimateHours || 0);
        const score = stats.active * 10 + projectedHours * 0.5 + stats.overdue * 5 + (key === "unassigned" ? 50 : 0);
        const reason =
          stats.active === 0
            ? "đang rảnh, chưa có việc active"
            : `đang có ${stats.active} việc active (${stats.todo} todo / ${stats.doing} doing), ~${stats.hours}h ước tính${stats.overdue ? `, ${stats.overdue} quá hạn` : ""}`;
        return { assignee: key, label: info.label, score, ...stats, projectedHours, reason };
      });
      scored.sort((a, b2) => a.score - b2.score || a.assignee.localeCompare(b2.assignee));
      const top = scored.filter((item) => item.assignee !== "unassigned" || !requested).slice(0, 5);
      res.json({
        suggestions: top,
        totalCandidates: scored.length,
        context: { title, projectId, estimateHours },
        model: "workload-heuristic-v2",
        note: "AI hỗ trợ: ưu tiên operator/technician ít việc active, ít giờ ước tính (gồm task mới) và không quá hạn. Manager/admin quyết định cuối.",
      });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/dependencies",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const from = requiredString(b.from, "from", 1, 128);
      const to = requiredString(b.to, "to", 1, 128);
      if (from === to)
        throw apiError(
          400,
          "invalid_request",
          "a task cannot depend on itself",
        );
      const tasks = await queryDocuments<ProjectTaskRecord>(
        client,
        COLLECTIONS.projectTasks,
        {
          where: { tenant: principal.tenantKey, projectId: project.id },
          limit: 5000,
        },
      );
      const ids = tasks.items.map((item) => item.data.id);
      if (!ids.includes(from) || !ids.includes(to))
        throw apiError(
          400,
          "invalid_request",
          "from and to must be tasks in this project",
        );
      const existing = await queryDocuments<DependencyRecord>(
        client,
        COLLECTIONS.projectDependencies,
        {
          where: { tenant: principal.tenantKey, projectId: project.id },
          limit: 5000,
        },
      );
      const deps = [...existing.items.map((item) => item.data), { from, to }];
      if (
        hasCycle(
          ids,
          deps.map((d) => ({ from: d.from, to: d.to })),
        )
      ) {
        throw apiError(
          409,
          "dependency_cycle",
          "this dependency would create a cycle",
        );
      }
      const dependency = (await createScoped(
        client,
        COLLECTIONS.projectDependencies,
        principal,
        { projectId: project.id, from, to } as any,
      )) as unknown as DependencyRecord;
      res.status(201).json({ dependency });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/raid",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const item = await createScoped(client, COLLECTIONS.raid, principal, {
        projectId: project.id,
        kind: ["risk", "assumption", "issue", "dependency"].includes(
          String(b.kind),
        )
          ? String(b.kind)
          : "risk",
        title: requiredString(b.title, "title", 1, 240),
        description: optionalString(b.description, "description", 4000),
        severity: ["low", "medium", "high", "critical"].includes(
          String(b.severity),
        )
          ? String(b.severity)
          : "medium",
        status: "open",
      } as any);
      res.status(201).json({ item });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/gates",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const b = (req.body || {}) as Record<string, unknown>;
      const order = Number(b.order);
      if (!Number.isInteger(order) || order < 1)
        throw apiError(
          400,
          "invalid_request",
          "order must be a positive integer",
        );
      const approverRoles = stringArray(b.approverRoles, "approverRoles", 10);
      if (!approverRoles.length) {
        throw apiError(400, "approver_roles_required", "approverRoles must contain at least one configured approver");
      }
      const gate = {
        id: newId(),
        name: requiredString(b.name, "name", 1, 200),
        order,
        approverRoles,
        status: "pending" as const,
      };
      const gates = [...(project.gates || []), gate].sort(
        (a, b2) => a.order - b2.order,
      );
      const updated = await updateScoped(
        client,
        COLLECTIONS.projects,
        project.id,
        principal,
        { gates } as any,
      );
      res.status(201).json({ gate, project: updated });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/gates/:gateId/submit",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { record: project, version } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const gate = project.gates.find((item) => item.id === req.params.gateId);
      if (!gate) throw apiError(404, "gate_not_found", "stage gate not found");
      if (gate.status !== "pending" && gate.status !== "rejected")
        throw apiError(409, "invalid_transition", "gate is not pending");
      const now = nowIso();
      const approval: ApprovalLike = {
        id: newId(),
        tenant: principal.tenantKey,
        title: `Stage gate: ${gate.name}`,
        module: "projects.gate",
        action: "gate.approve",
        entityType: "project",
        entityId: project.id,
        requester: principal.subject,
        approverRoles: gate.approverRoles,
        requiredApprovals: 1,
        status: "pending",
        decisions: [],
        createdAt: now,
        updatedAt: now,
      };
      await client.base.createDocument(COLLECTIONS.approvals, {
        id: approval.id,
        data: approval as unknown as Record<string, unknown>,
      });
      const gates = project.gates.map((item) =>
        item.id === gate.id
          ? { ...item, status: "submitted" as const, approvalId: approval.id }
          : item,
      );
      const updated = await updateScoped(
        client,
        COLLECTIONS.projects,
        project.id,
        principal,
        { gates } as any,
        version,
      );
      res.status(202).json({ project: updated, approval });
    }),
  );

  app.post(
    "/v1/capabilities/projects/:id/gates/:gateId/decide",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { record: project } = await getScoped<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        String(req.params.id),
        principal,
        "project_not_found",
      );
      const gate = project.gates.find((item) => item.id === req.params.gateId);
      if (!gate || !gate.approvalId)
        throw apiError(404, "gate_not_found", "gate has no pending approval");
      const approval = await decideApproval(client, principal, gate.approvalId, req.body || {});
      const decision = req.body.decision;
      const { record: updated } = await getScoped<ProjectRecord>(client, COLLECTIONS.projects, project.id, principal);
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "projects.gate.decide",
        correlationId: correlationIdOf(req),
        details: { projectId: project.id, gateId: gate.id, decision },
      });
      res.json({ project: updated, approval });
    }),
  );

  app.get(
    "/v1/capabilities/project-capacity",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const week = String(req.query.week || "");
      if (week && !/^\d{4}-W\d{2}$/.test(week))
        throw apiError(400, "invalid_request", "week must be YYYY-Www");
      const people = await queryDocuments<PersonRecord>(
        client,
        COLLECTIONS.people,
        { where: { tenant: principal.tenantKey }, limit: 2000 },
      );
      const timesheets = await queryDocuments<TimesheetRecord>(
        client,
        COLLECTIONS.timesheets,
        { where: { tenant: principal.tenantKey }, limit: 5000 },
      );
      const personById = new Map(
        people.items.map((item) => [item.data.id, item.data]),
      );
      const allocation = new Map<
        string,
        {
          personId: string;
          name: string;
          hours: number;
          projects: Record<string, number>;
        }
      >();
      for (const sheet of timesheets.items.map((item) => item.data)) {
        if (sheet.status !== "approved") continue;
        for (const entry of sheet.entries) {
          const key = sheet.personId;
          const current = allocation.get(key) || {
            personId: key,
            name: personById.get(key)?.name || key,
            hours: 0,
            projects: {},
          };
          current.hours += entry.hours;
          if (entry.projectId)
            current.projects[entry.projectId] =
              (current.projects[entry.projectId] || 0) + entry.hours;
          allocation.set(key, current);
        }
      }
      const items = [...allocation.values()].map((row) => ({
        ...row,
        overAllocated: row.hours > 40,
      }));
      res.json({
        week: week || "all",
        items,
        overAllocated: items.filter((i) => i.overAllocated).length,
      });
    }),
  );

  // ============ Common workspace overview + demo seed ============
  // Single-call dashboard for the Common workspace: task completion and an
  // automation breakdown across processes, approvals and OCR.
  app.get(
    "/v1/capabilities/workspace-overview",
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const tenant = principal.tenantKey;
      const pct = (done: number, total: number) =>
        total > 0 ? Math.round((done / total) * 1000) / 10 : 0;
      const tasks = await collectScopedTasks(client, principal);
      const taskRows = tasks.items;
      const doneTasks = taskRows.filter((task) => task.status === "done").length;
      const identities = new Set(
        [principal.subject, principal.userId, principal.email, principal.username]
          .filter((value): value is string => typeof value === "string" && Boolean(value))
          .map(normalized),
      );
      const mineTasks = taskRows.filter(
        (task) =>
          identities.has((task.assignee || "").toLowerCase()) ||
          identities.has(String(task.createdBy || "").toLowerCase()),
      ).length;
      const projects = await queryDocuments<ProjectRecord>(
        client,
        COLLECTIONS.projects,
        { where: { tenant }, limit: 1000 },
      );
      const instances = await queryDocuments<ProcessInstanceRecord>(
        client,
        COLLECTIONS.processInstances,
        { where: { tenant }, limit: 1000 },
      );
      const instanceRows = instances.items.map((item) => item.data);
      const completedInstances = instanceRows.filter(
        (item) => item.status === "completed",
      ).length;
      const approvals = await queryDocuments<{
        status: string;
        requester: string;
      }>(client, COLLECTIONS.approvals, {
        where: { tenant },
        limit: 1000,
      });
      const approvalRows = approvals.items.map((item) => item.data);
      const decidedApprovals = approvalRows.filter((item) =>
        ["approved", "rejected", "cancelled"].includes(item.status),
      ).length;
      const ocr = await queryDocuments<{
        status: string;
        fields?: Array<{ status: string }>;
      }>(client, COLLECTIONS.ocrJobs, { where: { tenant }, limit: 500 });
      const ocrRows = ocr.items.map((item) => item.data);
      const ocrAutoFields = ocrRows.flatMap((job) => job.fields || []).filter(
        (field) => field.status === "auto" || field.status === "approved",
      ).length;
      const ocrFields = ocrRows.flatMap((job) => job.fields || []).length;
      const inbox = await queryDocuments<{ status: string }>(
        client,
        COLLECTIONS.inbox,
        { where: { tenant, recipient: principal.subject }, limit: 500 },
      ).catch(() => ({ items: [] as Array<{ data: { status: string } }> }));
      const inboxRows = (inbox as any).items.map((item: any) => item.data);
      const [pagesOverview, filesOverview] = await Promise.all([
        queryDocuments<{ id: string }>(client, COLLECTIONS.pages, { where: { tenant }, limit: 1000 })
          .catch(() => ({ items: [] as Array<{ data: { id: string } }> })),
        queryDocuments<{ id: string; deletedAt?: string; immutable?: boolean }>(client, COLLECTIONS.files, { where: { tenant }, limit: 1000 })
          .catch(() => ({ items: [] as Array<{ data: { id: string; deletedAt?: string; immutable?: boolean } }> })),
      ]);
      const activeFiles = filesOverview.items.map((item) => item.data).filter((f) => !f.deletedAt);
      const wormLocked = activeFiles.filter((f) => Boolean(f.immutable)).length;
      const taskCompletion = pct(doneTasks, taskRows.length);
      const processCompletion = pct(completedInstances, instanceRows.length);
      const approvalThroughput = pct(decidedApprovals, approvalRows.length);
      const ocrAuto = pct(ocrAutoFields, ocrFields);
      const automationNumerator = completedInstances + ocrAutoFields;
      const automationDenominator = instanceRows.length + ocrFields;
      res.setHeader("cache-control", "no-store");
      res.json({
        product: (principal as any).workspaceApp || null,
        tenant,
        tasks: {
          total: taskRows.length,
          todo: taskRows.filter((task) => task.status === "todo").length,
          doing: taskRows.filter((task) => task.status === "doing").length,
          done: doneTasks,
          mine: mineTasks,
          completionPct: taskCompletion,
        },
        projects: { total: projects.total },
        processes: {
          instances: instanceRows.length,
          running: instanceRows.filter((item) => item.status === "running")
            .length,
          completed: completedInstances,
          completionPct: processCompletion,
        },
        approvals: {
          total: approvalRows.length,
          pending: approvalRows.filter((item) => item.status === "pending")
            .length,
          decided: decidedApprovals,
          throughputPct: approvalThroughput,
        },
        ocr: {
          jobs: ocrRows.length,
          fields: ocrFields,
          autoFields: ocrAutoFields,
          autoPct: ocrAuto,
        },
        inbox: {
          total: inboxRows.length,
          unread: inboxRows.filter((item: any) => item.status === "unread")
            .length,
        },
        knowledge: {
          wikiPages: pagesOverview.items.length,
          files: activeFiles.length,
          wormLocked,
        },
        automation: {
          taskCompletionPct: taskCompletion,
          processCompletionPct: processCompletion,
          approvalThroughputPct: approvalThroughput,
          ocrAutoPct: ocrAuto,
          overallPct: pct(automationNumerator, automationDenominator),
        },
      });
    }),
  );

  // Idempotent demo seed for the Common workspace (city/sos app tenant).
  // Creates projects, tasks, wiki spaces/pages, a form, a process and approvals
  // when the tenant is empty; use { force: true } to top up again.
  app.post(
    "/v1/capabilities/workspace-overview/seed",
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const body = (req.body || {}) as Record<string, unknown>;
      const force = body.force === true;
      const isManager =
        isTenantAdmin(principal) || principal.scopes.includes("synapsedx:manager");
      if (!isManager) {
        throw apiError(403, "forbidden", "this action requires an app manager");
      }
      const me = principal.subject;
      const today = new Date().toISOString().slice(0, 10);
      const in30 = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
      const in60 = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
      const projectSeeds = [
        {
          name: "Bảo trì đường bộ Q4",
          program: "Hạ tầng đô thị",
          startDate: today,
          endDate: in60,
          budget: 850_000_000,
        },
        {
          name: "Nâng cấp thoát nước khu trung tâm",
          program: "Chống ngập",
          startDate: today,
          endDate: in30,
          budget: 1_200_000_000,
        },
        {
          name: "Triển khai đèn đường thông minh",
          program: "Chiếu sáng",
          startDate: today,
          endDate: in60,
          budget: 640_000_000,
        },
      ];
      const [existingTasks, existingProjects] = await Promise.all([
        collectAllScoped<ProjectTaskRecord>(client, COLLECTIONS.projectTasks, principal),
        collectAllScoped<ProjectRecord>(client, COLLECTIONS.projects, principal),
      ]);
      const seedProjectNames = new Set(projectSeeds.map((seed) => seed.name));
      const existingSeedProjects = existingProjects.filter((project) =>
        seedProjectNames.has(String(project.name)),
      );
      if (existingTasks.length > 0 && existingSeedProjects.length === 0) {
        // Never mix demo records into a tenant that already has real tasks.
        res.json({
          ok: true,
          seeded: false,
          reason: force
            ? "tenant already has tasks; duplicate seed refused"
            : "tenant already has tasks",
        });
        return;
      }

      let createdProjects = 0;
      let reusedProjects = 0;
      const projects: ProjectRecord[] = [];
      for (const seed of projectSeeds) {
        const existing = existingProjects.find((project) => project.name === seed.name);
        if (existing) {
          projects.push(existing as unknown as ProjectRecord);
          reusedProjects += 1;
          continue;
        }
        projects.push(
          (await createScoped(client, COLLECTIONS.projects, principal, {
            ...seed,
            stage: 1,
            gates: [],
          } as any)) as unknown as ProjectRecord,
        );
        createdProjects += 1;
      }
      const taskSeeds: Array<{
        project: number;
        title: string;
        status: "todo" | "doing" | "done";
        assignee?: string;
        estimateHours?: number;
        startDate?: string;
        endDate?: string;
      }> = [
        { project: 0, title: "Khảo sát mặt đường Nguyễn Văn Linh", status: "done", assignee: "technician1", estimateHours: 8, startDate: today, endDate: today },
        { project: 0, title: "Vá ổ gà tuyến Hải Châu – Thanh Khê", status: "doing", assignee: "technician2", estimateHours: 12, startDate: today, endDate: in30 },
        { project: 0, title: "Sơn lại vạch kẻ đường ngã tư chính", status: "todo", assignee: "technician3", estimateHours: 6, startDate: today, endDate: in30 },
        { project: 0, title: "Kiểm tra hệ thống biển báo", status: "todo", assignee: "technician4", estimateHours: 4, startDate: today, endDate: in30 },
        { project: 0, title: "Nghiệm thu đoạn đường mẫu", status: "done", assignee: "technician5", estimateHours: 3, startDate: today, endDate: today },
        { project: 1, title: "Nạo vét cống tuyến Bạch Đằng", status: "doing", assignee: "technician6", estimateHours: 16, startDate: today, endDate: in30 },
        { project: 1, title: "Lắp đặt máy bơm chống ngập", status: "todo", assignee: "technician1", estimateHours: 20, startDate: today, endDate: in60 },
        { project: 1, title: "Kiểm tra trạm bơm dự phòng", status: "todo", assignee: "technician2", estimateHours: 5, startDate: today, endDate: in30 },
        { project: 1, title: "Báo cáo hiện trạng ngập sau mưa", status: "done", assignee: "technician3", estimateHours: 2, startDate: today, endDate: today },
        { project: 2, title: "Khảo sát vị trí trụ đèn mới", status: "doing", assignee: "technician4", estimateHours: 10, startDate: today, endDate: in30 },
        { project: 2, title: "Lắp đèn LED tiết kiệm điện", status: "todo", assignee: "technician5", estimateHours: 14, startDate: today, endDate: in60 },
        { project: 2, title: "Kết nối cảm biến ánh sáng", status: "todo", assignee: "technician6", estimateHours: 8, startDate: today, endDate: in60 },
        { project: 2, title: "Chạy thử tự động bật/tắt theo giờ", status: "done", assignee: "technician1", estimateHours: 6, startDate: today, endDate: today },
      ];
      const assignable = await assignableAliasSet(client, principal);
      let createdTasks = 0;
      for (const seed of taskSeeds) {
        const project = projects[seed.project];
        if (existingTasks.some((task) => task.projectId === project.id && task.title === seed.title)) {
          continue;
        }
        const assignee =
          seed.assignee && assignable.has(normalized(seed.assignee))
            ? seed.assignee
            : undefined;
        await createScoped(client, COLLECTIONS.projectTasks, principal, {
          projectId: project.id,
          title: seed.title,
          status: seed.status,
          ...(assignee ? { assignee } : {}),
          ...(seed.estimateHours ? { estimateHours: seed.estimateHours } : {}),
          ...(seed.startDate ? { startDate: seed.startDate } : {}),
          ...(seed.endDate ? { endDate: seed.endDate } : {}),
          history: [
            { at: nowIso(), by: principal.subject, action: "create", to: seed.status, note: `assignee=${assignee || "Unassigned"}` },
          ],
        } as any);
        createdTasks += 1;
      }
      // Wiki spaces + pages (section=workspace needs visible data).
      const [existingSpaces, existingPages] = await Promise.all([
        collectAllScoped<any>(client, COLLECTIONS.workspaces, principal),
        collectAllScoped<any>(client, COLLECTIONS.pages, principal),
      ]);
      const spaceIds: string[] = [];
      let createdSpaces = 0;
      for (const space of [
        { name: "Sổ tay vận hành đô thị", para: "areas", visibility: "team" },
        { name: "Quy trình ứng trực mưa bão", para: "projects", visibility: "team" },
      ] as const) {
        const existing = existingSpaces.find((row) => row.name === space.name);
        if (existing) {
          spaceIds.push(String(existing.id));
          continue;
        }
        const created = await createScoped(client, COLLECTIONS.workspaces, principal, {
          ...space,
          owner: me,
          members: [],
        } as any);
        spaceIds.push((created as any).id);
        createdSpaces += 1;
      }
      const pageSeeds = [
        { space: 0, title: "Quy trình kiểm tra mặt đường", markdown: "# Kiểm tra mặt đường\n- Khảo sát\n- Chụp ảnh\n- Ghi nhận vị trí", tags: ["van-hanh"] },
        { space: 0, title: "Danh mục thiết bị bảo trì", markdown: "# Thiết bị\n- Máy lu\n- Xe quét đường\n- Biển báo di động", tags: ["thiet-bi"] },
        { space: 1, title: "Kịch bản trực bão cấp 2", markdown: "# Trực bão\n1. Phân ca\n2. Kiểm tra máy bơm\n3. Báo cáo 2h/lần", tags: ["ung-pho"] },
        { space: 1, title: "Mẫu biên bản nghiệm thu", markdown: "# Nghiệm thu\n- Hạng mục\n- Kết quả\n- Ký xác nhận", tags: ["mau-bieu"] },
      ];
      let createdPages = 0;
      for (const seed of pageSeeds) {
        const workspaceId = spaceIds[seed.space];
        if (existingPages.some((page) => page.workspaceId === workspaceId && page.title === seed.title)) {
          continue;
        }
        const isAreaSpace = seed.space === 0;
        await createScoped(client, COLLECTIONS.pages, principal, {
          workspaceId,
          title: seed.title,
          markdown: seed.markdown,
          folder: isAreaSpace ? "areas" : "projects",
          paraNodeId: isAreaSpace ? "area:app:core" : `proj:${projects[0].id}`,
          tags: seed.tags,
          versions: [],
          attachments: [],
        } as any);
        createdPages += 1;
      }
      // One published process with a running instance for automation stats.
      let createdProcesses = 0;
      try {
        const [existingProcesses, existingInstances] = await Promise.all([
          collectAllScoped<any>(client, COLLECTIONS.processes, principal),
          collectAllScoped<any>(client, COLLECTIONS.processInstances, principal),
        ]);
        let process = existingProcesses.find((row) => row.name === "Tiếp nhận sự cố hạ tầng");
        if (!process) {
          process = (await createScoped(client, COLLECTIONS.processes, principal, {
            name: "Tiếp nhận sự cố hạ tầng",
            version: 1,
            published: true,
            nodes: [
              { id: "start", type: "start" },
              { id: "review", type: "userTask" },
              { id: "end", type: "end" },
            ],
            connections: { start: { main: [[{ node: "review" }]] }, review: { main: [[{ node: "end" }]] } },
            versions: [],
          } as any)) as unknown as { id: string };
          createdProcesses += 1;
        }
        const hasInstance = existingInstances.some(
          (instance) => instance.processId === process!.id && instance.status === "running",
        );
        if (!hasInstance) {
          await createScoped(client, COLLECTIONS.processInstances, principal, {
            processId: process.id,
            processVersion: 1,
            status: "running",
            currentNode: "review",
            input: { channel: "demo-seed" },
            history: [{ node: "start", at: nowIso(), by: me, action: "start" }],
            assignee: me,
          } as any);
        }
      } catch {
        createdProcesses = 0;
      }
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: principal.tenantKey,
        action: "workspace.demo.seed",
        correlationId: correlationIdOf(req),
        details: {
          forced: force,
          projects: projects.length,
          createdProjects,
          reusedProjects,
          tasks: createdTasks,
          spaces: createdSpaces,
          pages: createdPages,
          processes: createdProcesses,
        },
      });
      res.status(201).json({
        ok: true,
        seeded: createdProjects + createdTasks + createdSpaces + createdPages + createdProcesses > 0,
        idempotent: true,
        projects: projects.map((project) => ({ id: project.id, name: project.name })),
        tasks: createdTasks,
        createdProjects,
        reusedProjects,
        spaces: createdSpaces,
        pages: createdPages,
        processes: createdProcesses,
      });
    }),
  );
}
