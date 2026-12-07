// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import express, { type Express, type Request, type Response } from 'express';
import { imageSize } from 'image-size';
import type { BaseFilter, SynapseOneClient } from '@synapseone/sdk';
import { authenticate, requireAuthenticated } from '../auth';
import type { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { parsePagination } from '../pagination';
import { accessibleDataset, canReadCapabilityRecord } from './shared';
import {
  COLLECTIONS, correlationIdOf, ensureCollection, eventIdFor, getDocumentOrNull,
  idempotencyKeyOf, isConflict, isNotFound, queryDocuments, recordAudit, requestFingerprint, serviceClient,
  type CapabilityRecord, type StoredDocument,
} from '../platform';
import {
  isThreadProduct, normalizeThreadSearch, readableThread, threadHref, threadMode, threadPermissions, threadSearchFilter, THREAD_TAGS, THREAD_TYPES,
  type ThreadComment, type ThreadMedia, type ThreadProduct, type ThreadRecord, type ThreadType,
} from '../threads';

const BASE = '/v1/capabilities/threads/:product';
const MAX_IMAGE = 5 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function expectedImageType(bytes: Buffer, contentType?: string) {
  if (contentType === 'image/jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (contentType === 'image/png' && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
  if (contentType === 'image/webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return undefined;
}
const encodeWebp = promisify(execFile);
const mediaBucket = 'synapsedx-private-threads';
const REPORT_REASONS = ['spam', 'abuse', 'privacy', 'off-topic', 'other'] as const;

interface Upload extends ThreadMedia {
  tenant: string;
  product: ThreadProduct;
  owner: string;
  expiresAt: string | null;
  attachedTo?: string;
  cleanup?: boolean;
}
interface Report {
  id: string;
  tenant: string;
  threadId: string;
  commentId?: string;
  status: 'open' | 'resolved';
  reasons: Array<{ reporter: string; reason: string; note?: string; at: string }>;
  createdAt: string;
  updatedAt: string;
  resolution?: { actor: string; action: string; reason: string; at: string };
}
interface Tags {
  tags: Array<{ id: string; vi: string; en: string; disabled?: boolean }>;
}

function text(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== 'string' && (required || value !== undefined)) {
    throw apiError(400, 'invalid_request', `${label} must be text`);
  }
  const result = typeof value === 'string' ? value.trim() : '';
  if ((required && !result) || result.length > max) {
    throw apiError(400, 'invalid_request', `${label} must contain ${required ? 1 : 0}–${max} characters`);
  }
  return result;
}

function choices(value: unknown, label: string, allowed: readonly string[], max: number): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max || value.some(item => !allowed.includes(item))) {
    throw apiError(400, 'invalid_request', `invalid ${label}`);
  }
  return [...new Set(value)];
}

function createKey(req: Request, tenant: string, actor: string, kind: string) {
  const key = idempotencyKeyOf(req);
  if (!key || !/^[A-Za-z0-9_.:-]{8,200}$/.test(key)) {
    throw apiError(400, 'idempotency_key_required', 'send an Idempotency-Key with this request');
  }
  return eventIdFor([tenant, actor, kind, key]);
}

async function createOrReplay<T extends { id: string; requestHash: string }>(
  client: SynapseOneClient, collection: string, item: T,
): Promise<T> {
  await ensureCollection(client, collection);
  try {
    await client.base.createDocument(collection, { id: item.id, data: { ...item } });
    return item;
  } catch (error) {
    if (!isConflict(error)) throw error;
    const existing = await getDocumentOrNull<T>(client, collection, item.id);
    if (!existing || existing.data.requestHash !== item.requestHash) {
      throw apiError(409, 'idempotency_key_reuse', 'the key already identifies a different request');
    }
    return existing.data;
  }
}

async function update<T extends object>(
  client: SynapseOneClient, collection: string, stored: StoredDocument<T>, changes: Partial<T>,
) {
  const next = { ...stored.data, ...changes };
  try {
    await client.base.updateDocument(collection, stored.id, { data: next, ifVersion: stored.version });
    return next;
  } catch (error) {
    if (isConflict(error)) throw apiError(409, 'version_conflict', 'reload and try again');
    throw error;
  }
}

function mediaKey(tenant: string, id: string, variant: string) {
  return `threads/${createHash('sha256').update(tenant).digest('hex')}/${id}/${variant}`;
}

function mediaBytes(config: ServiceConfig, key: string, bytes: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(config.threadMediaKey!, 'hex'), iv);
  cipher.setAAD(Buffer.from(key));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

function openMedia(config: ServiceConfig, key: string, bytes: Buffer) {
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(config.threadMediaKey!, 'hex'), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(key));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
}

async function reserveMedia(client: SynapseOneClient, tenant: string, actor: string, value: unknown, count: number, attachment: string) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > count || value.some(id => typeof id !== 'string') ||
      new Set(value).size !== value.length) throw apiError(400, 'invalid_request', 'invalid image attachment list');
  const assets = await Promise.all(value.map(id => getDocumentOrNull<Upload>(client, COLLECTIONS.threadUploads, id)));
  if (assets.some(asset => !asset || asset.data.tenant !== tenant || asset.data.owner !== actor || asset.data.cleanup ||
      ((asset.data.attachedTo && asset.data.attachedTo !== attachment) || (asset.data.expiresAt && asset.data.expiresAt <= new Date().toISOString())))) {
    throw apiError(404, 'not_found', 'an uploaded image is unavailable');
  }
  const media: ThreadMedia[] = [];
  for (const asset of assets) {
    const { id, width, height, attachedTo } = asset!.data;
    if (!attachedTo) await update(client, COLLECTIONS.threadUploads, asset!, { attachedTo: attachment });
    media.push({ id, width, height });
  }
  return media;
}

async function scheduleRetiredMedia(client: SynapseOneClient, tenant: string, previous: ThreadMedia[], current: ThreadMedia[]) {
  const retained = new Set(current.map(image => image.id));
  const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
  for (const image of previous.filter(item => !retained.has(item.id))) {
    try {
      const stored = await getDocumentOrNull<Upload>(client, COLLECTIONS.threadUploads, image.id);
      if (stored?.data.tenant === tenant && !stored.data.cleanup) {
        await update(client, COLLECTIONS.threadUploads, stored, { expiresAt });
      }
    } catch (error) {
      console.warn('[threads] failed to mark retired image', error instanceof Error ? error.name : 'unknown');
    }
  }
}

export function startThreadMediaCleanup(config: ServiceConfig) {
  if (!config.threadMediaKey) return;
  const client = serviceClient(config);
  let sweeping = false;
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    try {
      const { items } = await queryDocuments<Upload>(client, COLLECTIONS.threadUploads, {
        where: [{ field: 'expiresAt', op: 'lt', value: new Date().toISOString() }],
        orderBy: { field: 'expiresAt', direction: 'asc' }, limit: 50,
      });
      for (const asset of items) {
        const { id, tenant, attachedTo, expiresAt, cleanup } = asset.data;
        if (!expiresAt || !(Date.parse(expiresAt) < Date.now())) continue;
        try {
          if (!cleanup) {
            const owner = attachedTo ? (
              await getDocumentOrNull<ThreadRecord>(client, COLLECTIONS.threads, attachedTo)
              || await getDocumentOrNull<ThreadComment>(client, COLLECTIONS.threadComments, attachedTo)
            ) : null;
            const parent = owner && 'threadId' in owner.data
              ? await getDocumentOrNull<ThreadRecord>(client, COLLECTIONS.threads, owner.data.threadId) : null;
            if (owner && owner.data.tenant === tenant && owner.data.status !== 'deleted' &&
                (parent === null || parent.data.status !== 'deleted') && owner.data.media.some(image => image.id === id)) {
              await update(client, COLLECTIONS.threadUploads, asset, { expiresAt: null });
              continue;
            }
            await update(client, COLLECTIONS.threadUploads, asset, { cleanup: true });
          }
          for (const variant of ['full', 'thumb']) {
            await client.ocs.deleteObject(mediaBucket, mediaKey(tenant, id, variant)).catch(error => { if (!isNotFound(error)) throw error; });
          }
          await client.base.deleteDocument(COLLECTIONS.threadUploads, id).catch(error => { if (!isNotFound(error)) throw error; });
        } catch (error) {
          console.warn('[threads] failed to clean expired image', error instanceof Error ? error.name : 'unknown');
        }
      }
    } catch (error) {
      console.warn('[threads] media cleanup unavailable', error instanceof Error ? error.name : 'unknown');
    } finally {
      sweeping = false;
    }
  }
  setInterval(() => void sweep(), 15 * 60 * 1000).unref();
}

async function tagSettings(client: SynapseOneClient, tenant: string, product: ThreadProduct): Promise<Tags> {
  const existing = await getDocumentOrNull<Tags>(client, COLLECTIONS.settings, eventIdFor([tenant, 'thread-tags']));
  return existing?.data || { tags: THREAD_TAGS[product] };
}

export function registerThreadRoutes(app: Express, config: ServiceConfig): void {
  async function context(req: Request, permission: 'read' | 'write' | 'moderate' = 'read') {
    const product = String(req.params.product);
    if (!isThreadProduct(product)) {
      throw apiError(404, 'not_found', 'discussion is unavailable');
    }
    const caller = await authenticate(req, config, true);
    const principal = requireAuthenticated(caller);
    const mode = threadMode(config, product, principal.org || principal.tenantKey);
    if (mode === 'off') throw apiError(404, 'not_found', 'discussion is unavailable');
    const client = serviceClient(config);
    const rights = await threadPermissions(client, principal, product);
    if (permission === 'moderate' && !rights.canModerate) {
      throw apiError(403, 'moderation_forbidden', 'workspace moderation requires permission');
    }
    if (permission !== 'read' && mode === 'read-only') {
      throw apiError(403, 'forbidden', 'this workspace discussion is read-only');
    }
    if (permission === 'write' && !rights.canWrite) {
      throw apiError(403, 'forbidden', 'this membership is read-only');
    }
    return { ...rights, caller, client, principal, product, mode };
  }

  type Context = Awaited<ReturnType<typeof context>>;
  const route = (fn: (req: Request, res: Response) => Promise<unknown>) => handler(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    await fn(req, res);
  });

  async function throttle(ctx: Context, kind: string, cap: number) {
    const key = 'dx:threads:rate:' + eventIdFor([ctx.tenant, ctx.actor, kind, String(Math.floor(Date.now() / 60000))]);
    const result = await ctx.client.faststore.incr(key, { by: 1, ttlSeconds: 90 });
    const count = typeof result === 'object' && result !== null && 'value' in result ? Number(result.value) : Number(result);
    if (!Number.isSafeInteger(count) || count < 1) throw apiError(503, 'dependency_unavailable', 'discussion rate limit is unavailable');
    if (count > cap) throw apiError(429, 'rate_limited', 'too many discussion actions');
  }

  async function pinThread(ctx: Context, item: StoredDocument<ThreadRecord>, at: string) {
    if (item.data.status !== 'visible') throw apiError(400, 'invalid_request', 'restore this discussion before pinning');
    const lock = 'dx:threads:pins:' + eventIdFor([ctx.tenant]);
    try {
      await ctx.client.faststore.set(lock, { at }, { ifNotExists: true, ttlSeconds: 120 });
    } catch (error) {
      if (isConflict(error)) throw apiError(409, 'version_conflict', 'pinning is already in progress, try again');
      throw error;
    }
    try {
      const pins = await queryDocuments(ctx.client, COLLECTIONS.threads, {
        where: { tenant: ctx.tenant, pinned: true, status: 'visible' }, limit: 3,
      });
      if (!item.data.pinned && pins.total >= 3) throw apiError(409, 'invalid_request', 'unpin a discussion first');
      await update(ctx.client, COLLECTIONS.threads, item, { pinned: true, pinnedAt: at, updatedAt: at });
    } finally {
      await ctx.client.faststore.delete(lock).catch(() => console.warn('[threads] failed to release pin lock'));
    }
  }

  async function publishAudit(ctx: Context, req: Request, action: string, id: string, reason?: string) {
    await recordAudit(ctx.client, config, {
      tenant: ctx.tenant, actor: ctx.actor, action, correlationId: correlationIdOf(req),
      details: { id, product: ctx.product, ...(reason ? { reason } : {}) },
    });
  }

  async function notify(ctx: Context, thread: ThreadRecord, recipient: string, event: string, eventId: string, commentId?: string) {
    if (recipient === ctx.actor) return;
    const id = eventIdFor([ctx.tenant, recipient, event, eventId]);
    try {
      await ensureCollection(ctx.client, COLLECTIONS.inbox);
      const now = new Date().toISOString();
      await ctx.client.base.createDocument(COLLECTIONS.inbox, { id, data: {
        id, tenant: ctx.tenant, recipient, kind: 'thread', module: 'threads', status: 'unread', delivered: false,
        body: '', createdBy: ctx.actor, createdAt: now, updatedAt: now,
        title: event === 'review' ? 'Cập nhật kiểm duyệt thảo luận' : 'Có phản hồi trong thảo luận',
        href: threadHref(ctx.product, thread.id, commentId),
        entityType: 'thread', entityId: thread.id, dedupeKey: id,
      } });
    } catch (error) {
      if (!isConflict(error)) console.warn('[threads] inbox delivery failed', error instanceof Error ? error.name : 'unknown');
    }
  }

  async function refreshActivity(ctx: Context, threadId: string) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await readableThread(ctx.client, ctx.tenant, threadId, true);
      const { items } = await queryDocuments<ThreadComment>(ctx.client, COLLECTIONS.threadComments, {
        where: { tenant: ctx.tenant, threadId, status: 'visible' }, orderBy: { field: 'createdKey', direction: 'desc' }, limit: 1,
      });
      const activityKey = items[0] ? `${items[0].data.createdAt}:${threadId}` : current.data.createdKey;
      if (activityKey === current.data.activityKey) return;
      try { await update(ctx.client, COLLECTIONS.threads, current, { activityKey }); return; }
      catch (error) { if ((error as { status?: number }).status !== 409 || attempt === 3) throw error; }
    }
  }

  async function sourceView(ctx: Context, source: ThreadRecord['source']) {
    if (!source) return undefined;
    if (!source.datasetId.startsWith(ctx.product + '-')) return undefined;
    let dataset;
    try { dataset = await accessibleDataset(ctx.client, source.datasetId, ctx.caller, 'records'); }
    catch (error) { if ((error as { status?: number }).status === 404) return undefined; throw error; }
    const organization = ctx.principal.sourceTenantKey || ctx.principal.org || ctx.principal.tenantKey;
    if (dataset.data.tenant !== organization) return undefined;
    const records = await queryDocuments<CapabilityRecord>(ctx.client, COLLECTIONS.records, {
      where: { datasetId: source.datasetId, id: source.recordId }, limit: 1,
    });
    const item = records.items[0]?.data;
    if (!item || !canReadCapabilityRecord(dataset.data, ctx.caller, item)) return undefined;
    return { ...source, label: dataset.data.name || source.datasetId };
  }

  function mediaView(product: ThreadProduct, threadId: string, media: ThreadMedia[], commentId?: string) {
    return media.map(image => {
      const path = `/v1/capabilities/threads/${product}/${threadId}${commentId ? `/comments/${commentId}` : ''}/images/${image.id}`;
      return { ...image, path, thumbnail: path + '?variant=thumb' };
    });
  }

  async function view(ctx: Context, stored: StoredDocument<ThreadRecord>) {
    const data = stored.data;
    const countsFilter = { tenant: ctx.tenant, threadId: data.id };
    const [mine, comments, reactions, source] = await Promise.all([
      getDocumentOrNull(ctx.client, COLLECTIONS.threadReactions, eventIdFor([ctx.tenant, data.id, ctx.actor])),
      queryDocuments(ctx.client, COLLECTIONS.threadComments, { where: { ...countsFilter, status: 'visible' }, limit: 1 }),
      queryDocuments(ctx.client, COLLECTIONS.threadReactions, { where: countsFilter, limit: 1 }),
      sourceView(ctx, data.source),
    ]);
    return {
      id: data.id, title: data.title, body: data.body, authorName: data.authorName, type: data.type,
      tags: data.tags, sample: data.sample === true, status: data.status, pinned: data.pinned, locked: data.locked, resolved: data.resolved,
      resolvedCommentId: data.resolvedCommentId, createdAt: data.createdAt, updatedAt: data.updatedAt,
      activityAt: data.activityKey.slice(0, 24), imagePaths: mediaView(ctx.product, data.id, data.media),
      canEdit: ctx.canWrite && data.author === ctx.actor && data.status === 'visible', version: stored.version,
      comments: comments.total, helpful: reactions.total, markedHelpful: Boolean(mine), source,
    };
  }

  function commentView(ctx: Context, item: StoredDocument<ThreadComment>) {
    const data = item.data;
    const visible = data.status === 'visible';
    return {
      id: data.id, threadId: data.threadId, parentId: data.parentId, authorName: visible ? data.authorName : undefined,
      body: visible ? data.body : undefined, status: data.status, createdAt: data.createdAt, updatedAt: data.updatedAt,
      canEdit: visible && data.author === ctx.actor && ctx.canWrite, version: item.version,
      imagePaths: visible ? mediaView(ctx.product, data.threadId, data.media, data.id) : [],
    };
  }

  async function findComment(ctx: Context, threadId: string, id: string, moderator = false) {
    const item = await getDocumentOrNull<ThreadComment>(ctx.client, COLLECTIONS.threadComments, id);
    if (!item || item.data.threadId !== threadId || item.data.tenant !== ctx.tenant ||
        (!moderator && item.data.status === 'hidden')) throw apiError(404, 'not_found', 'comment unavailable');
    return item;
  }

  function requireVersion(req: Request, current: number) {
    if (req.body?.version !== current) throw apiError(409, 'version_conflict', 'reload and try again');
  }

  async function contentInput(ctx: Context, req: Request) {
    const type = text(req.body?.type, 'type', 16) as ThreadType;
    if (!THREAD_TYPES.includes(type)) throw apiError(400, 'invalid_request', 'unknown discussion type');
    if (type === 'announcement' && !ctx.canModerate) throw apiError(403, 'forbidden', 'announcements require a moderator');
    const title = text(req.body?.title, 'title', 160);
    const tags = choices(req.body?.tags, 'tags', (await tagSettings(ctx.client, ctx.tenant, ctx.product)).tags
      .filter(tag => !tag.disabled).map(tag => tag.id), 3);
    const source = req.body?.source ? {
      datasetId: text(req.body.source.datasetId, 'datasetId', 128),
      recordId: text(req.body.source.recordId, 'recordId', 128),
    } : undefined;
    if (source && !await sourceView(ctx, source)) throw apiError(404, 'not_found', 'linked record unavailable');
    const body = text(req.body?.body, 'body', 8000);
    return { title, titleSearch: title.toLowerCase(), searchText: normalizeThreadSearch(title + '\n' + body),
      type, tags, body, source: source || null };
  }

  app.get(`${BASE}/access`, route(async (req, res) => {
    const ctx = await context(req);
    const { mode } = ctx;
    res.json({ canWrite: ctx.canWrite && mode === 'enabled', canModerate: ctx.canModerate,
      readOnly: mode === 'read-only', ...(await tagSettings(ctx.client, ctx.tenant, ctx.product)) });
  }));

  app.patch(`${BASE}/tags/:tag`, route(async (req, res) => {
    const ctx = await context(req, 'moderate');
    const id = eventIdFor([ctx.tenant, 'thread-tags']);
    const saved = await getDocumentOrNull<Tags>(ctx.client, COLLECTIONS.settings, id);
    const options = saved?.data.tags || THREAD_TAGS[ctx.product];
    if (!options.some(tag => tag.id === req.params.tag)) throw apiError(404, 'not_found', 'tag unavailable');
    const tags = options.map(tag => tag.id === req.params.tag ? {
      ...tag, vi: text(req.body?.vi, 'label', 40), en: text(req.body?.en, 'label', 40), disabled: req.body?.disabled === true,
    } : tag);
    if (saved) await update(ctx.client, COLLECTIONS.settings, saved, { tags });
    else {
      await ensureCollection(ctx.client, COLLECTIONS.settings);
      await ctx.client.base.createDocument(COLLECTIONS.settings, { id, data: { tags } });
    }
    await publishAudit(ctx, req, 'thread.tag.update', String(req.params.tag));
    res.json({ tags });
  }));

  app.get(BASE, route(async (req, res) => {
    const ctx = await context(req);
    const pagination = parsePagination(req, 100);
    const q = text(req.query.q, 'search', 120, false);
    const type = text(req.query.type, 'type', 16, false);
    const tag = text(req.query.tag, 'tag', 32, false);
    if (type && !THREAD_TYPES.includes(type as ThreadType)) throw apiError(400, 'invalid_request', 'unknown discussion type');
    const filters: BaseFilter[] = [{ field: 'tenant', op: 'eq', value: ctx.tenant }, { field: 'status', op: 'eq', value: 'visible' }];
    if (type) filters.push({ field: 'type', op: 'eq', value: type });
    if (tag) filters.push({ field: 'tags', op: 'contains', value: tag });
    const where = (pinned: boolean) => ({ and: [...filters, { field: 'pinned', op: 'eq', value: pinned },
      ...(q ? [threadSearchFilter(q, 'titleSearch')] : [])] });
    const pinned = !pagination.cursor && !pagination.offset
      ? await queryDocuments<ThreadRecord>(ctx.client, COLLECTIONS.threads, {
        where: where(true), orderBy: { field: 'pinnedAt', direction: 'desc' }, limit: 3,
      }) : undefined;
    const page = await queryDocuments<ThreadRecord>(ctx.client, COLLECTIONS.threads, {
      where: where(false),
      orderBy: { field: req.query.sort === 'activity' ? 'activityKey' : 'createdKey', direction: 'desc' },
      limit: 20, cursor: pagination.cursor, offset: pagination.offset,
    });
    res.json({ items: await Promise.all([...pinned?.items || [], ...page.items].map(item => view(ctx, item))), nextCursor: page.nextCursor });
  }));

  app.get(`${BASE}/search/comments`, route(async (req, res) => {
    const ctx = await context(req);
    const pagination = parsePagination(req, 100);
    const query = text(req.query.q, 'search', 120);
    const type = text(req.query.type, 'type', 16, false);
    const tag = text(req.query.tag, 'tag', 32, false);
    if (type && !THREAD_TYPES.includes(type as ThreadType)) throw apiError(400, 'invalid_request', 'unknown discussion type');

    const limit = Math.min(pagination.limit, 20);
    const items: Array<{ id: string; threadId: string; threadTitle: string; body: string; authorName: string; createdAt: string; sample: boolean }> = [];
    const threadCache = new Map<string, StoredDocument<ThreadRecord> | null>();
    let cursor = pagination.cursor || null;
    for (let pass = 0; pass < 6 && items.length < limit; pass++) {
      const page = await queryDocuments<ThreadComment>(ctx.client, COLLECTIONS.threadComments, {
        where: { and: [
          { field: 'tenant', op: 'eq', value: ctx.tenant },
          { field: 'status', op: 'eq', value: 'visible' },
          threadSearchFilter(query, 'body'),
        ] },
        orderBy: { field: 'createdKey', direction: 'desc' }, limit: limit - items.length,
        cursor: cursor || undefined, offset: pass === 0 ? pagination.offset : undefined,
      });
      const threadIds = [...new Set(page.items.map(row => row.data.threadId))].filter(id => !threadCache.has(id));
      await Promise.all(threadIds.map(async id => {
        threadCache.set(id, await getDocumentOrNull<ThreadRecord>(ctx.client, COLLECTIONS.threads, id));
      }));
      for (const { data: comment } of page.items) {
        const thread = threadCache.get(comment.threadId)?.data;
        if (!thread || thread.tenant !== ctx.tenant || thread.status !== 'visible' ||
            (type && thread.type !== type) || (tag && !thread.tags.includes(tag))) continue;
        items.push({ id: comment.id, threadId: thread.id, threadTitle: thread.title, body: comment.body,
          authorName: comment.authorName, createdAt: comment.createdAt, sample: thread.sample === true });
      }
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    res.json({ items, nextCursor: cursor });
  }));

  app.post(BASE, route(async (req, res) => {
    const ctx = await context(req, 'write');
    const id = createKey(req, ctx.tenant, ctx.actor, 'thread');
    const hash = requestFingerprint(req.method, req.path, req.body);
    const stored = await getDocumentOrNull<ThreadRecord>(ctx.client, COLLECTIONS.threads, id);
    if (stored) {
      if (stored.data.requestHash !== hash) throw apiError(409, 'idempotency_key_reuse', 'duplicate request key');
      return res.json(await view(ctx, await readableThread(ctx.client, ctx.tenant, id)));
    }
    await throttle(ctx, 'create', 5);
    const fields = await contentInput(ctx, req);
    const media = await reserveMedia(ctx.client, ctx.tenant, ctx.actor, req.body?.mediaIds, 4, id);
    const now = new Date().toISOString();
    const item = { id, tenant: ctx.tenant, product: ctx.product, author: ctx.actor, authorName: ctx.authorName,
      ...fields, media, status: 'visible' as const, createdAt: now, createdKey: `${now}:${id}`,
      activityKey: `${now}:${id}`, updatedAt: now, pinned: false, locked: false, resolved: false, requestHash: hash };
    await createOrReplay(ctx.client, COLLECTIONS.threads, item);
    res.status(201).json(await view(ctx, await readableThread(ctx.client, ctx.tenant, id)));
  }));

  app.post(`${BASE}/uploads`, express.raw({ type: () => true, limit: MAX_IMAGE }), route(async (req, res) => {
    const ctx = await context(req, 'write');
    await throttle(ctx, 'upload', 12);
    const sizeLimit = Math.min(MAX_IMAGE, config.filesMaxBytes);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0 || req.body.length > sizeLimit) {
      throw apiError(413, 'file_too_large', 'image exceeds the allowed byte limit');
    }
    const format = expectedImageType(req.body, req.header('content-type')?.split(';')[0]);
    if (!format) throw apiError(415, 'file_type_not_allowed', 'choose a static JPEG, PNG or WebP image');
    let meta;
    try { meta = imageSize(req.body); }
    catch { throw apiError(415, 'file_type_not_allowed', 'image could not be decoded'); }
    if (meta.type !== format || !meta.width || !meta.height || meta.width * meta.height > 20_000_000) {
      throw apiError(415, 'file_type_not_allowed', 'choose a JPEG, PNG or WebP image under 20 megapixels');
    }
    const dimensions = { width: meta.width, height: meta.height };
    const directory = await mkdtemp(join(tmpdir(), 'dx-thread-'));
    const input = join(directory, 'input');
    const id = randomUUID();
    let full: Buffer;
    let thumbnail: Buffer;
    try {
      await writeFile(input, req.body, { mode: 0o600 });
      async function convert(max: number, quality: number) {
        const [width, height] = [dimensions.width, dimensions.height];
        const scale = Math.min(1, max / Math.max(width, height));
        const resize = scale === 1 ? [] : ['-resize', String(Math.max(1, Math.round(width * scale))), String(Math.max(1, Math.round(height * scale)))];
        const result = await encodeWebp('cwebp', ['-quiet', '-metadata', 'none', '-q', String(quality), ...resize, input, '-o', '-'],
          { encoding: 'buffer', timeout: 12_000, maxBuffer: MAX_IMAGE });
        return result.stdout;
      }
      full = await convert(2000, 85);
      thumbnail = await convert(480, 78);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw apiError(503, 'dependency_unavailable', 'image processing is unavailable');
      throw apiError(415, 'file_type_not_allowed', 'image could not be decoded');
    } finally { await rm(directory, { recursive: true, force: true }); }
    const { width, height } = imageSize(full);
    const upload: Upload = { id, width, height, tenant: ctx.tenant,
      product: ctx.product, owner: ctx.actor, expiresAt: new Date(Date.now() + 3600000).toISOString() };
    await ensureCollection(ctx.client, COLLECTIONS.threadUploads);
    if (!await ctx.client.ocs.headBucket(mediaBucket)) {
      await ctx.client.ocs.createBucket(mediaBucket).catch(error => { if (!isConflict(error)) throw error; });
    }
    const keys = ['full', 'thumb'].map(variant => mediaKey(ctx.tenant, id, variant));
    try {
      await ctx.client.ocs.putObject(mediaBucket, keys[0], mediaBytes(config, keys[0], full), { contentType: 'application/octet-stream' });
      await ctx.client.ocs.putObject(mediaBucket, keys[1], mediaBytes(config, keys[1], thumbnail), { contentType: 'application/octet-stream' });
      await ctx.client.base.createDocument(COLLECTIONS.threadUploads, { id, data: { ...upload } });
    } catch (error) {
      await Promise.allSettled(keys.map(key => ctx.client.ocs.deleteObject(mediaBucket, key)));
      throw error;
    }
    res.status(201).json({ id, width: upload.width, height: upload.height });
  }));

  app.get(`${BASE}/:id`, route(async (req, res) => {
    const ctx = await context(req);
    res.json(await view(ctx, await readableThread(ctx.client, ctx.tenant, String(req.params.id))));
  }));

  app.patch(`${BASE}/:id`, route(async (req, res) => {
    const ctx = await context(req, 'write');
    const stored = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
    if (stored.data.author !== ctx.actor) throw apiError(403, 'forbidden', 'only the author can edit this post');
    requireVersion(req, stored.version);
    const now = new Date().toISOString();
    if (typeof req.body?.resolved === 'boolean' && !req.body?.title) {
      if (stored.data.type !== 'question') throw apiError(400, 'invalid_request', 'only questions can be resolved');
      const commentId = req.body.commentId ? String(req.body.commentId) : undefined;
      if (commentId && (await findComment(ctx, stored.id, commentId)).data.status !== 'visible') {
        throw apiError(404, 'not_found', 'answer unavailable');
      }
      await update(ctx.client, COLLECTIONS.threads, stored, {
        resolved: req.body.resolved, resolvedCommentId: req.body.resolved && commentId ? commentId : null, updatedAt: now,
      });
    } else {
      const fields = await contentInput(ctx, req);
      const media = req.body?.mediaIds === undefined ? stored.data.media
        : await reserveMedia(ctx.client, ctx.tenant, ctx.actor, req.body.mediaIds, 4, stored.id);
      await update(ctx.client, COLLECTIONS.threads, stored, { ...fields, media, updatedAt: now });
      await scheduleRetiredMedia(ctx.client, ctx.tenant, stored.data.media, media);
    }
    res.json(await view(ctx, await readableThread(ctx.client, ctx.tenant, stored.id)));
  }));

  app.delete(`${BASE}/:id`, route(async (req, res) => {
    const ctx = await context(req, 'write');
    const stored = await readableThread(ctx.client, ctx.tenant, String(req.params.id), ctx.canModerate);
    if (stored.data.author !== ctx.actor) throw apiError(403, 'forbidden', 'only the author can delete this post');
    requireVersion(req, stored.version);
    await update(ctx.client, COLLECTIONS.threads, stored, { status: 'deleted', pinned: false, updatedAt: new Date().toISOString() });
    await scheduleRetiredMedia(ctx.client, ctx.tenant, stored.data.media, []);
    await publishAudit(ctx, req, 'thread.delete', stored.id);
    res.json({ deleted: true });
  }));

  app.get(`${BASE}/:id/comments`, route(async (req, res) => {
    const ctx = await context(req);
    const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
    const pagination = parsePagination(req, 100);
    const page = await queryDocuments<ThreadComment>(ctx.client, COLLECTIONS.threadComments, {
      where: { tenant: ctx.tenant, threadId: thread.id, status: { ne: 'hidden' } },
      orderBy: { field: 'createdKey', direction: 'asc' }, limit: 30, cursor: pagination.cursor, offset: pagination.offset,
    });
    res.json({ items: page.items.map(item => commentView(ctx, item)), nextCursor: page.nextCursor });
  }));

  app.get(`${BASE}/:id/comments/:comment`, route(async (req, res) => {
    const ctx = await context(req);
    const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
    const found = await findComment(ctx, thread.id, String(req.params.comment));
    const parent = found.data.parentId ? await findComment(ctx, thread.id, found.data.parentId).catch(() => null) : null;
    res.json({ item: commentView(ctx, found), ...(parent ? { parent: commentView(ctx, parent) } : {}) });
  }));

  app.post(`${BASE}/:id/comments`, route(async (req, res) => {
    const ctx = await context(req, 'write');
    const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
    if (thread.data.locked) throw apiError(403, 'forbidden', 'comments on this discussion are locked');
    const id = createKey(req, ctx.tenant, ctx.actor, `comment:${thread.id}`);
    const hash = requestFingerprint(req.method, req.path, req.body);
    const existing = await getDocumentOrNull<ThreadComment>(ctx.client, COLLECTIONS.threadComments, id);
    if (existing) {
      if (existing.data.requestHash !== hash) throw apiError(409, 'idempotency_key_reuse', 'duplicate request key');
      await refreshActivity(ctx, thread.id);
      return res.json(commentView(ctx, await findComment(ctx, thread.id, id)));
    }
    await throttle(ctx, 'comment', 20);
    const parentId = text(req.body?.parentId, 'parentId', 96, false);
    const parent = parentId ? await findComment(ctx, thread.id, parentId) : null;
    if (parent && (parent.data.parentId || parent.data.status !== 'visible')) {
      throw apiError(400, 'invalid_request', 'reply to a visible top-level comment');
    }
    const body = text(req.body?.body, 'body', 2500, false);
    const media = await reserveMedia(ctx.client, ctx.tenant, ctx.actor, req.body?.mediaIds, 1, id);
    if (!body && !media.length) throw apiError(400, 'field_required', 'write a comment or attach an image');
    const now = new Date().toISOString();
    const item: ThreadComment = { id, tenant: ctx.tenant, threadId: thread.id, author: ctx.actor,
      authorName: ctx.authorName, ...(parentId ? { parentId } : {}), body, searchText: normalizeThreadSearch(body), media, status: 'visible',
      createdAt: now, createdKey: `${now}:${id}`, updatedAt: now, requestHash: hash };
    await createOrReplay(ctx.client, COLLECTIONS.threadComments, item);
    await refreshActivity(ctx, thread.id);
    for (const recipient of new Set([thread.data.author, parent?.data.author].filter((value): value is string => Boolean(value)))) {
      await notify(ctx, thread.data, recipient, 'reply', id, id);
    }
    res.status(201).json(commentView(ctx, await findComment(ctx, thread.id, id)));
  }));

  function editComment(deleted: boolean) {
    return route(async (req, res) => {
      const ctx = await context(req, 'write');
      const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
      if (thread.data.locked && !deleted) throw apiError(403, 'forbidden', 'comments on this discussion are locked');
      const stored = await findComment(ctx, thread.id, String(req.params.comment));
      if (stored.data.author !== ctx.actor || stored.data.status !== 'visible') {
        throw apiError(403, 'forbidden', 'only the author can change this comment');
      }
      requireVersion(req, stored.version);
      const media = req.body?.mediaIds === undefined ? stored.data.media
        : await reserveMedia(ctx.client, ctx.tenant, ctx.actor, req.body.mediaIds, 1, stored.id);
      const body = deleted ? '' : text(req.body?.body, 'body', 2500, false);
      if (!deleted && !media.length && !body) throw apiError(400, 'field_required', 'write a comment or attach an image');
      await update(ctx.client, COLLECTIONS.threadComments, stored, {
        body, searchText: normalizeThreadSearch(body), media, status: deleted ? 'deleted' : 'visible', updatedAt: new Date().toISOString(),
      });
      await scheduleRetiredMedia(ctx.client, ctx.tenant, stored.data.media, deleted ? [] : media);
      if (deleted) await refreshActivity(ctx, thread.id);
      res.json(commentView(ctx, await findComment(ctx, thread.id, stored.id)));
    });
  }
  app.patch(`${BASE}/:id/comments/:comment`, editComment(false));
  app.delete(`${BASE}/:id/comments/:comment`, editComment(true));

  function imageContent(comment: boolean) {
    return route(async (req, res) => {
      const ctx = await context(req);
      const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
      const entry = comment ? (await findComment(ctx, thread.id, String(req.params.comment))).data : thread.data;
      const id = String(req.params.image);
      if (entry.status !== 'visible' || !entry.media.some(image => image.id === id)) {
        throw apiError(404, 'not_found', 'image unavailable');
      }
      const key = mediaKey(ctx.tenant, id, req.query.variant === 'thumb' ? 'thumb' : 'full');
      const stored = await ctx.client.ocs.getObject(mediaBucket, key);
      res.type('image/webp').setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.send(openMedia(config, key, Buffer.from(stored)));
    });
  }
  app.get(`${BASE}/:id/images/:image`, imageContent(false));
  app.get(`${BASE}/:id/comments/:comment/images/:image`, imageContent(true));

  function helpful(added: boolean) {
    return route(async (req, res) => {
      const ctx = await context(req, 'write');
      const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
      const id = eventIdFor([ctx.tenant, thread.id, ctx.actor]);
      if (added) {
        await ensureCollection(ctx.client, COLLECTIONS.threadReactions);
        await ctx.client.base.createDocument(COLLECTIONS.threadReactions, { id, data: { id, tenant: ctx.tenant, threadId: thread.id, owner: ctx.actor } })
          .catch(error => { if (!isConflict(error)) throw error; });
      } else {
        await ctx.client.base.deleteDocument(COLLECTIONS.threadReactions, id).catch(error => { if (!isNotFound(error)) throw error; });
      }
      res.json({ markedHelpful: added });
    });
  }
  app.put(`${BASE}/:id/helpful`, helpful(true));
  app.delete(`${BASE}/:id/helpful`, helpful(false));

  app.post(`${BASE}/:id/reports`, route(async (req, res) => {
    const ctx = await context(req, 'write');
    await throttle(ctx, 'report', 8);
    const thread = await readableThread(ctx.client, ctx.tenant, String(req.params.id));
    const reason = text(req.body?.reason, 'reason', 32);
    const note = text(req.body?.note, 'note', 500, false);
    if (!(REPORT_REASONS as readonly string[]).includes(reason)) throw apiError(400, 'invalid_request', 'unknown report reason');
    const commentId = text(req.body?.commentId, 'comment', 96, false);
    if (commentId && (await findComment(ctx, thread.id, commentId)).data.status !== 'visible') {
      throw apiError(404, 'not_found', 'comment unavailable');
    }
    const id = eventIdFor([ctx.tenant, thread.id, commentId || 'post']);
    const now = new Date().toISOString();
    const entry = { reporter: ctx.actor, reason, ...(note ? { note } : {}), at: now };
    const stored = await getDocumentOrNull<Report>(ctx.client, COLLECTIONS.threadReports, id);
    if (stored) {
      if (!stored.data.reasons.some(item => item.reporter === ctx.actor) || stored.data.status === 'resolved') {
        const reasons = stored.data.status === 'resolved' ? [entry] : [...stored.data.reasons, entry];
        await update(ctx.client, COLLECTIONS.threadReports, stored, { reasons, status: 'open', updatedAt: now });
      }
    } else {
      await ensureCollection(ctx.client, COLLECTIONS.threadReports);
      const report: Report = { id, tenant: ctx.tenant, threadId: thread.id, ...(commentId ? { commentId } : {}),
        status: 'open', reasons: [entry], createdAt: now, updatedAt: now };
      await ctx.client.base.createDocument(COLLECTIONS.threadReports, { id, data: { ...report } });
    }
    res.status(202).json({ reported: true });
  }));

  app.get(`${BASE}/moderation/reports`, route(async (req, res) => {
    const ctx = await context(req);
    if (!ctx.canModerate) throw apiError(403, 'moderation_forbidden', 'workspace moderation requires permission');
    const pagination = parsePagination(req, 100);
    const status = req.query.status === 'resolved' ? 'resolved' : 'open';
    const page = await queryDocuments<Report>(ctx.client, COLLECTIONS.threadReports, {
      where: { tenant: ctx.tenant, status }, orderBy: { field: 'updatedAt', direction: 'desc' }, limit: 30, cursor: pagination.cursor, offset: pagination.offset,
    });
    const items = await Promise.all(page.items.map(async report => {
      const thread = await getDocumentOrNull<ThreadRecord>(ctx.client, COLLECTIONS.threads, report.data.threadId);
      const comment = report.data.commentId
        ? await getDocumentOrNull<ThreadComment>(ctx.client, COLLECTIONS.threadComments, report.data.commentId) : null;
      return { ...report.data, version: report.version, title: thread?.data.title, body: comment?.data.body ?? thread?.data.body,
        targetStatus: comment?.data.status ?? thread?.data.status, targetVersion: comment?.version ?? thread?.version };
    }));
    res.json({ items, nextCursor: page.nextCursor });
  }));

  app.patch(`${BASE}/:id/moderation`, route(async (req, res) => {
    const ctx = await context(req, 'moderate');
    const action = text(req.body?.action, 'action', 24);
    const stored = await getDocumentOrNull<ThreadRecord>(ctx.client, COLLECTIONS.threads, String(req.params.id));
    if (!stored || stored.data.tenant !== ctx.tenant || (stored.data.status === 'deleted' && action !== 'dismiss')) {
      throw apiError(404, 'not_found', 'discussion unavailable');
    }
    const reason = text(req.body?.reason, 'reason', 500, action === 'hide' || action === 'restore');
    const now = new Date().toISOString();
    const commentId = text(req.body?.commentId, 'commentId', 96, false);
    const reportId = text(req.body?.reportId, 'reportId', 96, false);
    const caseId = eventIdFor([ctx.tenant, stored.id, commentId || 'post']);
    if (reportId && reportId !== caseId) throw apiError(404, 'not_found', 'report unavailable');
    const report = reportId || action === 'hide' || action === 'restore'
      ? await getDocumentOrNull<Report>(ctx.client, COLLECTIONS.threadReports, caseId) : null;
    if (reportId && (!report || report.data.tenant !== ctx.tenant || report.data.threadId !== stored.id ||
        (report.data.commentId || '') !== commentId || (report.data.status !== 'open' && action !== 'restore'))) {
      throw apiError(404, 'not_found', 'report unavailable');
    }
    if (commentId) {
      const target = await findComment(ctx, stored.id, commentId, true);
      requireVersion(req, target.version);
      if (target.data.status === 'deleted' && action !== 'dismiss') throw apiError(404, 'not_found', 'comment unavailable');
      if (action === 'hide' || action === 'restore') {
        await update(ctx.client, COLLECTIONS.threadComments, target, { status: action === 'hide' ? 'hidden' : 'visible', updatedAt: now });
        await refreshActivity(ctx, stored.id);
        await notify(ctx, stored.data, target.data.author, 'review', eventIdFor([commentId, now]), commentId);
      } else if (action !== 'dismiss' || !report) throw apiError(400, 'invalid_request', 'invalid comment moderation action');
    } else {
      requireVersion(req, stored.version);
      const changes: Partial<ThreadRecord> = { updatedAt: now };
      switch (action) {
        case 'hide': changes.status = 'hidden'; changes.pinned = false; break;
        case 'restore': changes.status = 'visible'; break;
        case 'lock': changes.locked = true; break;
        case 'unlock': changes.locked = false; break;
        case 'unpin': changes.pinned = false; break;
        case 'pin': await pinThread(ctx, stored, now); break;
        case 'dismiss': if (report) break;
        // fall through when no report is identified
        default: throw apiError(400, 'invalid_request', 'invalid discussion moderation action');
      }
      if (action !== 'dismiss') {
        if (action !== 'pin') await update(ctx.client, COLLECTIONS.threads, stored, changes);
        await notify(ctx, stored.data, stored.data.author, 'review', eventIdFor([stored.id, now]));
      }
    }
    const resolution = { actor: ctx.actor, action, reason, at: now };
    if (report) await update(ctx.client, COLLECTIONS.threadReports, report, { status: 'resolved', updatedAt: now, resolution });
    else if (action === 'hide' || action === 'restore') {
      await ensureCollection(ctx.client, COLLECTIONS.threadReports);
      await ctx.client.base.createDocument(COLLECTIONS.threadReports, { id: caseId, data: {
        id: caseId, threadId: stored.id, tenant: ctx.tenant, ...(commentId ? { commentId } : {}),
        status: 'resolved', reasons: [], createdAt: now, updatedAt: now, resolution,
      } });
    }
    await publishAudit(ctx, req, `thread.moderation.${action}`, commentId || stored.id, reason);
    res.json({ ok: true });
  }));
}
