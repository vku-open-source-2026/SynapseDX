// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Org-internal Common Workspace Chat & Inbox backed by Tier-1 SynapseBase and
 * real-time SynapseStream via @synapseone/sdk.
 *
 * Includes:
 * - Org member directory, 1-1 DMs, group rooms, and 1-click SOS Campaign War-Rooms
 * - Live SynapseDX link & resource table unfurling (SOS allocated resources, SOS tasks, datasets)
 * - @mention tagging with Inbox fan-out, emoji reactions, file shares, and custom tables
 * - Cursor-based SynapseStream pull (`/chat/events`) and unbuffered SSE (`/chat/stream`)
 */
import { createHash } from 'node:crypto';
import { Express, Request, Response } from 'express';
import { SynapseOneClient, SynapseOneError } from '@synapseone/sdk';
import { assertWriteScope, CallerPrincipal, isAdmin, isTenantAdmin } from '../auth';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { parsePagination, stringParam } from '../pagination';
import {
  COLLECTIONS,
  CapabilityRecord,
  DatasetRecord,
  correlationIdOf,
  getDocumentOrNull,
  isConflict,
  isNotFound,
  queryDocuments,
  recordAudit,
  serviceClient,
} from '../platform';
import { loadDataset } from '../publication';
import { authenticatedReadContext, canReadRecords, writeContext } from './shared';
import { newId, nowIso, optionalString, requiredString, stringArray } from './module-helpers';

export type ChatRoomKind = 'dm' | 'group' | 'topic' | 'campaign' | 'sos_campaign';
export type SharedResourceKind =
  | 'file'
  | 'link'
  | 'synapse_link'
  | 'table'
  | 'resource_table'
  | 'task_table'
  | 'sos_resources'
  | 'sos_tasks'
  | 'dataset_table';

export interface ChatSharedResource {
  id: string;
  kind: SharedResourceKind;
  title: string;
  description?: string;
  url?: string;
  href?: string;
  fileId?: string;
  filename?: string;
  contentType?: string;
  size?: number;
  datasetSlug?: string;
  emergencyEventId?: string;
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  pinnedBy: string;
  pinnedAt: string;
}

export interface ChatMemberInfo {
  subject: string;
  email?: string;
  username?: string;
  displayName?: string;
  roles?: string[];
}

export interface ChatRoomRecord {
  id: string;
  orgKey: string;
  tenant: string;
  kind: ChatRoomKind;
  name: string;
  description?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  memberSubjects: string[];
  memberProfiles?: Record<string, ChatMemberInfo>;
  dmKey?: string;
  emergencyEventId?: string;
  eventCode?: string;
  eopId?: string;
  sharedResources: ChatSharedResource[];
  lastMessageAt?: string;
  lastMessagePreview?: string;
  lastReadAtByUser: Record<string, string>;
}

export interface ChatAttachment {
  id: string;
  kind: SharedResourceKind;
  title: string;
  url?: string;
  href?: string;
  fileId?: string;
  filename?: string;
  contentType?: string;
  size?: number;
  datasetSlug?: string;
  emergencyEventId?: string;
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
}

export interface ChatMessageRecord {
  id: string;
  roomId: string;
  orgKey: string;
  tenant: string;
  senderSubject: string;
  senderEmail?: string;
  senderName: string;
  createdAt: string;
  updatedAt: string;
  body: string;
  mentions: string[];
  replyToId?: string;
  replyPreview?: { senderName: string; body: string };
  attachments: ChatAttachment[];
  reactions: Record<string, string[]>;
  streamEventId?: string;
}

const ALLOWED_REACTIONS = new Set(['👍', '✅', '🚨', '👀', '🙏', '❤️']);
const MAX_CHAT_STREAMS = 80;
const ensuredChatCollections = new Set<string>();
const ensuredStreamTopics = new Set<string>();
let activeChatSseCount = 0;

function orgKeyOf(principal: CallerPrincipal): string {
  return String(principal.org || principal.sourceTenantKey || principal.tenantKey || 'default').trim();
}

export function chatStreamTopicForOrg(orgKey: string): string {
  const hash = createHash('sha256').update(orgKey).digest('hex').slice(0, 16);
  return `synapsedx-chat-${hash}`;
}

async function ensureChatCollectionsExist(client: SynapseOneClient): Promise<void> {
  for (const name of [COLLECTIONS.chatRooms, COLLECTIONS.chatMessages, COLLECTIONS.inbox]) {
    if (ensuredChatCollections.has(name)) continue;
    try {
      await client.base.getCollection(name);
      ensuredChatCollections.add(name);
    } catch (err) {
      if (!isNotFound(err)) throw err;
      try {
        await client.base.createCollection({ name, description: `SynapseDX chat ${name}` });
        ensuredChatCollections.add(name);
      } catch (createErr) {
        if (isConflict(createErr)) ensuredChatCollections.add(name);
        else throw createErr;
      }
    }
  }
}

async function ensureChatStreamTopic(client: SynapseOneClient, topic: string): Promise<void> {
  if (ensuredStreamTopics.has(topic)) return;
  try {
    await client.stream.createTopic(topic, { maxLen: 5000 });
    ensuredStreamTopics.add(topic);
  } catch (err) {
    if (err instanceof SynapseOneError && (err.status === 409 || err.status === 400)) {
      ensuredStreamTopics.add(topic);
      return;
    }
    // Never hard-fail chat creation if Tier-1 stream hiccups; later publishes will retry.
  }
}

async function getStreamCursor(client: SynapseOneClient, topic: string): Promise<string | null> {
  try {
    const stats = await client.stream.topicStats(topic);
    const lastId = stats?.stats?.lastId ?? stats?.stats?.last_id;
    return lastId ? String(lastId) : null;
  } catch (err) {
    if (err instanceof SynapseOneError && err.status === 404) return null;
    return null;
  }
}

async function publishChatStreamEvent(
  client: SynapseOneClient,
  orgKey: string,
  roomId: string,
  type: string,
  payload: Record<string, unknown>,
): Promise<{ topic: string; eventId?: string }> {
  const topic = chatStreamTopicForOrg(orgKey);
  await ensureChatStreamTopic(client, topic);
  try {
    const res = await client.stream.publish(
      topic,
      { type, orgKey, roomId, at: nowIso(), ...payload },
      { key: roomId },
    );
    return { topic, ...(res?.event?.id ? { eventId: String(res.event.id) } : {}) };
  } catch {
    return { topic };
  }
}

function callerProfileOf(principal: CallerPrincipal): ChatMemberInfo {
  const subject = String(principal.userId || principal.subject);
  const email = principal.email || (subject.includes('@') ? subject : undefined);
  const displayName =
    (email ? email.split('@')[0] : '') || subject;
  return { subject, ...(email ? { email } : {}), ...(principal.username ? { username: principal.username } : {}), displayName };
}

function isUuidLike(value?: string): boolean {
  return Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim()));
}

function mergeMemberProfile(
  map: Map<string, ChatMemberInfo>,
  candidate: Partial<ChatMemberInfo>,
): void {
  const subject = String(candidate.subject || candidate.email || '').trim();
  if (!subject) return;
  const prev = map.get(subject);
  const email = candidate.email || prev?.email || (subject.includes('@') ? subject : undefined);
  const username = candidate.username || prev?.username;
  const cleanCandidate =
    candidate.displayName && !isUuidLike(candidate.displayName) ? candidate.displayName.trim() : undefined;
  const cleanPrev = prev?.displayName && !isUuidLike(prev.displayName) ? prev.displayName.trim() : undefined;
  const displayName =
    cleanCandidate || cleanPrev || (email ? email.split('@')[0] : subject);
  const roles = Array.from(new Set([...(prev?.roles || []), ...(candidate.roles || [])]));
  map.set(subject, {
    subject,
    ...(email ? { email } : {}),
    ...(username ? { username } : {}),
    ...(displayName ? { displayName } : {}),
    ...(roles.length ? { roles } : {}),
  });
}

export async function resolveOrgDirectory(
  config: ServiceConfig,
  client: SynapseOneClient,
  principal: CallerPrincipal,
  callerCredential: any,
): Promise<ChatMemberInfo[]> {
  const orgKey = orgKeyOf(principal);
  const bySubject = new Map<string, ChatMemberInfo>();
  mergeMemberProfile(bySubject, callerProfileOf(principal));

  const [peopleRes, membersRes] = await Promise.all([
    queryDocuments<any>(client, COLLECTIONS.people, { limit: 500 }).catch(() => ({ items: [] })),
    queryDocuments<any>(client, COLLECTIONS.workspaceMembers, { limit: 500 }).catch(() => ({ items: [] })),
  ]);

  for (const doc of peopleRes.items) {
    const d = doc.data || {};
    const tenant = String(d.tenant || '');
    if (tenant !== orgKey && !tenant.startsWith(`${orgKey}:`)) continue;
    mergeMemberProfile(bySubject, {
      subject: String(d.subject || d.userId || d.email || d.id || ''),
      email: d.email ? String(d.email) : undefined,
      username: d.username ? String(d.username) : undefined,
      displayName: d.displayName || d.name ? String(d.displayName || d.name) : undefined,
      roles: d.role ? [String(d.role)] : [],
    });
  }

  for (const doc of membersRes.items) {
    const d = doc.data || {};
    if (String(d.organization || d.org || d.tenant || '') !== orgKey) continue;
    mergeMemberProfile(bySubject, {
      subject: String(d.subject || d.userId || ''),
      email: d.email ? String(d.email) : undefined,
      username: d.username ? String(d.username) : undefined,
      displayName: d.displayName ? String(d.displayName) : undefined,
      roles: Array.isArray(d.roles) ? d.roles.map(String) : [],
    });
  }

  if (principal.org) {
    const iamSources: SynapseOneClient[] = [client];
    if (callerCredential?.kind === 'bearer' && callerCredential.value) {
      iamSources.unshift(new SynapseOneClient({ baseUrl: config.tier1BaseUrl, token: callerCredential.value, timeoutMs: config.requestTimeoutMs }));
    }
    for (const iamClient of iamSources) {
      try {
        const users: any = await iamClient.iam.listUsers(principal.org);
        const list = Array.isArray(users) ? users : (users?.items || users?.users || []);
        for (const u of list) {
          mergeMemberProfile(bySubject, {
            subject: String(u.id || u.userId || u.subject || u.email || ''),
            email: u.email ? String(u.email) : undefined,
            username: u.username ? String(u.username) : undefined,
            displayName: u.displayName || u.name ? String(u.displayName || u.name) : undefined,
            roles: Array.isArray(u.roles) ? u.roles.map(String) : [],
          });
        }
        if (list.length > 0) break;
      } catch {
        // Non-admin tokens may be denied IAM listUsers; fall back cleanly to People + WorkspaceMembers.
      }
    }
  }

  return [...bySubject.values()].sort((a, b) =>
    (a.displayName || a.email || a.subject).localeCompare(b.displayName || b.email || b.subject),
  );
}

export function findChatMember(directory: ChatMemberInfo[], identity: string): ChatMemberInfo {
  const handle = identity.trim().replace(/^@/, '').toLowerCase();
  const bySubject = directory.find(member => member.subject === identity);
  if (bySubject) return bySubject;
  const exact = directory.filter(member =>
    [member.username, member.email].some(value => value?.toLowerCase() === handle));
  const matches = exact.length ? exact : directory.filter(member => member.email?.split('@')[0]?.toLowerCase() === handle);
  if (matches.length !== 1) throw apiError(400, matches.length ? 'ambiguous_username' : 'username_not_found',
    matches.length ? 'username matches multiple people; use the full email' : 'username was not found in this organization');
  return matches[0];
}

export async function ensureApprovedSosRoom(
  client: SynapseOneClient, principal: CallerPrincipal,
  input: { eventId: string; title: string; eventCode?: string; planId: string; planTitle: string; planSummary: string; members: ChatMemberInfo[];
    assignments: { task: string; priority: string; resource: string; resourceId: string | null; coordinator: string }[] },
): Promise<ChatRoomRecord> {
  await ensureChatCollectionsExist(client);
  const orgKey = orgKeyOf(principal);
  const id = 'sos-eop-' + createHash('sha256').update(orgKey + '\0' + input.planId).digest('hex').slice(0, 32);
  const prior = await getDocumentOrNull<ChatRoomRecord>(client, COLLECTIONS.chatRooms, id);
  if (prior) return prior.data;
  const actor = callerProfileOf(principal);
  const memberProfiles = Object.fromEntries([actor, ...input.members].map(profile => [profile.subject, profile]));
  const now = nowIso();
  const href = '/workspace?product=sos&page=sos-eop-console&resource=eop&widget=eop-table&record=' + encodeURIComponent(input.planId);
  const columns = ['Nhiệm vụ', 'Ưu tiên', 'Đầu mối', 'Nguồn lực đề xuất'];
  const rows = input.assignments.map(row => ({ 'Nhiệm vụ': row.task, 'Ưu tiên': row.priority,
    'Đầu mối': row.coordinator, 'Nguồn lực đề xuất': row.resource }));
  const links: ChatSharedResource[] = [
    { id: 'plan', kind: 'synapse_link', title: input.planTitle, description: input.planSummary,
      href, url: href, pinnedBy: actor.subject, pinnedAt: now },
    { id: 'tasks', kind: 'sos_tasks', title: 'Nhiệm vụ và phân bổ nguồn lực', emergencyEventId: input.eventId,
      href: '/workspace?product=sos&section=multitask&dataset=sos-dispatch-orders', columns, rows,
      pinnedBy: actor.subject, pinnedAt: now },
    { id: 'allocation', kind: 'resource_table', title: 'Phương án phân bổ đã duyệt',
      columns, rows, pinnedBy: actor.subject, pinnedAt: now },
    { id: 'resources', kind: 'sos_resources', title: 'Nguồn lực đề xuất đã duyệt', emergencyEventId: input.eventId,
      href: '/workspace?product=sos&page=sos-resource-registry', columns,
      rows: rows.filter((_, index) => input.assignments[index].resourceId !== null),
      pinnedBy: actor.subject, pinnedAt: now },
  ];
  const room: ChatRoomRecord = { id, orgKey, tenant: orgKey, kind: 'sos_campaign',
    name: ('SOS · ' + input.title).slice(0, 140), createdBy: actor.subject, createdAt: now, updatedAt: now,
    memberSubjects: Object.keys(memberProfiles), memberProfiles, emergencyEventId: input.eventId,
    eventCode: input.eventCode, eopId: input.planId, sharedResources: links, lastReadAtByUser: { [actor.subject]: now },
  };
  try {
    await client.base.createDocument(COLLECTIONS.chatRooms, { id, data: room as unknown as Record<string, unknown> });
  } catch (error) {
    if (!isConflict(error)) throw error;
    const existing = await getDocumentOrNull<ChatRoomRecord>(client, COLLECTIONS.chatRooms, id);
    if (!existing || existing.data.orgKey !== orgKey || existing.data.eopId !== input.planId) throw error;
    return existing.data;
  }
  await publishChatStreamEvent(client, orgKey, id, 'chat.room_created', { room });
  return room;
}

function isRoomMember(room: ChatRoomRecord, principal: CallerPrincipal): boolean {
  if (isAdmin(principal) || isTenantAdmin(principal)) return true;
  const sub = String(principal.userId || principal.subject);
  const email = principal.email ? String(principal.email).toLowerCase() : '';
  return room.memberSubjects.some((m) => m === sub || (email && m.toLowerCase() === email));
}

async function loadChatRoom(
  client: SynapseOneClient,
  roomId: string,
  principal: CallerPrincipal,
): Promise<{ room: ChatRoomRecord; version: number }> {
  await ensureChatCollectionsExist(client);
  const doc = await getDocumentOrNull<ChatRoomRecord>(client, COLLECTIONS.chatRooms, roomId);
  const orgKey = orgKeyOf(principal);
  if (!doc || doc.data.orgKey !== orgKey) {
    throw apiError(404, 'not_found', 'chat room not found');
  }
  if (!isRoomMember(doc.data, principal)) {
    throw apiError(403, 'forbidden', 'you are not a member of this conversation');
  }
  return { room: doc.data, version: doc.version };
}

async function computeUnreadForRooms(
  client: SynapseOneClient,
  orgKey: string,
  rooms: ChatRoomRecord[],
  subject: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!rooms.length) return counts;
  const { items } = await queryDocuments<ChatMessageRecord>(client, COLLECTIONS.chatMessages, {
    where: { orgKey },
    orderBy: { field: 'createdAt', direction: 'desc' },
    limit: 500,
  });
  for (const room of rooms) counts.set(room.id, 0);
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  for (const doc of items) {
    const msg = doc.data;
    const room = roomMap.get(msg.roomId);
    if (!room || msg.senderSubject === subject) continue;
    const lastRead = room.lastReadAtByUser?.[subject] || '';
    if (!lastRead || msg.createdAt > lastRead) {
      counts.set(room.id, (counts.get(room.id) || 0) + 1);
    }
  }
  return counts;
}

function sanitizeAttachment(raw: any): ChatAttachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = String(raw.kind || 'link') as SharedResourceKind;
  if (!['file', 'link', 'synapse_link', 'table', 'sos_resources', 'sos_tasks', 'dataset_table'].includes(kind)) {
    return null;
  }
  const title = optionalString(raw.title, 'attachment.title', 240) || 'Shared item';
  const id = optionalString(raw.id, 'attachment.id', 120) || newId();
  const url = optionalString(raw.url, 'attachment.url', 1000);
  const href = optionalString(raw.href, 'attachment.href', 1000);
  const fileId = optionalString(raw.fileId, 'attachment.fileId', 128);
  const filename = optionalString(raw.filename, 'attachment.filename', 255);
  const contentType = optionalString(raw.contentType, 'attachment.contentType', 128);
  const size = raw.size !== undefined ? Math.max(0, Number(raw.size) || 0) : undefined;
  const datasetSlug = optionalString(raw.datasetSlug, 'attachment.datasetSlug', 120);
  const emergencyEventId = optionalString(raw.emergencyEventId, 'attachment.emergencyEventId', 128);
  const columns = Array.isArray(raw.columns)
    ? raw.columns.slice(0, 12).map((c: unknown) => String(c).slice(0, 80))
    : undefined;
  const rows = Array.isArray(raw.rows)
    ? raw.rows.slice(0, 30).map((r: any) => (r && typeof r === 'object' ? r : {}))
    : undefined;
  return {
    id,
    kind,
    title,
    ...(url ? { url } : {}),
    ...(href ? { href } : {}),
    ...(fileId ? { fileId } : {}),
    ...(filename ? { filename } : {}),
    ...(contentType ? { contentType } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(datasetSlug ? { datasetSlug } : {}),
    ...(emergencyEventId ? { emergencyEventId } : {}),
    ...(columns ? { columns } : {}),
    ...(rows ? { rows } : {}),
  };
}

function extractMentionsFromBody(body: string, directory: ChatMemberInfo[]): string[] {
  const hits = new Set<string>();
  const regex = /@([A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?)/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(body)) !== null) {
    const token = m[1].toLowerCase();
    const matched = directory.find(
      (u) =>
        u.subject.toLowerCase() === token ||
        (u.email || '').toLowerCase() === token ||
        (u.displayName || '').toLowerCase() === token ||
        ((u.email || '').split('@')[0] || '').toLowerCase() === token,
    );
    if (matched) hits.add(matched.subject);
  }
  return [...hits];
}

const PAGE_TO_DATASET: Record<string, { datasetSlug: string; title: string; href: string }> = {
  'sos-eop-console': {
    datasetSlug: 'sos-eop-plans',
    title: 'Kế hoạch EOP · Emergency Operations Plans',
    href: '/workspace?product=sos&page=sos-eop-console',
  },
  'sos-dispatch-board': {
    datasetSlug: 'sos-dispatch-orders',
    title: 'Lệnh điều phối · SOS Dispatch Board',
    href: '/workspace?product=sos&page=sos-dispatch-board',
  },
  'sos-resource-registry': {
    datasetSlug: 'sos-resource-units',
    title: 'Kho nguồn lực & điểm trú ẩn · SOS Resource Registry',
    href: '/workspace?product=sos&page=sos-resource-registry',
  },
  'sos-sitrep-desk': {
    datasetSlug: 'sos-sitreps',
    title: 'Báo cáo tình hình · SOS SITREP Desk',
    href: '/workspace?product=sos&page=sos-sitrep-desk',
  },
  'sos-event-command': {
    datasetSlug: 'sos-emergency-events',
    title: 'Sự kiện khẩn cấp · SOS Event Command',
    href: '/workspace?product=sos&page=sos-event-command',
  },
  'city-incident-desk': {
    datasetSlug: 'city-incidents',
    title: 'Hàng đợi sự cố · City Incident Desk',
    href: '/workspace?product=city&page=city-incident-desk',
  },
  'city-maintenance-workshop': {
    datasetSlug: 'city-maintenance',
    title: 'Xưởng bảo trì · Maintenance Work Orders',
    href: '/workspace?product=city&page=city-maintenance-workshop',
  },
  'city-asset-registry': {
    datasetSlug: 'city-assets',
    title: 'Hồ sơ tài sản đô thị · City Asset Registry',
    href: '/workspace?product=city&page=city-asset-registry',
  },
  'city-operations-overview': {
    datasetSlug: 'city-incidents',
    title: 'Trung tâm điều hành · City Incident Queue',
    href: '/workspace?product=city',
  },
};

async function readSafeDatasetRows(
  client: SynapseOneClient,
  datasetSlug: string,
  principal: CallerPrincipal,
  limit = 20,
  filter: { eventId?: string; recordIds?: string[] } = {},
): Promise<{ dataset: DatasetRecord | null; records: Array<{ id: string; data: Record<string, any>; updatedAt?: string }> }> {
  try {
    const doc = await loadDataset(client, datasetSlug);
    if (!doc) return { dataset: null, records: [] };
    const ds = doc.data;
    if (!canReadRecords(ds, { authenticated: true, principal })) {
      return { dataset: ds, records: [] };
    }
    const items = filter.recordIds
      ? await Promise.all(filter.recordIds.slice(0, limit).map(id => getDocumentOrNull<CapabilityRecord>(client, COLLECTIONS.records, id)))
      : (await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
        where: { datasetId: ds.id, deletedAt: { exists: false }, ...(filter.eventId && { 'data.emergency_event_id': filter.eventId }) },
        orderBy: { field: 'updatedAt', direction: 'desc' },
        limit,
      })).items;
    return {
      dataset: ds,
      records: items.flatMap(item => item && item.data.datasetId === ds.id && !item.data.deletedAt ? [{
        id: item.data.id || item.id,
        data: (item.data.data || {}) as Record<string, any>,
        updatedAt: item.data.updatedAt || item.updatedAt,
      }] : []),
    };
  } catch {
    return { dataset: null, records: [] };
  }
}

async function resolveSosResourcesTable(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  emergencyEventId?: string,
) {
  const dispRead = await readSafeDatasetRows(client, 'sos-dispatch-orders', principal, 30, { eventId: emergencyEventId });
  const dispatchPriority = new Map<string, string>();
  for (const d of dispRead.records) {
    const assigned = d.data.assigned_resource_unit_id || d.data.resource_unit_id;
    const uid = String(assigned || d.data.proposed_resource_unit_id || '').trim();
    if (uid && !dispatchPriority.has(uid)) dispatchPriority.set(uid,
      `${assigned ? 'Điều động' : 'Đề xuất'} · ${String(d.data.priority || 'normal')} (${String(d.data.status || 'pending')})`);
  }
  const resRead = await readSafeDatasetRows(client, 'sos-resource-units', principal, 20,
    { recordIds: emergencyEventId ? [...dispatchPriority.keys()] : undefined });
  const rows = resRead.records.map((r) => {
    const d = r.data;
    const cap = d.available_quantity !== undefined && d.capacity !== undefined
      ? `${d.available_quantity}/${d.capacity} ${d.capacity_unit || ''}`.trim()
      : d.capacity !== undefined
        ? `${d.capacity} ${d.capacity_unit || ''}`.trim()
        : '—';
    return {
      id: r.id,
      'Mã': String(d.resource_code || r.id),
      'Đơn vị / Điểm trú ẩn': String(d.name || r.id),
      'Loại': String(d.resource_type || 'resource'),
      'Khu vực': [d.ward, d.district].filter(Boolean).join(', ') || '—',
      'Sức chứa / SL': cap,
      'Trạng thái': dispatchPriority.get(r.id) || String(d.status || 'available'),
    };
  });
  return {
    kind: 'sos_resources' as const,
    title: 'Bảng tài nguyên được phân bổ',
    subtitle: emergencyEventId
      ? `Nguồn lực & điểm trú ẩn gắn chiến dịch ${emergencyEventId}`
      : 'Tổng hợp nguồn lực cứu hộ & điểm sơ tán SOS',
    columns: ['Mã', 'Đơn vị / Điểm trú ẩn', 'Loại', 'Khu vực', 'Sức chứa / SL', 'Trạng thái'],
    rows,
    total: rows.length,
    href: '/workspace?product=sos&page=sos-resource-registry',
    refreshedAt: nowIso(),
  };
}

async function resolveSosTasksTable(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  orgKey: string,
  emergencyEventId?: string,
) {
  const [eops, dispatches, sitreps, projTasks] = await Promise.all([
    readSafeDatasetRows(client, 'sos-eop-plans', principal, 15, { eventId: emergencyEventId }),
    readSafeDatasetRows(client, 'sos-dispatch-orders', principal, 20, { eventId: emergencyEventId }),
    readSafeDatasetRows(client, 'sos-sitreps', principal, 15, { eventId: emergencyEventId }),
    emergencyEventId ? { items: [] } : queryDocuments<any>(client, COLLECTIONS.projectTasks, { limit: 30 }).catch(() => ({ items: [] })),
  ]);

  const rows: Array<Record<string, unknown>> = [];

  for (const r of eops.records) {
    rows.push({
      id: r.id,
      'Phân loại': 'Kế hoạch EOP',
      'Tiêu đề công việc': String(r.data.title || r.id),
      'Ưu tiên / Phiên bản': `v${r.data.version ?? 1}`,
      'Trạng thái': String(r.data.status || 'draft'),
      'Cập nhật': String(r.updatedAt || r.data.updatedAt || '').slice(0, 16).replace('T', ' '),
    });
  }
  for (const r of dispatches.records) {
    rows.push({
      id: r.id,
      'Phân loại': 'Điều phối 4 mắt',
      'Tiêu đề công việc': String(r.data.title || r.data.task_title || r.id),
      'Ưu tiên / Phiên bản': String(r.data.priority || 'high'),
      'Trạng thái': String(r.data.status || 'pending'),
      'Cập nhật': String(r.updatedAt || r.data.updatedAt || '').slice(0, 16).replace('T', ' '),
    });
  }
  for (const r of sitreps.records) {
    rows.push({
      id: r.id,
      'Phân loại': 'Báo cáo SITREP',
      'Tiêu đề công việc': String(r.data.title || `SITREP v${r.data.version ?? 1}`),
      'Ưu tiên / Phiên bản': `v${r.data.version ?? 1}`,
      'Trạng thái': String(r.data.status || 'published'),
      'Cập nhật': String(r.updatedAt || r.data.reported_at || '').slice(0, 16).replace('T', ' '),
    });
  }
  for (const t of projTasks.items) {
    const d = t.data || {};
    const tenant = String(d.tenant || '');
    if (tenant !== orgKey && !tenant.startsWith(`${orgKey}:`)) continue;
    rows.push({
      id: String(d.id || t.id),
      'Phân loại': 'Task H-layer',
      'Tiêu đề công việc': String(d.title || d.name || t.id),
      'Ưu tiên / Phiên bản': String(d.priority || 'normal'),
      'Trạng thái': String(d.status || 'todo'),
      'Cập nhật': String(d.updatedAt || '').slice(0, 16).replace('T', ' '),
    });
  }

  return {
    kind: 'sos_tasks' as const,
    title: 'Bảng công việc & nhiệm vụ liên quan',
    subtitle: emergencyEventId
      ? `EOP, Lệnh điều phối HITL, SITREP & Tasks cho ${emergencyEventId}`
      : 'Công việc điều phối & ứng phó khẩn cấp SOS',
    columns: ['Phân loại', 'Tiêu đề công việc', 'Ưu tiên / Phiên bản', 'Trạng thái', 'Cập nhật'],
    rows: rows.slice(0, 20),
    total: rows.length,
    href: '/workspace?product=sos&page=sos-eop-console',
    refreshedAt: nowIso(),
  };
}

async function resolveDatasetTable(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  datasetSlug: string,
  titleOverride?: string,
  href?: string,
) {
  const { dataset, records } = await readSafeDatasetRows(client, datasetSlug, principal, 15);
  if (!dataset) {
    throw apiError(404, 'dataset_not_found', `dataset '${datasetSlug}' could not be accessed`);
  }
  const sampleKeys = new Set<string>();
  const preferredOrder = ['title', 'name', 'incident_number', 'resource_code', 'asset_code', 'status', 'priority', 'severity', 'district'];
  for (const k of preferredOrder) {
    if (records.some((r) => r.data[k] !== undefined && r.data[k] !== '')) sampleKeys.add(k);
  }
  for (const r of records.slice(0, 3)) {
    for (const k of Object.keys(r.data)) {
      if (sampleKeys.size >= 5) break;
      if (typeof r.data[k] !== 'object' && k !== 'markdown_body') sampleKeys.add(k);
    }
  }
  const columns = [...sampleKeys].slice(0, 5);
  if (!columns.length) columns.push('id');
  const rows = records.map((r) => {
    const out: Record<string, unknown> = { id: r.id };
    for (const c of columns) {
      const val = c === 'id' ? r.id : r.data[c];
      out[c] = val === undefined || val === null ? '—' : typeof val === 'object' ? JSON.stringify(val).slice(0, 80) : String(val);
    }
    return out;
  });
  return {
    kind: 'dataset_table' as const,
    title: titleOverride || dataset.name || datasetSlug,
    subtitle: `Dataset live: ${dataset.slug} (${records.length} bản ghi gần nhất)`,
    datasetSlug: dataset.slug,
    columns,
    rows,
    total: rows.length,
    href: href || `/admin/records?dataset=${encodeURIComponent(dataset.id)}`,
    refreshedAt: nowIso(),
  };
}

async function resolveUnfurl(
  client: SynapseOneClient,
  principal: CallerPrincipal,
  params: { url?: string; kind?: string; datasetSlug?: string; emergencyEventId?: string },
) {
  const orgKey = orgKeyOf(principal);
  const rawUrl = String(params.url || '').trim();
  const kind = String(params.kind || '').trim();
  const emergencyEventId = params.emergencyEventId ? String(params.emergencyEventId).trim() : undefined;

  if (kind === 'sos_resources') {
    return resolveSosResourcesTable(client, principal, emergencyEventId);
  }
  if (kind === 'sos_tasks') {
    return resolveSosTasksTable(client, principal, orgKey, emergencyEventId);
  }
  if (params.datasetSlug) {
    return resolveDatasetTable(client, principal, String(params.datasetSlug).trim(), undefined, rawUrl || undefined);
  }

  if (rawUrl) {
    if (rawUrl.startsWith('dataset:')) {
      return resolveDatasetTable(client, principal, rawUrl.slice(8).trim());
    }
    let parsed: URL | null = null;
    try {
      parsed = rawUrl.startsWith('/') ? new URL(rawUrl, 'https://synapsedx.sbs') : new URL(rawUrl);
    } catch {
      throw apiError(400, 'invalid_request', 'URL is not valid');
    }

    const isSynapsePath =
      rawUrl.startsWith('/') ||
      /(?:^|\.)(?:synapsedx\.sbs|synapsecity\.sbs|localhost|127\.0\.0\.1)$/i.test(parsed.hostname);

    if (isSynapsePath) {
      const page = parsed.searchParams.get('page') || '';
      const product = parsed.searchParams.get('product') || '';
      const section = parsed.searchParams.get('section') || '';
      if (parsed.pathname === '/workspace' && section === 'drive') {
        const asset = parsed.searchParams.get('asset') || '';
        const kind = asset.split(':')[0];
        const titles: Record<string, string> = { wiki: 'Trang Wiki', dataset: 'Bảng dữ liệu', file: 'Tệp', snapshot: 'Bản lưu' };
        const href = parsed.pathname + parsed.search;
        // Store a pointer in chat. Each reader opens the source with their own permissions.
        return { kind: 'synapse_link' as const, title: asset ? (titles[kind] || 'Tài liệu') + ' · P.A.R.A' : 'Thư mục P.A.R.A',
          subtitle: 'Mở trong kho tài liệu', url: href, href, refreshedAt: nowIso() };
      }
      const mapped = PAGE_TO_DATASET[page] || (product === 'city' && !page && !section ? PAGE_TO_DATASET['city-operations-overview'] : null);
      if (mapped) {
        return resolveDatasetTable(client, principal, mapped.datasetSlug, mapped.title, parsed.pathname + parsed.search);
      }
      const dsMatch = parsed.pathname.match(/^\/admin\/datasets\/([A-Za-z0-9_-]+)/);
      if (dsMatch) {
        return resolveDatasetTable(client, principal, dsMatch[1], undefined, parsed.pathname);
      }
      const dsQuery = parsed.searchParams.get('dataset');
      if (dsQuery && /^\/admin\/records/.test(parsed.pathname)) {
        return resolveDatasetTable(client, principal, dsQuery, undefined, parsed.pathname + parsed.search);
      }
      return {
        kind: 'synapse_link' as const,
        title: page ? `Trang ${page}` : `SynapseDX · ${parsed.pathname}`,
        subtitle: parsed.pathname + parsed.search,
        url: parsed.pathname + parsed.search,
        href: parsed.pathname + parsed.search,
        refreshedAt: nowIso(),
      };
    }

    return {
      kind: 'link' as const,
      title: parsed.hostname,
      subtitle: rawUrl,
      url: rawUrl,
      refreshedAt: nowIso(),
    };
  }

  throw apiError(400, 'invalid_request', 'url, kind, or datasetSlug is required');
}

export function registerChatRoutes(app: Express, config: ServiceConfig): void {
  // ---------------- 1. Org Member Directory ----------------
  app.get(
    '/v1/capabilities/chat/directory',
    handler(async (req, res) => {
      const { caller, principal, client } = await authenticatedReadContext(req, config);
      const members = await resolveOrgDirectory(config, client, principal, caller.credential);
      res.setHeader('cache-control', 'no-store');
      res.json({ members, orgKey: orgKeyOf(principal), selfSubject: String(principal.userId || principal.subject) });
    }),
  );

  // ---------------- 2. List Chat Rooms (DM, Group, SOS Campaign) ----------------
  app.get(
    '/v1/capabilities/chat/rooms',
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      await ensureChatCollectionsExist(client);
      const orgKey = orgKeyOf(principal);
      const selfSub = String(principal.userId || principal.subject);
      const { items } = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
        where: { orgKey },
        orderBy: { field: 'updatedAt', direction: 'desc' },
        limit: 200,
      });
      const visible = items
        .map((doc) => doc.data)
        .filter((room) => isRoomMember(room, principal))
        .sort((a, b) =>
          String(b.lastMessageAt || b.updatedAt).localeCompare(String(a.lastMessageAt || a.updatedAt)),
        );
      const unreadMap = await computeUnreadForRooms(client, orgKey, visible, selfSub);
      const rooms = visible.map((room) => ({
        ...room,
        unreadCount: unreadMap.get(room.id) || 0,
      }));
      const totalUnread = rooms.reduce((sum, r) => sum + r.unreadCount, 0);
      const topic = chatStreamTopicForOrg(orgKey);
      const streamCursor = await getStreamCursor(client, topic);
      res.setHeader('cache-control', 'no-store');
      res.json({ rooms, totalUnread, streamTopic: topic, streamCursor });
    }),
  );

  // ---------------- 3. Create DM or Group Chat ----------------
  app.post(
    '/v1/capabilities/chat/rooms',
    handler(async (req, res) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const { caller, principal, client } = await authenticatedReadContext(req, config);
      const groupInbox = body.kind === 'dm' && typeof body.username === 'string' && typeof body.sourceRoomId === 'string';
      const human = principal.type === 'jwt' && (!principal.kind || principal.kind === 'user');
      if (!groupInbox || !human) assertWriteScope(principal);
      await ensureChatCollectionsExist(client);
      const kind = (String(body.kind || 'group') as ChatRoomKind);
      if (!['dm', 'group', 'topic', 'campaign'].includes(kind)) {
        throw apiError(400, 'invalid_request', 'kind must be dm, group, topic, or campaign');
      }
      const orgKey = orgKeyOf(principal);
      const selfSub = String(principal.userId || principal.subject);
      const directory = await resolveOrgDirectory(config, client, principal, caller.credential);
      const dirMap = new Map(directory.map((m) => [m.subject, m]));

      const rawMembers = stringArray(body.memberSubjects, 'memberSubjects', 100);
      if (body.username !== undefined) {
        if (kind !== 'dm' || rawMembers.length) throw apiError(400, 'invalid_request', 'username selects exactly one recipient for a direct message');
        if (body.sourceRoomId !== undefined) {
          const { room: source } = await loadChatRoom(client, requiredString(body.sourceRoomId, 'sourceRoomId', 1, 160), principal);
          if (source.kind !== 'sos_campaign' && source.kind !== 'group' && source.kind !== 'campaign' && source.kind !== 'topic') {
            throw apiError(400, 'invalid_request', 'select a group conversation');
          }
        }
        const recipient = findChatMember(directory, requiredString(body.username, 'username', 1, 250));
        if (recipient.subject === selfSub) throw apiError(400, 'invalid_request', 'select another member');
        rawMembers.push(recipient.subject);
      }
      const resolvedSubs = new Set<string>([selfSub]);
      for (const candidate of rawMembers) {
        const match =
          dirMap.get(candidate) ||
          directory.find((d) => (d.email || '').toLowerCase() === candidate.toLowerCase());
        resolvedSubs.add(match ? match.subject : candidate);
      }
      const memberSubjects = [...resolvedSubs];

      if (kind === 'dm') {
        const peer = memberSubjects.find((s) => s !== selfSub) || selfSub;
        const pair = memberSubjects.length >= 2 ? [selfSub, peer].sort() : [selfSub];
        const dmKey = pair.join('|');
        const existing = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
          where: { orgKey, dmKey },
          limit: 1,
        });
        if (existing.items[0]) {
          return res.json({ room: existing.items[0].data, created: false });
        }
        const peerProfile = dirMap.get(peer) || { subject: peer, displayName: peer };
        const selfProfile = dirMap.get(selfSub) || callerProfileOf(principal);
        const now = nowIso();
        const room: ChatRoomRecord = {
          id: "dm-" + createHash("sha256").update(orgKey + "\0" + dmKey).digest("hex").slice(0, 40),
          orgKey,
          tenant: orgKey,
          kind: 'dm',
          name: peer === selfSub ? `${selfProfile.displayName || selfSub} (Ghi chú)` : (peerProfile.displayName || peerProfile.email || peer),
          createdBy: selfSub,
          createdAt: now,
          updatedAt: now,
          memberSubjects: pair,
          memberProfiles: {
            [selfSub]: selfProfile,
            ...(peer !== selfSub ? { [peer]: peerProfile } : {}),
          },
          dmKey,
          sharedResources: [],
          lastReadAtByUser: { [selfSub]: now },
        };
        try {
          await client.base.createDocument(COLLECTIONS.chatRooms, {
            id: room.id,
            data: room as unknown as Record<string, unknown>,
          });
        } catch (error) {
          if (!isConflict(error)) throw error;
          const existingRoom = await getDocumentOrNull<ChatRoomRecord>(client, COLLECTIONS.chatRooms, room.id);
          if (!existingRoom || existingRoom.data.orgKey !== orgKey || existingRoom.data.dmKey !== dmKey) throw error;
          return res.json({ room: existingRoom.data, created: false });
        }
        await publishChatStreamEvent(client, orgKey, room.id, 'chat.room_created', { room });
        return res.status(201).json({ room, created: true });
      }

      const name = requiredString(body.name, 'name', 2, 140);
      const description = optionalString(body.description, 'description', 500);
      const now = nowIso();
      const memberProfiles: Record<string, ChatMemberInfo> = {};
      for (const s of memberSubjects) {
        memberProfiles[s] = dirMap.get(s) || { subject: s, displayName: s };
      }
      const sharedResources: ChatSharedResource[] = [];
      if (Array.isArray(body.sharedResources)) {
        for (const item of body.sharedResources.slice(0, 10)) {
          const clean = sanitizeAttachment(item);
          if (clean) sharedResources.push({ ...clean, pinnedBy: selfSub, pinnedAt: now });
        }
      }
      const room: ChatRoomRecord = {
        id: newId(),
        orgKey,
        tenant: orgKey,
        kind,
        name,
        ...(description ? { description } : {}),
        createdBy: selfSub,
        createdAt: now,
        updatedAt: now,
        memberSubjects,
        memberProfiles,
        sharedResources,
        lastReadAtByUser: { [selfSub]: now },
      };
      await client.base.createDocument(COLLECTIONS.chatRooms, {
        id: room.id,
        data: room as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, orgKey, room.id, 'chat.room_created', { room });
      res.status(201).json({ room, created: true });
    }),
  );

  // ---------------- 4. 1-Click SOS Campaign War-Room ----------------
  app.post(
    '/v1/capabilities/chat/rooms/from-sos',
    handler(async (req, res) => {
      const { caller, principal, client } = await writeContext(req, config);
      await ensureChatCollectionsExist(client);
      const body = (req.body || {}) as Record<string, unknown>;
      const emergencyEventId = requiredString(body.emergencyEventId, 'emergencyEventId', 1, 160);
      const eventCode = optionalString(body.eventCode, 'eventCode', 80);
      const eventTitle = optionalString(body.eventTitle, 'eventTitle', 200);
      const eopId = optionalString(body.eopId, 'eopId', 160);
      const orgKey = orgKeyOf(principal);
      const selfSub = String(principal.userId || principal.subject);
      const selfProfile = callerProfileOf(principal);

      const existing = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
        where: { orgKey, emergencyEventId },
        limit: 1,
      });
      if (existing.items[0]) {
        return res.json({ room: existing.items[0].data, created: false });
      }

      const directory = await resolveOrgDirectory(config, client, principal, caller.credential);
      const extraSubs = stringArray(body.memberSubjects, 'memberSubjects', 100);
      const allSubs = new Set<string>([selfSub, ...extraSubs, ...directory.slice(0, 30).map((m) => m.subject)]);
      const memberSubjects = [...allSubs];
      const memberProfiles: Record<string, ChatMemberInfo> = {};
      for (const s of memberSubjects) {
        memberProfiles[s] = directory.find((m) => m.subject === s) || { subject: s, displayName: s };
      }

      const now = nowIso();
      const label = eventCode && eventTitle ? `${eventCode} · ${eventTitle}` : (eventTitle || eventCode || emergencyEventId);
      const roomId = newId();
      const sharedResources: ChatSharedResource[] = [
        {
          id: `sos-res-${emergencyEventId}`,
          kind: 'sos_resources',
          title: 'Bảng tài nguyên được phân bổ',
          description: 'Các đơn vị cứu hộ, phương tiện và điểm trú ẩn được gắn cho chiến dịch',
          emergencyEventId,
          href: '/workspace?product=sos&page=sos-resource-registry',
          pinnedBy: selfSub,
          pinnedAt: now,
        },
        {
          id: `sos-tasks-${emergencyEventId}`,
          kind: 'sos_tasks',
          title: 'Bảng công việc & nhiệm vụ liên quan',
          description: 'Kế hoạch EOP, lệnh điều phối 4 mắt (HITL), SITREP và công việc triển khai',
          emergencyEventId,
          href: '/workspace?product=sos&page=sos-eop-console',
          pinnedBy: selfSub,
          pinnedAt: now,
        },
        {
          id: `sos-eop-link-${emergencyEventId}`,
          kind: 'synapse_link',
          title: `Emergency EOP Console · ${eventCode || emergencyEventId}`,
          url: '/workspace?product=sos&page=sos-eop-console',
          href: '/workspace?product=sos&page=sos-eop-console',
          emergencyEventId,
          pinnedBy: selfSub,
          pinnedAt: now,
        },
      ];

      const room: ChatRoomRecord = {
        id: roomId,
        orgKey,
        tenant: orgKey,
        kind: 'sos_campaign',
        name: `🚨 [SOS] ${label}`.slice(0, 140),
        description: `Phòng điều phối ứng phó khẩn cấp gắn trực tiếp chiến dịch ${label}`,
        createdBy: selfSub,
        createdAt: now,
        updatedAt: now,
        memberSubjects,
        memberProfiles,
        emergencyEventId,
        ...(eventCode ? { eventCode } : {}),
        ...(eopId ? { eopId } : {}),
        sharedResources,
        lastMessageAt: now,
        lastMessagePreview: `Đã khởi tạo phòng điều phối ${label} kèm Bảng tài nguyên & Bảng công việc trực tiếp.`,
        lastReadAtByUser: { [selfSub]: now },
      };
      await client.base.createDocument(COLLECTIONS.chatRooms, {
        id: room.id,
        data: room as unknown as Record<string, unknown>,
      });

      const introMsg: ChatMessageRecord = {
        id: newId(),
        roomId: room.id,
        orgKey,
        tenant: orgKey,
        senderSubject: selfSub,
        senderEmail: selfProfile.email,
        senderName: selfProfile.displayName || 'Chỉ huy trực ban',
        createdAt: now,
        updatedAt: now,
        body: `Đã kích hoạt phòng điều phối SOS cho chiến dịch **${label}**. Bảng tài nguyên được phân bổ và Bảng công việc liên quan đã được ghim trực tiếp ở thanh Chia sẻ bên phải để cả đội theo dõi thời gian thực.`,
        mentions: [],
        attachments: sharedResources.map((s) => ({
          id: s.id,
          kind: s.kind,
          title: s.title,
          url: s.url,
          href: s.href,
          emergencyEventId: s.emergencyEventId,
        })),
        reactions: {},
      };
      const streamPub = await publishChatStreamEvent(client, orgKey, room.id, 'chat.message', { message: introMsg });
      if (streamPub.eventId) introMsg.streamEventId = streamPub.eventId;
      await client.base.createDocument(COLLECTIONS.chatMessages, {
        id: introMsg.id,
        data: introMsg as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, orgKey, room.id, 'chat.room_created', { room });
      await recordAudit(client, config, {
        actor: principal.subject,
        tenant: orgKey,
        action: 'chat.room.create_from_sos',
        correlationId: correlationIdOf(req),
        details: { roomId: room.id, emergencyEventId },
      });

      res.status(201).json({ room, introMessage: introMsg, created: true });
    }),
  );

  app.post(
    '/v1/capabilities/chat/rooms/from-campaign',
    handler(async (req, res) => {
      const { caller, principal, client } = await writeContext(req, config);
      await ensureChatCollectionsExist(client);
      const body = (req.body || {}) as Record<string, unknown>;
      const campaignId = requiredString(body.campaignId ?? body.entityId, 'campaignId', 1, 160);
      const title = requiredString(body.title ?? body.name, 'title', 1, 140);
      const description = optionalString(body.description, 'description', 500);
      const orgKey = orgKeyOf(principal);
      const selfSub = String(principal.userId || principal.subject);
      const existing = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
        where: { orgKey, emergencyEventId: campaignId },
        limit: 1,
      });
      if (existing.items[0]) {
        return res.json({ room: existing.items[0].data, created: false });
      }
      const directory = await resolveOrgDirectory(config, client, principal, caller.credential);
      const extraSubs = stringArray(body.memberSubjects, 'memberSubjects', 100);
      const memberSubjects = [...new Set([selfSub, ...extraSubs, ...directory.slice(0, 30).map((m) => m.subject)])];
      const memberProfiles: Record<string, ChatMemberInfo> = {};
      for (const s of memberSubjects) {
        memberProfiles[s] = directory.find((m) => m.subject === s) || { subject: s, displayName: s };
      }
      const now = nowIso();
      const sharedResources: ChatSharedResource[] = Array.isArray(body.sharedResources)
        ? body.sharedResources.slice(0, 10).map((item) => sanitizeAttachment(item)).filter((item): item is ChatSharedResource => Boolean(item)).map((item) => ({ ...item, pinnedBy: selfSub, pinnedAt: now }))
        : [];
      const room: ChatRoomRecord = {
        id: newId(),
        orgKey,
        tenant: orgKey,
        kind: 'campaign',
        name: title,
        ...(description ? { description } : {}),
        createdBy: selfSub,
        createdAt: now,
        updatedAt: now,
        memberSubjects,
        memberProfiles,
        emergencyEventId: campaignId,
        sharedResources,
        lastMessageAt: now,
        lastMessagePreview: `Khởi tạo phòng điều phối ${title}`,
        lastReadAtByUser: { [selfSub]: now },
      };
      await client.base.createDocument(COLLECTIONS.chatRooms, {
        id: room.id,
        data: room as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, orgKey, room.id, 'chat.room_created', { room });
      res.status(201).json({ room, created: true });
    }),
  );

  // ---------------- 5. Room Detail & Add Members ----------------
  app.get(
    '/v1/capabilities/chat/rooms/:id',
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const topic = chatStreamTopicForOrg(room.orgKey);
      const streamCursor = await getStreamCursor(client, topic);
      res.setHeader('cache-control', 'no-store');
      res.json({ room, streamTopic: topic, streamCursor });
    }),
  );

  app.post(
    '/v1/capabilities/chat/rooms/:id/members',
    handler(async (req, res) => {
      const { caller, principal, client } = await writeContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      if (room.kind === 'dm') {
        throw apiError(400, 'invalid_request', 'cannot add members to a direct message thread');
      }
      const added = stringArray((req.body || {}).memberSubjects, 'memberSubjects', 50);
      if (!added.length) throw apiError(400, 'field_required', 'memberSubjects is required');
      const directory = await resolveOrgDirectory(config, client, principal, caller.credential);
      const dirMap = new Map(directory.map((m) => [m.subject, m]));
      const nextSet = new Set(room.memberSubjects);
      const nextProfiles = { ...(room.memberProfiles || {}) };
      for (const s of added) {
        const found = dirMap.get(s) || directory.find((d) => (d.email || '').toLowerCase() === s.toLowerCase());
        const sub = found ? found.subject : s;
        nextSet.add(sub);
        nextProfiles[sub] = found || nextProfiles[sub] || { subject: sub, displayName: sub };
      }
      const updated: ChatRoomRecord = {
        ...room,
        memberSubjects: [...nextSet],
        memberProfiles: nextProfiles,
        updatedAt: nowIso(),
      };
      await client.base.updateDocument(COLLECTIONS.chatRooms, room.id, {
        data: updated as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, room.orgKey, room.id, 'chat.members_updated', {
        memberSubjects: updated.memberSubjects,
        memberProfiles: updated.memberProfiles,
      });
      res.json({ room: updated });
    }),
  );

  // ---------------- 6. List & Send Messages (with @mentions + SynapseStream) ----------------
  app.get(
    '/v1/capabilities/chat/rooms/:id/messages',
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const { limit } = parsePagination(req, 200);
      const { items } = await queryDocuments<ChatMessageRecord>(client, COLLECTIONS.chatMessages, {
        where: { orgKey: room.orgKey, roomId: room.id },
        orderBy: { field: 'createdAt', direction: 'desc' },
        limit,
      });
      const messages = items.map((d) => d.data).reverse();
      const topic = chatStreamTopicForOrg(room.orgKey);
      const streamCursor = await getStreamCursor(client, topic);
      res.setHeader('cache-control', 'no-store');
      res.json({ messages, total: messages.length, streamTopic: topic, streamCursor });
    }),
  );

  app.post(
    '/v1/capabilities/chat/rooms/:id/messages',
    handler(async (req, res) => {
      const { caller, principal, client } = await authenticatedReadContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const human = principal.type === 'jwt' && (!principal.kind || principal.kind === 'user');
      if (!human || !['dm', 'sos_campaign'].includes(room.kind)) assertWriteScope(principal);
      const body = (req.body || {}) as Record<string, unknown>;
      const rawAtts = Array.isArray(body.attachments) ? body.attachments : [];
      const attachments = rawAtts.map(sanitizeAttachment).filter((x): x is ChatAttachment => x !== null).slice(0, 10);
      const textBody = optionalString(body.body, 'body', 10_000) || '';
      if (!textBody && attachments.length === 0) {
        throw apiError(400, 'field_required', 'message body or attachments is required');
      }

      const selfSub = String(principal.userId || principal.subject);
      const selfProfile = callerProfileOf(principal);
      const directory = await resolveOrgDirectory(config, client, principal, caller.credential);
      const explicitMentions = stringArray(body.mentions, 'mentions', 50);
      const inlineMentions = extractMentionsFromBody(textBody, directory);
      const mentions = [...new Set([...explicitMentions, ...inlineMentions])];

      let replyToId: string | undefined;
      let replyPreview: { senderName: string; body: string } | undefined;
      if (body.replyToId) {
        replyToId = requiredString(body.replyToId, 'replyToId', 1, 128);
        const parentDoc = await getDocumentOrNull<ChatMessageRecord>(client, COLLECTIONS.chatMessages, replyToId);
        if (parentDoc && parentDoc.data.roomId === room.id && parentDoc.data.orgKey === room.orgKey) {
          replyPreview = {
            senderName: parentDoc.data.senderName,
            body: (parentDoc.data.body || parentDoc.data.attachments[0]?.title || '').slice(0, 140),
          };
        }
      }

      const now = nowIso();
      const message: ChatMessageRecord = {
        id: newId(),
        roomId: room.id,
        orgKey: room.orgKey,
        tenant: room.orgKey,
        senderSubject: selfSub,
        ...(selfProfile.email ? { senderEmail: selfProfile.email } : {}),
        senderName: selfProfile.displayName || selfProfile.email || selfSub,
        createdAt: now,
        updatedAt: now,
        body: textBody || (attachments[0] ? `Đã chia sẻ: ${attachments[0].title}` : ''),
        mentions,
        ...(replyToId ? { replyToId } : {}),
        ...(replyPreview ? { replyPreview } : {}),
        attachments,
        reactions: {},
      };

      const streamRes = await publishChatStreamEvent(client, room.orgKey, room.id, 'chat.message', { message });
      if (streamRes.eventId) message.streamEventId = streamRes.eventId;

      await client.base.createDocument(COLLECTIONS.chatMessages, {
        id: message.id,
        data: message as unknown as Record<string, unknown>,
      });

      const nextShared = [...(room.sharedResources || [])];
      if (body.pinToShared === true && attachments.length > 0) {
        for (const att of attachments) {
          if (!nextShared.some((s) => s.id === att.id)) {
            nextShared.unshift({ ...att, pinnedBy: selfSub, pinnedAt: now });
          }
        }
      }

      const updatedRoom: ChatRoomRecord = {
        ...room,
        sharedResources: nextShared.slice(0, 100),
        lastMessageAt: now,
        lastMessagePreview: `${message.senderName}: ${message.body}`.slice(0, 140),
        lastReadAtByUser: { ...(room.lastReadAtByUser || {}), [selfSub]: now },
        updatedAt: now,
      };
      await client.base.updateDocument(COLLECTIONS.chatRooms, room.id, {
        data: updatedRoom as unknown as Record<string, unknown>,
      });

      // Fan out @mentions (and DM peer ping) into H-layer Inbox.
      const inboxRecipients = new Set(mentions);
      if (room.kind === 'dm') {
        for (const m of room.memberSubjects) {
          if (m !== selfSub) inboxRecipients.add(m);
        }
      }
      for (const recipient of inboxRecipients) {
        if (!recipient || recipient === selfSub) continue;
        const inboxId = newId();
        await client.base.createDocument(COLLECTIONS.inbox, {
          id: inboxId,
          data: {
            id: inboxId,
            tenant: room.orgKey,
            createdBy: selfSub,
            createdAt: now,
            updatedAt: now,
            recipient,
            module: 'chat',
            kind: mentions.includes(recipient) ? 'mention' : 'message',
            title: mentions.includes(recipient)
              ? `${message.senderName} đã nhắc tới bạn trong ${room.name}`
              : `Tin nhắn mới từ ${message.senderName}`,
            body: message.body.slice(0, 300),
            entityType: 'chat_room',
            entityId: room.id,
            status: 'unread',
            dedupeKey: `chat:${message.id}:${recipient}`,
            delivered: true,
          },
        }).catch(() => {});
      }

      res.status(201).json({
        message,
        room: updatedRoom,
        streamTopic: streamRes.topic,
        streamEventId: streamRes.eventId,
      });
    }),
  );

  // ---------------- 7. Reactions ----------------
  app.post(
    '/v1/capabilities/chat/rooms/:id/messages/:msgId/reactions',
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const msgId = requiredString(req.params.msgId, 'msgId', 1, 128);
      const emoji = requiredString((req.body || {}).emoji, 'emoji', 1, 16);
      if (!ALLOWED_REACTIONS.has(emoji)) {
        throw apiError(400, 'invalid_request', 'unsupported reaction emoji');
      }
      const doc = await getDocumentOrNull<ChatMessageRecord>(client, COLLECTIONS.chatMessages, msgId);
      if (!doc || doc.data.roomId !== room.id || doc.data.orgKey !== room.orgKey) {
        throw apiError(404, 'not_found', 'message not found');
      }
      const selfSub = String(principal.userId || principal.subject);
      const reactions = { ...(doc.data.reactions || {}) };
      const users = new Set(reactions[emoji] || []);
      if (users.has(selfSub)) users.delete(selfSub);
      else users.add(selfSub);
      if (users.size === 0) delete reactions[emoji];
      else reactions[emoji] = [...users];

      const updated: ChatMessageRecord = { ...doc.data, reactions, updatedAt: nowIso() };
      await client.base.updateDocument(COLLECTIONS.chatMessages, msgId, {
        data: updated as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, room.orgKey, room.id, 'chat.reaction', {
        messageId: msgId,
        reactions,
      });
      res.json({ message: updated });
    }),
  );

  // ---------------- 8. Share Resource / Link / Table to Room Shared Drawer ----------------
  app.post(
    '/v1/capabilities/chat/rooms/:id/share',
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const body = (req.body || {}) as Record<string, unknown>;
      const clean = sanitizeAttachment(body);
      if (!clean) throw apiError(400, 'invalid_request', 'valid shared resource payload is required');
      const selfSub = String(principal.userId || principal.subject);
      const selfProfile = callerProfileOf(principal);
      const now = nowIso();
      const item: ChatSharedResource = { ...clean, pinnedBy: selfSub, pinnedAt: now };
      const sharedResources = [item, ...(room.sharedResources || []).filter((s) => s.id !== item.id)].slice(0, 100);
      const updatedRoom: ChatRoomRecord = { ...room, sharedResources, updatedAt: now };
      await client.base.updateDocument(COLLECTIONS.chatRooms, room.id, {
        data: updatedRoom as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, room.orgKey, room.id, 'chat.shared_updated', {
        sharedResources,
        addedBy: selfProfile.displayName,
      });
      res.status(201).json({ item, room: updatedRoom });
    }),
  );

  // ---------------- 9. Mark Room Read ----------------
  app.post(
    '/v1/capabilities/chat/rooms/:id/read',
    handler(async (req, res) => {
      const { principal, client } = await writeContext(req, config);
      const { room } = await loadChatRoom(client, String(req.params.id), principal);
      const selfSub = String(principal.userId || principal.subject);
      const now = nowIso();
      const updated: ChatRoomRecord = {
        ...room,
        lastReadAtByUser: { ...(room.lastReadAtByUser || {}), [selfSub]: now },
      };
      await client.base.updateDocument(COLLECTIONS.chatRooms, room.id, {
        data: updated as unknown as Record<string, unknown>,
      });
      await publishChatStreamEvent(client, room.orgKey, room.id, 'chat.read', { subject: selfSub, at: now });
      res.json({ ok: true, readAt: now });
    }),
  );

  // ---------------- 10. Unfurl SynapseDX Links & Live Resource/Task Tables ----------------
  app.post(
    '/v1/capabilities/chat/unfurl',
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await resolveUnfurl(client, principal, {
        url: body.url ? String(body.url) : undefined,
        kind: body.kind ? String(body.kind) : undefined,
        datasetSlug: body.datasetSlug ? String(body.datasetSlug) : undefined,
        emergencyEventId: body.emergencyEventId ? String(body.emergencyEventId) : undefined,
      });
      res.setHeader('cache-control', 'no-store');
      res.json(result);
    }),
  );

  // ---------------- 11. SynapseStream Real-time Pull & SSE ----------------
  app.get(
    '/v1/capabilities/chat/events',
    handler(async (req, res) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      await ensureChatCollectionsExist(client);
      const orgKey = orgKeyOf(principal);
      const topic = chatStreamTopicForOrg(orgKey);
      const since = stringParam(req.query.since, 256) || undefined;
      const waitMs = Math.min(Math.max(Number(req.query.waitMs) || 0, 0), 3000);

      let cursor = since || (await getStreamCursor(client, topic));
      let rawEvents: any[] = [];
      try {
        await ensureChatStreamTopic(client, topic);
        const page = await client.stream.read(topic, {
          ...(cursor ? { fromId: cursor } : {}),
          count: 50,
          ...(waitMs > 0 ? { blockMs: waitMs } : {}),
        });
        rawEvents = Array.isArray(page?.events) ? page.events : [];
      } catch (err) {
        if (!(err instanceof SynapseOneError && err.status === 404)) {
          // Return gracefully with current cursor so UI polling never breaks on transient timeout
        }
      }

      if (rawEvents.length > 0) {
        cursor = String(rawEvents[rawEvents.length - 1]?.id || cursor || '');
      }

      const { items } = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
        where: { orgKey },
        limit: 200,
      });
      const allowedRoomIds = new Set(
        items.map((d) => d.data).filter((r) => isRoomMember(r, principal)).map((r) => r.id),
      );
      const events = rawEvents
        .map((ev) => ({
          id: String(ev?.id || ''),
          timestamp: Number(ev?.timestamp) || Date.now(),
          payload: (ev?.payload || {}) as Record<string, unknown>,
        }))
        .filter((ev) => !ev.payload.roomId || allowedRoomIds.has(String(ev.payload.roomId)));

      res.setHeader('cache-control', 'no-store');
      res.json({ events, cursor, topic });
    }),
  );

  app.get(
    '/v1/capabilities/chat/stream',
    handler(async (req: Request, res: Response) => {
      const { principal, client } = await authenticatedReadContext(req, config);
      if (activeChatSseCount >= MAX_CHAT_STREAMS) {
        throw apiError(503, 'stream_capacity', 'too many concurrent chat streams');
      }
      await ensureChatCollectionsExist(client);
      const orgKey = orgKeyOf(principal);
      const topic = chatStreamTopicForOrg(orgKey);
      await ensureChatStreamTopic(client, topic);

      let cursor =
        stringParam(req.query.since, 256) ||
        stringParam(req.header('last-event-id'), 256) ||
        (await getStreamCursor(client, topic));

      activeChatSseCount += 1;
      let closed = false;
      const close = () => { closed = true; };
      req.on('close', close);
      res.on('close', close);
      res.on('error', close);

      res.status(200);
      res.setHeader('content-type', 'text/event-stream; charset=utf-8');
      res.setHeader('cache-control', 'no-cache, no-transform');
      res.setHeader('connection', 'keep-alive');
      res.setHeader('x-accel-buffering', 'no');
      res.flushHeaders();
      res.write(`event: ready\ndata: ${JSON.stringify({ topic, cursor })}\n\n`);

      try {
        while (!closed && !res.writableEnded && !res.destroyed) {
          let rawEvents: any[] = [];
          try {
            const page = await client.stream.read(topic, {
              ...(cursor ? { fromId: cursor } : {}),
              count: 50,
              blockMs: 2500,
            });
            rawEvents = Array.isArray(page?.events) ? page.events : [];
          } catch {
            // brief backoff on transient read failure
            await new Promise((r) => setTimeout(r, 1000));
          }
          if (closed) break;

          if (rawEvents.length > 0) {
            const { items } = await queryDocuments<ChatRoomRecord>(client, COLLECTIONS.chatRooms, {
              where: { orgKey },
              limit: 200,
            });
            const allowedRooms = new Set(
              items.map((d) => d.data).filter((r) => isRoomMember(r, principal)).map((r) => r.id),
            );
            for (const ev of rawEvents) {
              cursor = String(ev?.id || cursor || '');
              const p = (ev?.payload || {}) as Record<string, unknown>;
              if (p.roomId && !allowedRooms.has(String(p.roomId))) continue;
              res.write(`id: ${cursor}\nevent: chat\ndata: ${JSON.stringify(p)}\n\n`);
            }
          } else {
            res.write(`: keepalive ${Date.now()}\n\n`);
          }
        }
      } finally {
        req.off('close', close);
        res.off('close', close);
        res.off('error', close);
        activeChatSseCount = Math.max(0, activeChatSseCount - 1);
        if (!res.writableEnded && !res.destroyed) {
          try { res.end(); } catch { /* noop */ }
        }
      }
    }),
  );
}
