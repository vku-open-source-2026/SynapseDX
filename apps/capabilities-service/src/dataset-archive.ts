// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createHash } from 'node:crypto';
import type { SynapseOneClient } from '@synapseone/sdk';
import type { ServiceConfig } from './config';
import { datasetFingerprint, datasetPages } from './dataset-evidence';
import { apiError } from './errors';

type Part = { size: number; sha256: string };
export type ArchiveManifest = { bucket: string; prefix: string; parts: Part[]; size: number };
type PreviewRow = { id: string; version: number; data: Record<string, unknown>; updatedAt?: string };
const checksum = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

export async function writeDatasetArchive(
  client: SynapseOneClient, config: ServiceConfig, datasetId: string, tenant: string, snapshotId: string,
) {
  const manifest: ArchiveManifest = {
    bucket: config.filesBucket, prefix: `${config.filesPrefix}/${tenant}/snapshots/${snapshotId}`, parts: [], size: 0,
  };
  const records: PreviewRow[] = [];
  const digest = createHash('sha256');
  const revisions = createHash('sha256');
  let rowCount = 0;
  let previewBytes = 0;

  async function writePart(bytes: Buffer) {
    const sha256 = checksum(bytes);
    await client.ocs.putObject(manifest.bucket, `${manifest.prefix}/${manifest.parts.length}`, bytes, {
      contentType: 'application/octet-stream', checksumSha256: sha256,
    });
    manifest.parts.push({ size: bytes.length, sha256 });
    manifest.size += bytes.length;
    digest.update(bytes);
  }

  try {
    let pending = '[';
    for await (const page of datasetPages(client, datasetId)) {
      for (const doc of page) {
        revisions.update(JSON.stringify([doc.id, doc.version, doc.data])).update('\n');
        const row = { id: doc.id, version: doc.version, data: doc.data.data, updatedAt: doc.data.updatedAt };
        const json = JSON.stringify(row);
        previewBytes += Buffer.byteLength(json);
        if (records.length < 500 && previewBytes <= 64 * 1024) records.push(row);
        pending += (rowCount++ ? ',' : '') + json;
        if (pending.length >= 256 * 1024) {
          await writePart(Buffer.from(pending));
          pending = '';
        }
      }
    }
    await writePart(Buffer.from(pending + ']'));
    if (revisions.digest('hex') !== await datasetFingerprint(client, datasetId)) {
      throw apiError(409, 'version_conflict', 'dataset changed while creating the archive; retry');
    }
    return { archive: manifest, snapshotHash: digest.digest('hex'), rowCount, records };
  } catch (error) {
    // No snapshot metadata has been published at this point.
    for (let i = 0; i < manifest.parts.length; i++) {
      await client.ocs.deleteObject(manifest.bucket, `${manifest.prefix}/${i}`).catch(() => undefined);
    }
    throw error;
  }
}

export function readLegacyArchive(snapshot: { records?: unknown; rowCount: number; truncated?: boolean; snapshotHash: string }) {
  if (Array.isArray(snapshot.records) && !snapshot.truncated && snapshot.rowCount === snapshot.records.length) {
    const bytes = Buffer.from(JSON.stringify(snapshot.records));
    if (checksum(bytes) === snapshot.snapshotHash) return bytes;
  }
  throw apiError(409, 'version_conflict', 'this historical snapshot has no verifiable complete archive');
}

export async function* readDatasetArchive(client: SynapseOneClient, manifest: ArchiveManifest, expected: string) {
  const digest = createHash('sha256');
  if (!manifest.parts.length || manifest.parts.reduce((sum, part) => sum + part.size, 0) !== manifest.size) {
    throw apiError(503, 'dependency_unavailable', 'snapshot manifest has inconsistent size or missing parts');
  }
  for (const [i, part] of manifest.parts.entries()) {
    const bytes = Buffer.from(await client.ocs.getObject(manifest.bucket, `${manifest.prefix}/${i}`));
    if (bytes.length !== part.size || checksum(bytes) !== part.sha256) {
      throw apiError(503, 'dependency_unavailable', 'snapshot object failed its integrity check');
    }
    digest.update(bytes);
    // Fail before yielding the last bytes if the manifest itself is inconsistent.
    if (i === manifest.parts.length - 1 && digest.digest('hex') !== expected) {
      throw apiError(503, 'dependency_unavailable', 'snapshot manifest failed its integrity check');
    }
    yield bytes;
  }
}
