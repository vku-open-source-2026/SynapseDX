// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { apiError } from './errors';

const taskFields = ['assetId', 'assetName', 'location', 'latitude', 'longitude'] as const;

export interface TaskSourceMapping {
  datasetId: string;
  fields: Partial<Record<typeof taskFields[number], string>>;
}

export function parseTaskSourceMapping(value: unknown): TaskSourceMapping {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw apiError(400, 'invalid_request', 'taskSource must be an object');
  const { datasetId, fields = {} } = value as Partial<TaskSourceMapping>;
  if (typeof datasetId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(datasetId) || /^(city|sos)-/.test(datasetId)) {
    throw apiError(400, 'invalid_request', 'taskSource.datasetId must identify a custom application dataset');
  }
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || Object.entries(fields).some(([key, path]) =>
    !taskFields.some(field => field === key) || typeof path !== 'string' || path.length > 128 ||
    !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(path) ||
    path.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part)))) {
    throw apiError(400, 'invalid_request', 'taskSource.fields must map task fields to dotted record paths');
  }
  return { datasetId, fields };
}

export function readTaskSourceField(data: Record<string, unknown>, path?: string): unknown {
  if (!path) return undefined;
  let value: unknown = data;
  for (const part of path.split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) return undefined;
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}
