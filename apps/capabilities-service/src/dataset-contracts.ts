// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { isDeepStrictEqual } from 'node:util';
import type { SynapseOneClient } from '@synapseone/sdk';
import { apiError } from './errors';
import { validateSchemaValues } from './form-schema';
import { COLLECTIONS, type CapabilityRecord, getDocumentOrNull, queryDocuments } from './platform';

export interface DatasetContract {
  id: string;
  datasetId: string;
  version: number;
  schema: Record<string, unknown>;
  enforceOnWrite?: boolean;
  primaryKey?: string;
  foreignKeys?: Array<{ field: string; targetDatasetId: string; targetField?: string }>;
  foreignKeyTargets?: string[];
  protectedColumns?: string[];
}

export async function latestDatasetContract(client: SynapseOneClient, datasetId: string): Promise<DatasetContract | undefined> {
  const versions = await queryDocuments<DatasetContract>(client, COLLECTIONS.contracts, {
    where: { datasetId }, orderBy: { field: 'version', direction: 'desc' }, limit: 1,
  });
  return versions.items[0]?.data;
}

const lockTtl = 300;
type VerifyLocks = () => Promise<void>;

/** Serialize related checks and Base mutations across service replicas. */
export async function withDatasetContractLock<T>(client: SynapseOneClient, datasetId: string, work: (verify: VerifyLocks) => Promise<T>): Promise<T> {
  const name = `dx-contract-${datasetId}`;
  let acquiredAt = Date.now();
  const lock = await client.faststore.lockAcquire(name, { ttlSeconds: lockTtl, waitMs: 3000 });
  if (!lock.acquired || !lock.token) throw apiError(409, 'dataset_write_busy', 'another request is writing to this dataset; retry the request');
  const token = lock.token;
  try {
    return await work(async () => {
      if (Date.now() - acquiredAt < 60_000) return;
      // Leave enough lease time for the slowest configured Base request.
      acquiredAt = Date.now();
      const renewed = await client.faststore.lockExtend(name, token, { ttlSeconds: lockTtl }) as { extended?: boolean };
      if (!renewed.extended) throw apiError(409, 'dataset_write_busy', 'dataset write lock expired; retry the request');
    });
  } finally {
    await client.faststore.lockRelease(name, token).catch(() => undefined);
  }
}

export async function withDatasetContractLocks<T>(
  client: SynapseOneClient,
  datasetIds: readonly string[],
  work: (verify: VerifyLocks) => Promise<T>,
): Promise<T> {
  const lockIds = [...new Set(datasetIds)].sort();
  const held: VerifyLocks[] = [];
  const lockNext = async (index: number): Promise<T> => {
    if (index === lockIds.length) return work(async () => { await Promise.all(held.map(verify => verify())); });
    return withDatasetContractLock(client, lockIds[index], async verify => {
      held.push(verify);
      return lockNext(index + 1);
    });
  };
  return lockNext(0);
}

export type ContractKey = string | number | boolean;
export const isContractKey = (value: unknown): value is ContractKey =>
  (typeof value === 'string' && value.trim().length > 0) ||
  (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean';

async function hasRecordValue(client: SynapseOneClient, datasetId: string, column: string | undefined, value: ContractKey, excludeId?: string): Promise<boolean> {
  const scope = { datasetId, ...(excludeId ? { $id: { ne: excludeId } } : {}) };
  if (column === undefined || /^[A-Za-z_$][A-Za-z0-9_$-]*$/.test(column)) {
    const field = column === undefined ? '$id' : `data.${column}`;
    const match = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
      where: { and: [scope, { [field]: value }] }, limit: 1,
    });
    return match.items.length > 0;
  }
  // SynapseBase dot paths cannot address literal dots or Unicode column names.
  let cursor: string | undefined;
  do {
    const page = await queryDocuments<CapabilityRecord>(client, COLLECTIONS.records, {
      where: scope, orderBy: { field: '$id', direction: 'asc' }, limit: 500, cursor,
    });
    if (page.items.some(record => record.data.data[column] === value)) return true;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return false;
}

interface Candidate {
  id: string;
  data: Record<string, unknown>;
  existingData?: Record<string, unknown>;
}

type ValidateRecord = (entry: Candidate) => Promise<ContractKey | undefined>;

type ForeignKey = NonNullable<DatasetContract['foreignKeys']>[number];
type IncomingReference = ForeignKey & { datasetId: string };

export async function loadIncomingReferences(client: SynapseOneClient, datasetId: string): Promise<IncomingReference[]> {
  const references: IncomingReference[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    // Older contracts lack the target index. Read them too, but resolve the
    // newest version before using a reference from any historical revision.
    const page = await queryDocuments<DatasetContract>(client, COLLECTIONS.contracts, {
      where: { or: [
        { foreignKeyTargets: { contains: datasetId } },
        { and: [{ foreignKeyTargets: { exists: false } }, { foreignKeys: { exists: true } }] },
      ] },
      orderBy: { field: 'id', direction: 'asc' }, limit: 100, cursor,
    });
    for (const { data } of page.items) {
      if (seen.has(data.datasetId) || !data.foreignKeys?.some(fk => fk.targetDatasetId === datasetId)) continue;
      seen.add(data.datasetId);
      const latest = await latestDatasetContract(client, data.datasetId);
      if (latest?.enforceOnWrite === false) continue;
      for (const fk of latest?.foreignKeys ?? []) {
        if (fk.targetDatasetId === datasetId) references.push({ ...fk, datasetId: data.datasetId });
      }
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return references;
}

export async function assertRecordReferencesPreserved(
  client: SynapseOneClient,
  references: readonly IncomingReference[],
  record: { id: string; data: Pick<CapabilityRecord, 'datasetId' | 'data'> },
  nextData?: Record<string, unknown>,
  deletingDataset = false,
): Promise<void> {
  for (const { datasetId, field, targetField = 'id' } of references) {
    const targetDataset = record.data.datasetId;
    if (deletingDataset && datasetId === targetDataset) continue;
    const keepsId = nextData !== undefined && targetField === 'id';
    const value = targetField === 'id' ? record.id : record.data.data[targetField];
    if (keepsId || !isContractKey(value) || nextData?.[targetField] === value) continue;

    const stillRefersToSelf = datasetId === targetDataset && nextData?.[field] === value;
    if (!stillRefersToSelf && !(await hasRecordValue(client, datasetId, field, value, datasetId === targetDataset ? record.id : undefined))) continue;
    if (!deletingDataset && targetField !== 'id' && await hasRecordValue(client, targetDataset, targetField, value, record.id)) continue;
    throw apiError(409, 'record_referenced', 'the change would remove a referenced record or value', { field: targetField });
  }
}

function validator(client: SynapseOneClient, datasetId: string, contract?: DatasetContract): ValidateRecord {
  if (!contract || contract.enforceOnWrite === false) return async () => undefined;
  const referenceChecks = new Map<string, Promise<boolean>>();
  return async ({ id, data, existingData }) => {
    const errors = validateSchemaValues({ type: 'object', ...contract.schema }, data);
    if (errors.length) throw apiError(422, 'contract_validation_failed', errors[0], { errors, contractVersion: contract.version });

    for (const field of contract.protectedColumns ?? []) {
      if (existingData && Object.hasOwn(existingData, field) && !isDeepStrictEqual(existingData[field], data[field])) {
        throw apiError(403, 'protected_column_immutable', `protected column '${field}' cannot be modified once committed`, { field });
      }
    }

    const primaryKey = contract.primaryKey;
    const primaryValue = primaryKey && Object.hasOwn(data, primaryKey) ? data[primaryKey] : undefined;
    if (primaryKey) {
      if (!isContractKey(primaryValue)) throw apiError(422, 'invalid_primary_key', `primary key '${primaryKey}' requires a nonempty scalar value`, { field: primaryKey });
      // Check the document id separately so a retried CSV import still reports
      // an existing row through its usual record_already_exists response.
      if (!existingData && await getDocumentOrNull(client, COLLECTIONS.records, id)) {
        throw apiError(409, 'record_already_exists', 'record already exists');
      }
      if (await hasRecordValue(client, datasetId, primaryKey, primaryValue, id)) {
        throw apiError(409, 'duplicate_primary_key', `primary key '${primaryKey}' already exists`, { field: primaryKey, value: primaryValue });
      }
    }

    for (const { field, targetDatasetId, targetField = 'id' } of contract.foreignKeys ?? []) {
      const value = Object.hasOwn(data, field) ? data[field] : undefined;
      if (value === undefined || value === null) continue;
      if (!isContractKey(value) || (targetField === 'id' && typeof value !== 'string')) {
        throw apiError(422, 'foreign_key_violation', `foreign key '${field}' requires a valid scalar reference`, { field, targetDatasetId, targetField });
      }
      const sameDataset = targetDatasetId === datasetId;
      if (sameDataset && (targetField === 'id' ? id : data[targetField]) === value) continue;
      const cacheKey = JSON.stringify([targetDatasetId, targetField, value, sameDataset ? id : undefined]);
      let found = referenceChecks.get(cacheKey);
      if (found === undefined) {
        found = hasRecordValue(client, targetDatasetId, targetField === 'id' ? undefined : targetField, value, sameDataset ? id : undefined);
        referenceChecks.set(cacheKey, found);
      }
      if (!(await found)) {
        throw apiError(422, 'foreign_key_violation', `foreign key '${field}' references a missing ${targetDatasetId}.${targetField} value`, {
          field, targetDatasetId, targetField, value,
        });
      }
    }
    return isContractKey(primaryValue) ? primaryValue : undefined;
  };
}

/** Use the same contract for every candidate in one write or import batch. */
export async function withDatasetRecordWrite<T>(
  client: SynapseOneClient,
  datasetId: string,
  write: (validate: ValidateRecord, beforeWrite: VerifyLocks) => Promise<T>,
  update = false,
): Promise<T> {
  const contract = await latestDatasetContract(client, datasetId);
  const targets = contract?.enforceOnWrite !== false ? (contract?.foreignKeys ?? []).map(fk => fk.targetDatasetId) : [];
  return withDatasetContractLocks(client, [datasetId, ...targets], async beforeWrite => {
    const [latest, dataset] = await Promise.all([
      latestDatasetContract(client, datasetId),
      getDocumentOrNull(client, COLLECTIONS.datasets, datasetId),
    ]);
    if (!dataset) throw apiError(404, 'dataset_not_found', 'dataset not found');
    if (latest?.version !== contract?.version) throw apiError(409, 'version_conflict', 'the dataset contract changed; retry the request');
    const incoming = update ? await loadIncomingReferences(client, datasetId) : [];
    const validate = validator(client, datasetId, latest);
    return write(async candidate => {
      const key = await validate(candidate);
      if (candidate.existingData) {
        await assertRecordReferencesPreserved(client, incoming, {
          id: candidate.id, data: { datasetId, data: candidate.existingData },
        }, candidate.data);
      }
      return key;
    }, beforeWrite);
  });
}
