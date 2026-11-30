// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from 'vitest';
import { packScheduleLanes } from '../src/components/ScheduleTimeline';

const fallback = new Date(2026, 10, 24).getTime();

function task(id: string, startDate: string, endDate: string) {
  return { id, title: id, status: 'todo', startDate, endDate };
}

describe('packScheduleLanes', () => {
  it('stacks overlapping tasks into separate lanes inside one operator row', () => {
    const { placed, lanes } = packScheduleLanes([
      task('a', '2026-11-24', '2026-11-27'),
      task('b', '2026-11-25', '2026-11-26'),
      task('c', '2026-11-24', '2026-11-26'),
    ], fallback);

    expect(lanes).toBe(3);
    expect(placed.map((entry) => entry.lane).sort()).toEqual([0, 1, 2]);
  });

  it('reuses a lane when tasks do not overlap', () => {
    const { placed, lanes } = packScheduleLanes([
      task('a', '2026-11-24', '2026-11-25'),
      task('b', '2026-11-26', '2026-11-28'),
      task('c', '2026-11-29', '2026-11-30'),
    ], fallback);

    expect(lanes).toBe(1);
    expect(placed.every((entry) => entry.lane === 0)).toBe(true);
  });

  it('treats the end date as inclusive when checking overlap', () => {
    const { placed, lanes } = packScheduleLanes([
      task('a', '2026-11-24', '2026-11-25'),
      task('b', '2026-11-25', '2026-11-26'),
    ], fallback);

    expect(lanes).toBe(2);
    expect(placed.map((entry) => entry.lane).sort()).toEqual([0, 1]);
  });
});
