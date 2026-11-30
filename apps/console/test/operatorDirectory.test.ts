// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from 'vitest';
import {
  assigneeLabel,
  buildOperatorOptions,
  groupTasksByAssignee,
  matchesAssignee,
  summarizeAssignees,
} from '../src/lib/operatorDirectory';

const cityUsers = [
  { id: 'user-1', data: { username: 'technician1', full_name: 'Nguyễn Văn An', role: 'technician', status: 'active' } },
  { id: 'user-2', data: { username: 'operator1', full_name: 'Operator One', role: 'operator', status: 'active' } },
  { id: 'user-3', data: { username: 'citizen1', full_name: 'Citizen One', role: 'citizen', status: 'active' } },
  { id: 'user-4', data: { username: 'admin1', full_name: 'Admin One', role: 'admin', status: 'active' } },
  { id: 'user-5', data: { username: 'retired-tech', full_name: 'Retired Tech', role: 'technician', status: 'deleted' } },
];

describe('operatorDirectory', () => {
  it('offers only active operators/technicians, with readable names', () => {
    const options = buildOperatorOptions([], cityUsers);
    expect(options.map((option) => option.value).sort()).toEqual(['operator1', 'technician1']);
    expect(options.map((option) => option.label).sort()).toEqual(['Nguyễn Văn An', 'Operator One']);
  });

  it('keeps legacy assignee aliases but never offers them for new assignment', () => {
    const options = buildOperatorOptions([], cityUsers);
    const tech = options.find((option) => option.value === 'technician1')!;
    expect(matchesAssignee('TECHNICIAN1', tech.aliases)).toBe(true);
    expect(matchesAssignee('user-1', tech.aliases)).toBe(true);
    expect(assigneeLabel('technician1', options)).toBe('Nguyễn Văn An');
    expect(assigneeLabel('user-1', options)).toBe('Nguyễn Văn An');
    expect(assigneeLabel('doi-iot', options)).toBe('doi-iot');
  });

  it('groups legacy workload under the resolved operator and includes zero-task operators', () => {
    const options = buildOperatorOptions([], cityUsers);
    const stats = summarizeAssignees([
      { id: 'a', title: 'A', status: 'todo', assignee: 'technician1', estimateHours: 4 },
      { id: 'b', title: 'B', status: 'doing', assignee: 'user-1', estimateHours: 6 },
      { id: 'c', title: 'C', status: 'done', assignee: 'citizen1' },
    ], options);
    expect(stats).toHaveLength(2);
    const tech = stats.find((entry) => entry.value === 'technician1');
    expect(tech?.total).toBe(2);
    expect(tech?.todo).toBe(1);
    expect(tech?.doing).toBe(1);
    expect(tech?.hours).toBe(10);
    expect(tech?.label).toBe('Nguyễn Văn An');
    expect(stats.find((entry) => entry.value === 'operator1')?.total).toBe(0);
    expect(stats.some((entry) => entry.value === 'citizen1')).toBe(false);
  });

  it('builds one swimlane per assignee, with unassigned and legacy rows kept separate', () => {
    const options = buildOperatorOptions([], cityUsers);
    const groups = groupTasksByAssignee([
      { id: 'a', title: 'A', status: 'todo', assignee: 'technician1', startDate: '2026-11-24', endDate: '2026-11-26' },
      { id: 'b', title: 'B', status: 'doing', assignee: 'user-1', startDate: '2026-11-25', endDate: '2026-11-27' },
      { id: 'c', title: 'C', status: 'todo', assignee: '', startDate: '2026-11-24', endDate: '2026-11-24' },
      { id: 'd', title: 'D', status: 'doing', assignee: 'doi-iot', startDate: '2026-11-25', endDate: '2026-11-28' },
    ], options);

    expect(groups.map((group) => group.value)).toEqual(['technician1', 'legacy:doi-iot', 'unassigned']);
    const tech = groups.find((group) => group.value === 'technician1');
    expect(tech?.label).toBe('Nguyễn Văn An');
    expect(tech?.items.map((task) => task.id)).toEqual(['a', 'b']);
    expect(groups.some((group) => group.value === 'operator1')).toBe(false);
  });
});
