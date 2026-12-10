// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadConfig } from './config';
import { COLLECTIONS } from './platform';

test('the managed platform manifest covers the default SynapseDX resources', () => {
  const { apiVersion, resources } = JSON.parse(readFileSync(
    resolve(__dirname, '../../../../infra/platform/synapsedx.json'), 'utf8',
  )) as { apiVersion: string; resources: { kind: string; name: string; spec: Record<string, unknown> }[] };
  const config = loadConfig({ NODE_ENV: 'test' });
  assert.equal(apiVersion, 'synapseone.space/v1');
  assert.deepEqual(
    resources.filter(({ kind }) => kind === 'BaseCollection').map(({ name }) => name).sort(),
    [...new Set(Object.values(COLLECTIONS))].sort(),
  );
  assert.deepEqual(resources.filter(({ kind }) => kind === 'Queue'), [{
    kind: 'Queue', name: config.eventsQueue, spec: { maxAttempts: 8, visibilityTimeoutSeconds: 30 },
  }]);
  assert.deepEqual(resources.filter(({ kind }) => kind === 'StreamTopic'), [{
    kind: 'StreamTopic', name: config.eventsStream, spec: { maxLen: 100000, retentionMs: 604800000 },
  }]);
});
