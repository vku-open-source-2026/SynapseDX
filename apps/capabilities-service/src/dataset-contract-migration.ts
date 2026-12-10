// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { SynapseOneClient } from '@synapseone/sdk';
import { isContractKey, type ContractKey, type DatasetContract } from './dataset-contracts';
import { datasetPages } from './dataset-evidence';
import { schemaValueValidator } from './form-schema';

type ContractDraft = Pick<DatasetContract, 'schema' | 'datasetId' | 'primaryKey' | 'foreignKeys'>;

export interface ContractMigrationReport {
  checked: number;
  invalid: number;
  issues: Array<{ recordId: string; messages: string[] }>;
  truncated: boolean;
}

/** Check persisted payloads without editing records or publishing any projection. */
export async function checkContractMigration(
  client: SynapseOneClient,
  draft: ContractDraft,
  verifyLocks: () => Promise<void>,
): Promise<ContractMigrationReport> {
  const validate = schemaValueValidator(draft.schema);
  const primaryKeys = new Map<ContractKey, string>();
  const invalid = new Set<string>();
  const samples = new Map<string, string[]>();
  const foreignKeys = draft.foreignKeys ?? [];
  const targetValues = new Map<string, Map<string, Set<ContractKey>>>();
  for (const { targetDatasetId, targetField = 'id' } of foreignKeys) {
    const columns = targetValues.get(targetDatasetId) ?? new Map<string, Set<ContractKey>>();
    if (!columns.has(targetField)) columns.set(targetField, new Set());
    targetValues.set(targetDatasetId, columns);
  }

  const addIssue = (recordId: string, message: string) => {
    invalid.add(recordId);
    if (!samples.has(recordId) && samples.size < 50) samples.set(recordId, []);
    const messages = samples.get(recordId);
    const text = message.slice(0, 350);
    if (messages && messages.length < 4 && !messages.includes(text)) messages.push(text);
  };

  let checked = 0;
  for await (const page of datasetPages(client, draft.datasetId)) {
    await verifyLocks();
    if (page.length && !checked) {
      for (const [targetDatasetId, columns] of targetValues) {
        for await (const targets of datasetPages(client, targetDatasetId)) {
          await verifyLocks();
          for (const target of targets) {
            for (const [field, values] of columns) {
              const value = field === 'id' ? target.id : target.data.data?.[field];
              if (isContractKey(value)) values.add(value);
            }
          }
        }
      }
    }
    for (const row of page) {
      checked++;
      const data = row.data.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        addIssue(row.id, 'Record data must be a JSON object');
        continue;
      }
      for (const message of validate(data)) addIssue(row.id, message);
      if (draft.primaryKey) {
        const key = data[draft.primaryKey];
        if (!isContractKey(key)) {
          addIssue(row.id, `Primary key '${draft.primaryKey}' requires a nonempty scalar value`);
        } else {
          const first = primaryKeys.get(key);
          if (first === undefined) {
            primaryKeys.set(key, row.id);
          } else {
            const message = `Primary key '${draft.primaryKey}' is not unique`;
            addIssue(first, message);
            addIssue(row.id, message);
          }
        }
      }
      for (const { field, targetDatasetId, targetField = 'id' } of foreignKeys) {
        const value = data[field];
        if (value === undefined || value === null) continue;
        if (!isContractKey(value) || !targetValues.get(targetDatasetId)?.get(targetField)?.has(value)) {
          addIssue(row.id, `Foreign key '${field}' must match a record in ${targetDatasetId}.${targetField}`);
        }
      }
    }
  }
  return { checked, invalid: invalid.size, issues: [...samples].map(([recordId, messages]) => ({ recordId, messages })), truncated: invalid.size > samples.size };
}
