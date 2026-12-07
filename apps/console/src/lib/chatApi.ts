// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Typed client for org-internal Common Workspace Chat & SynapseStream sync. */
import { api } from './api';
import { loadSession } from './httpClient';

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

export interface ChatMemberInfo {
  subject: string;
  email?: string;
  username?: string;
  displayName?: string;
  roles?: string[];
}

export interface ChatAttachment {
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
}

export interface ChatSharedResource extends ChatAttachment {
  pinnedBy: string;
  pinnedAt: string;
}

export interface ChatRoom {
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
  unreadCount?: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  orgKey: string;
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

export interface UnfurlResult {
  kind: SharedResourceKind;
  title: string;
  subtitle?: string;
  datasetSlug?: string;
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  total?: number;
  url?: string;
  href?: string;
  refreshedAt: string;
}

export interface ChatStreamEvent {
  id: string;
  timestamp: number;
  payload: Record<string, unknown>;
}

export function fetchChatDirectory() {
  return api.get<{ members: ChatMemberInfo[]; orgKey: string; selfSubject: string }>(
    '/v1/capabilities/chat/directory',
  );
}

export function fetchChatRooms() {
  return api.get<{
    rooms: ChatRoom[];
    totalUnread: number;
    streamTopic: string;
    streamCursor: string | null;
  }>('/v1/capabilities/chat/rooms');
}

export function createChatRoom(payload: {
  kind: 'dm' | 'group' | 'topic' | 'campaign';
  name?: string;
  description?: string;
  memberSubjects?: string[];
  username?: string;
  sourceRoomId?: string;
  sharedResources?: ChatAttachment[];
}) {
  return api.post<{ room: ChatRoom; created: boolean }>('/v1/capabilities/chat/rooms', payload);
}

export function createOrOpenSosWarRoom(payload: {
  emergencyEventId: string;
  eventCode?: string;
  eventTitle?: string;
  eopId?: string;
  memberSubjects?: string[];
}) {
  return api.post<{ room: ChatRoom; created: boolean }>('/v1/capabilities/chat/rooms/from-sos', payload);
}

export function addChatRoomMembers(roomId: string, memberSubjects: string[]) {
  return api.post<{ room: ChatRoom }>(
    `/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/members`,
    { memberSubjects },
  );
}

export function fetchChatMessages(roomId: string, limit = 120) {
  return api.get<{
    messages: ChatMessage[];
    total: number;
    streamTopic: string;
    streamCursor: string | null;
  }>(`/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/messages?limit=${limit}`);
}

export function sendChatMessage(
  roomId: string,
  payload: {
    body: string;
    mentions?: string[];
    replyToId?: string;
    attachments?: ChatAttachment[];
    pinToShared?: boolean;
  },
) {
  return api.post<{
    message: ChatMessage;
    room: ChatRoom;
    streamTopic: string;
    streamEventId?: string;
  }>(`/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/messages`, payload);
}

export function toggleChatReaction(roomId: string, messageId: string, emoji: string) {
  return api.post<{ message: ChatMessage }>(
    `/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/reactions`,
    { emoji },
  );
}

export function pinSharedResource(roomId: string, item: ChatAttachment) {
  return api.post<{ item: ChatSharedResource; room: ChatRoom }>(
    `/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/share`,
    item,
  );
}

export function markChatRoomRead(roomId: string) {
  return api.post<{ ok: boolean; readAt: string }>(
    `/v1/capabilities/chat/rooms/${encodeURIComponent(roomId)}/read`,
  );
}

export function unfurlChatResource(params: {
  url?: string;
  kind?: string;
  datasetSlug?: string;
  emergencyEventId?: string;
}) {
  return api.post<UnfurlResult>('/v1/capabilities/chat/unfurl', params);
}

export function pullChatStreamEvents(since?: string | null, waitMs = 2500) {
  const qs = new URLSearchParams();
  if (since) qs.set('since', since);
  if (waitMs > 0) qs.set('waitMs', String(waitMs));
  return api.get<{ events: ChatStreamEvent[]; cursor: string | null; topic: string }>(
    `/v1/capabilities/chat/events?${qs.toString()}`,
  );
}

export async function uploadChatAttachmentFile(file: File, product?: string): Promise<ChatAttachment> {
  const created = await api.post<{
    id: string;
    filename: string;
    contentType: string;
    size: number;
    upload: { url: string; contentType: string };
  }>('/v1/capabilities/files', {
    filename: file.name || 'attachment.bin',
    contentType: file.type || 'application/octet-stream',
    size: file.size || 1,
    ...(product ? { product } : {}),
  });
  const token = loadSession()?.accessToken || '';
  const putRes = await fetch(created.upload.url, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`Không tải được tệp lên hệ thống (${putRes.status})`);
  }
  return {
    id: created.id,
    kind: 'file',
    title: created.filename,
    fileId: created.id,
    filename: created.filename,
    contentType: file.type || 'application/octet-stream',
    size: file.size,
  };
}

export async function downloadChatAttachmentFile(fileId: string, filename: string): Promise<void> {
  const token = loadSession()?.accessToken || '';
  const res = await fetch(`/v1/capabilities/files/${encodeURIComponent(fileId)}/content`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`Không tải được tệp (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || fileId;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
