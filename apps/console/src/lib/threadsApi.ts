// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { api } from './api';
import { httpClient } from './httpClient';

export type ThreadApp = 'city' | 'sos';
export type ThreadType = 'announcement' | 'question' | 'coordination';
export type ThreadTag = { id: string; vi: string; en: string; disabled?: boolean };
export type ThreadAccess = { canWrite: boolean; canModerate: boolean; readOnly: boolean; tags: ThreadTag[] };
export type ThreadSource = { datasetId: string; recordId: string; label?: string };
export type ThreadImage = { id: string; width: number; height: number; path: string; thumbnail: string };
export type Discussion = {
  id: string; title: string; body: string; authorName: string; type: ThreadType;
  tags: string[]; status: string; sample?: boolean; pinned: boolean; locked: boolean; resolved: boolean;
  resolvedCommentId?: string; createdAt: string; updatedAt: string; activityAt: string;
  imagePaths: ThreadImage[]; canEdit: boolean; version: number; comments: number;
  helpful: number; markedHelpful: boolean; source?: ThreadSource;
};
export type DiscussionComment = {
  id: string; threadId: string; parentId?: string; authorName?: string; body?: string;
  status: string; createdAt: string; updatedAt: string; canEdit: boolean;
  version: number; imagePaths: ThreadImage[];
};
export type ThreadCommentMatch = {
  id: string; threadId: string; threadTitle: string; body: string; authorName: string; createdAt: string; sample?: boolean;
};
export type DiscussionReport = {
  id: string; threadId: string; commentId?: string; status: string; title?: string; body?: string;
  reasons: Array<{ reporter: string; reason: string; note?: string; at: string }>;
  targetStatus?: string; targetVersion?: number; createdAt: string; updatedAt: string;
};
export type ThreadPage<T> = { items: T[]; nextCursor: string | null };
export type ThreadDraft = { title: string; body: string; type: ThreadType; tags: string[]; mediaIds: string[]; source?: ThreadSource };
export const REPORT_REASONS = ['spam', 'abuse', 'privacy', 'off-topic', 'other'] as const;

const base = (product: ThreadApp) => `/v1/capabilities/threads/${product}`;
const itemPath = (product: ThreadApp, id: string) => `${base(product)}/${encodeURIComponent(id)}`;
const commentPath = (product: ThreadApp, id: string, comment: string) => `${itemPath(product, id)}/comments/${encodeURIComponent(comment)}`;

export function discussionLink(product: ThreadApp, id?: string, comment?: string, sample = false) {
  const search = new URLSearchParams({ product, page: `${product}-common-workspace`, section: 'threads' });
  if (id) search.set('thread', id);
  if (comment) search.set('comment', comment);
  if (sample) search.set('threadView', 'sample');
  return `/workspace?${search}`;
}

export const threadsApi = {
  access: (product: ThreadApp) => api.get<ThreadAccess>(base(product) + '/access'),
  list: (product: ThreadApp, filters: { sort: string; type?: string; tag?: string; q?: string }, cursor?: string) =>
    api.get<ThreadPage<Discussion>>(base(product), { params: { ...filters, cursor: cursor || undefined } }),
  searchComments: (product: ThreadApp, filters: { q: string; type?: string; tag?: string }, cursor?: string) =>
    api.get<ThreadPage<ThreadCommentMatch>>(base(product) + '/search/comments', { params: { ...filters, cursor: cursor || undefined } }),
  get: (product: ThreadApp, id: string) => api.get<Discussion>(itemPath(product, id)),
  create: (product: ThreadApp, body: ThreadDraft, key: string) =>
    httpClient.post<Discussion>(base(product), body, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
  edit: (product: ThreadApp, id: string, body: Partial<ThreadDraft> & { version: number; resolved?: boolean; commentId?: string }) =>
    api.patch<Discussion>(itemPath(product, id), body),
  remove: (product: ThreadApp, id: string, version: number) => api.del(itemPath(product, id), { version }),
  upload: (product: ThreadApp, file: File, progress: (value: number) => void) => httpClient.post<{ id: string }>(
    base(product) + '/uploads', file, {
      headers: { 'Content-Type': file.type },
      onUploadProgress: event => { if (event.total) progress(Math.round(event.loaded / event.total * 100)); },
    },
  ).then(r => r.data),
  comments: (product: ThreadApp, id: string, cursor?: string) =>
    api.get<ThreadPage<DiscussionComment>>(itemPath(product, id) + '/comments', { params: { cursor: cursor || undefined } }),
  comment: (product: ThreadApp, id: string, comment: string) =>
    api.get<{ item: DiscussionComment; parent?: DiscussionComment }>(commentPath(product, id, comment)),
  reply: (product: ThreadApp, id: string, data: { body: string; parentId?: string; mediaIds: string[] }, key: string) =>
    httpClient.post<DiscussionComment>(itemPath(product, id) + '/comments', data, { headers: { 'Idempotency-Key': key } }).then(r => r.data),
  editComment: (product: ThreadApp, id: string, comment: string, data: { body: string; version: number; mediaIds?: string[] }) =>
    api.patch<DiscussionComment>(commentPath(product, id, comment), data),
  removeComment: (product: ThreadApp, id: string, comment: string, version: number) =>
    api.del(commentPath(product, id, comment), { version }),
  helpful: (product: ThreadApp, id: string, added: boolean) => added
    ? api.put(itemPath(product, id) + '/helpful', {})
    : api.del(itemPath(product, id) + '/helpful'),
  report: (product: ThreadApp, id: string, data: { reason: string; note: string; commentId?: string }) =>
    api.post(itemPath(product, id) + '/reports', data),
  reports: (product: ThreadApp, status: string, cursor?: string) =>
    api.get<ThreadPage<DiscussionReport>>(base(product) + '/moderation/reports', { params: { status, cursor: cursor || undefined } }),
  moderate: (product: ThreadApp, id: string, data: { action: string; reason?: string; version: number; commentId?: string; reportId?: string }) =>
    api.patch(itemPath(product, id) + '/moderation', data),
  updateTag: (product: ThreadApp, tag: ThreadTag) =>
    api.patch<Pick<ThreadAccess, 'tags'>>(base(product) + '/tags/' + encodeURIComponent(tag.id), tag),
  linkPara: (nodeId: string, threadId: string, product?: ThreadApp) =>
    httpClient.put(`/v1/capabilities/para/nodes/${encodeURIComponent(nodeId)}/references/thread/${encodeURIComponent(threadId)}`, {},
      product ? { headers: { 'X-Workspace-App': product } } : undefined).then(r => r.data),
  unlinkPara: (nodeId: string, threadId: string, product: ThreadApp) =>
    httpClient.delete('/v1/capabilities/para/nodes/' + encodeURIComponent(nodeId) + '/references/thread/' + encodeURIComponent(threadId),
      { headers: { 'X-Workspace-App': product } }).then(r => r.data),
  media: (path: string, signal: AbortSignal) =>
    httpClient.get<Blob>(path, { responseType: 'blob', signal }).then(r => r.data),
};
