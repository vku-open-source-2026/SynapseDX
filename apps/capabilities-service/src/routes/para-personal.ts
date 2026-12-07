// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import express, { type Express, type Request, type Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import type { SynapseOneClient } from '@synapseone/sdk';
import type { CallerPrincipal } from '../auth';
import type { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { handler } from '../http';
import { COLLECTIONS, ensureCollection, getDocumentOrNull, isConflict, isNotFound, queryDocuments } from '../platform';
import { assertAllowedType, checksumOf, ensureOcsBucket, mapStorageError, mimeType, reserveQuota, safeFilename } from './files';
import { authenticatedReadContext, personalParaIdentity } from './shared';

const ROUTE = '/v1/capabilities/para/personal/files';
type PersonalParaIdentity = { tenant: string; owner: string };

export interface PersonalParaFile extends PersonalParaIdentity {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
  updatedAt: string;
  storageKey?: string;
  ocsBucket?: string;
  checksumSha256?: string;
  deletedAt?: string;
}

export async function personalParaContext(req: Request, config: ServiceConfig) {
  const context = await authenticatedReadContext(req, config);
  const identity = personalParaIdentity(context.principal);
  if (!identity) throw apiError(403, 'user_token_required', 'a verified user session is required for personal files');
  return { ...context, identity };
}

export async function listOwnPersonalParaFiles(client: SynapseOneClient, principal: CallerPrincipal): Promise<PersonalParaFile[]> {
  const identity = personalParaIdentity(principal);
  if (!identity) return [];
  const files: PersonalParaFile[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  let total: number | undefined;
  do {
    const page: Awaited<ReturnType<typeof queryDocuments<PersonalParaFile>>> = await queryDocuments<PersonalParaFile>(
      client, COLLECTIONS.paraPersonalFiles,
      { where: identity, limit: 500, offset: seen.size, cursor, orderBy: { field: 'id', direction: 'asc' } },
    );
    total ??= page.total;
    if (total !== page.total || (cursor && page.nextCursor === cursor)) {
      throw apiError(409, 'version_conflict', 'personal files changed while reading; retry');
    }
    for (const item of page.items) {
      if (seen.has(item.id)) throw apiError(409, 'version_conflict', 'personal files changed while reading; retry');
      seen.add(item.id);
      if (item.data.owner === identity.owner && item.data.tenant === identity.tenant && !item.data.deletedAt) files.push(item.data);
    }
    if (!page.items.length && seen.size < total) throw apiError(503, 'dependency_unavailable', 'could not read all personal files');
    cursor = page.nextCursor || undefined;
  } while (seen.size < total);
  if (cursor || seen.size !== total) throw apiError(503, 'dependency_unavailable', 'could not read all personal files');
  return files;
}

export async function loadPersonalParaFile(
  client: SynapseOneClient,
  identity: PersonalParaIdentity & { id: string },
  includeDeleted = false,
) {
  const document = await getDocumentOrNull<PersonalParaFile>(client, COLLECTIONS.paraPersonalFiles, identity.id);
  if (!document || document.data.tenant !== identity.tenant || document.data.owner !== identity.owner ||
      (document.data.deletedAt && !includeDeleted)) {
    throw apiError(404, 'file_not_found', 'file not found');
  }
  return document;
}

export async function readPersonalParaFileBytes(client: SynapseOneClient, config: ServiceConfig, file: PersonalParaFile): Promise<Buffer> {
  if (!file.storageKey || file.deletedAt) throw apiError(404, 'file_not_found', 'file content not found');
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await client.ocs.getObject(file.ocsBucket || config.filesBucket, file.storageKey));
  } catch (error) {
    mapStorageError(error);
  }
  if (bytes.length !== file.size || !file.checksumSha256 || checksumOf(bytes) !== file.checksumSha256) {
    throw apiError(502, 'dependency_unavailable', 'stored personal file could not be verified');
  }
  return bytes;
}

export async function sendPersonalParaFileContent(client: SynapseOneClient, config: ServiceConfig, file: PersonalParaFile, res: Response) {
  const bytes = await readPersonalParaFileBytes(client, config, file);
  res.setHeader('content-type', file.contentType);
  res.setHeader('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
  res.setHeader('content-length', String(bytes.length));
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  if (file.checksumSha256) res.setHeader('x-checksum-sha256', file.checksumSha256);
  res.status(200).send(bytes);
}

function publicMetadata(file: PersonalParaFile) {
  const { id, filename, contentType, size, createdAt, updatedAt } = file;
  const url = `${ROUTE}/${encodeURIComponent(id)}/content`;
  return {
    id, filename, contentType, size, createdAt, updatedAt,
    ...(file.storageKey ? { downloadUrl: url, checksumSha256: file.checksumSha256 }
      : { upload: { method: 'PUT', url, contentType } }),
  };
}

function privateStorageKey(config: ServiceConfig, file: PersonalParaFile) {
  const ownerPath = createHash('sha256').update(JSON.stringify([file.tenant, file.owner])).digest('hex');
  return `${config.filesPrefix}/personal/${ownerPath}/${file.id}/${randomUUID()}`;
}

export function registerPersonalParaRoutes(app: Express, config: ServiceConfig) {
  const raw = express.raw({ type: () => true, limit: config.filesMaxBytes });

  app.post(ROUTE, handler(async (req, res) => {
    const { client, identity } = await personalParaContext(req, config);
    const body = (req.body || {}) as Record<string, unknown>;
    const filename = safeFilename(body.filename);
    const contentType = mimeType(body.contentType);
    assertAllowedType(config, contentType);
    const size = body.size;
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) {
      throw apiError(400, 'invalid_request', 'size must be a positive integer');
    }
    if (size > config.filesMaxBytes) {
      throw apiError(413, 'file_too_large', 'the file exceeds the Tier-2 upload limit', { maxBytes: config.filesMaxBytes });
    }
    await ensureCollection(client, COLLECTIONS.paraPersonalFiles);
    await ensureCollection(client, COLLECTIONS.settings);
    const release = await reserveQuota(client, config, identity.tenant, size);
    const id = 'pf:' + randomUUID();
    const now = new Date().toISOString();
    const file: PersonalParaFile = { id, ...identity, filename, contentType, size, createdAt: now, updatedAt: now };
    try {
      await client.base.createDocument(COLLECTIONS.paraPersonalFiles, { id, data: { ...file } });
    } finally {
      await release().catch(() => undefined);
    }
    res.setHeader('cache-control', 'private, no-store');
    res.status(201).json(publicMetadata(file));
  }));

  app.put(ROUTE + '/:id/content', raw, handler(async (req, res) => {
    const { client, identity } = await personalParaContext(req, config);
    const found = await loadPersonalParaFile(client, { ...identity, id: String(req.params.id) });
    const file = found.data;
    res.setHeader('cache-control', 'private, no-store');
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length !== file.size) {
      throw apiError(400, 'invalid_request', 'uploaded bytes must match the file size declared before upload');
    }
    const headerType = mimeType(String(req.header('content-type') || '').split(';')[0]);
    if (headerType !== file.contentType) {
      throw apiError(415, 'file_type_not_allowed', 'the upload content type does not match the file metadata');
    }
    assertAllowedType(config, headerType);
    const checksumSha256 = checksumOf(bytes);
    if (file.storageKey) {
      if (file.checksumSha256 !== checksumSha256) {
        throw apiError(409, 'version_conflict', 'personal file already uploaded; create a new file to replace it');
      }
      res.json(publicMetadata(file));
      return;
    }

    const storageKey = privateStorageKey(config, file);
    const removeCandidate = () => client.ocs.deleteObject(config.filesBucket, storageKey).catch(error => {
      if (!isNotFound(error)) console.warn(`[para-personal] could not clean up failed upload for ${file.id}`);
    });
    try {
      await ensureOcsBucket(client, config);
      await client.ocs.putObject(config.filesBucket, storageKey, bytes, { contentType: headerType, checksumSha256 });
    } catch (error) {
      await removeCandidate();
      mapStorageError(error);
    }
    const updated: PersonalParaFile = {
      ...file, storageKey, ocsBucket: config.filesBucket, checksumSha256, updatedAt: new Date().toISOString(),
    };
    try {
      await client.base.updateDocument(COLLECTIONS.paraPersonalFiles, file.id, { data: { ...updated }, ifVersion: found.version });
    } catch (error) {
      // A transport error can arrive after Base committed. Check the pointer
      // before cleaning up bytes so an ambiguous response cannot break a file.
      let winner;
      try {
        winner = await getDocumentOrNull<PersonalParaFile>(client, COLLECTIONS.paraPersonalFiles, file.id);
      } catch {
        console.warn(`[para-personal] could not confirm the upload pointer for ${file.id}`);
        throw error;
      }
      if (winner?.data.storageKey !== storageKey || winner.data.deletedAt) await removeCandidate();
      if (winner?.data.tenant === identity.tenant && winner.data.owner === identity.owner
          && !winner.data.deletedAt && winner.data.storageKey && winner.data.checksumSha256 === checksumSha256) {
        res.json(publicMetadata(winner.data));
        return;
      }
      if (isConflict(error) || isNotFound(error)) {
        throw apiError(409, 'version_conflict', 'personal file changed while uploading');
      }
      throw error;
    }
    res.json(publicMetadata(updated));
  }));

  app.get(ROUTE + '/:id/content', handler(async (req, res) => {
    const { client, identity } = await personalParaContext(req, config);
    const file = await loadPersonalParaFile(client, { ...identity, id: String(req.params.id) });
    await sendPersonalParaFileContent(client, config, file.data, res);
  }));

  app.delete(ROUTE + '/:id', handler(async (req, res) => {
    const { client, identity } = await personalParaContext(req, config);
    const found = await loadPersonalParaFile(client, { ...identity, id: String(req.params.id) }, true);
    const file = found.data;
    if (!file.deletedAt) {
      const now = new Date().toISOString();
      try {
        await client.base.updateDocument(COLLECTIONS.paraPersonalFiles, file.id, {
          data: { ...file, deletedAt: now, updatedAt: now }, ifVersion: found.version,
        });
      } catch (error) {
        if (isConflict(error)) throw apiError(409, 'version_conflict', 'personal file changed; retry deletion');
        throw error;
      }
    }
    if (file.storageKey) {
      try {
        await client.ocs.deleteObject(file.ocsBucket || config.filesBucket, file.storageKey);
      } catch (error) {
        if (!isNotFound(error)) mapStorageError(error);
      }
    }
    try {
      await client.base.deleteDocument(COLLECTIONS.paraPersonalFiles, file.id);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    res.status(204).end();
  }));
}
