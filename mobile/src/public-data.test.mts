// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSnapshot, snapshotStatus } from './public-data.ts';

test('restores a saved snapshot and displays its availability after a restart', () => {
  const first = { summary: 'Public snapshot', entries: [{ id: 'one', title: 'One' }], updatedAt: 100_000 };
  assert.deepEqual(readSnapshot(JSON.stringify(first), 200_000), first);
  assert.equal(snapshotStatus(first, true, false, null).label, 'Ngoại tuyến · Dữ liệu đã lưu');
  assert.equal(snapshotStatus(first, false, true, 200_000).stale, true);
  assert.equal(snapshotStatus(first, false, false, 200_000).label, 'Đã cập nhật');
});

test('rejects expired and malformed snapshots and labels a failed lookup unavailable', () => {
  assert.equal(readSnapshot('{"summary":"old","entries":[],"updatedAt":1}', 8 * 24 * 60 * 60_000), null);
  assert.equal(readSnapshot('{"bad":42}'), null);
  assert.equal(snapshotStatus(null, false, true, 200_000).label, 'Dịch vụ không khả dụng');
});
