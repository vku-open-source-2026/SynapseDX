// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from 'vitest';
import {
  formatEnumLabel,
  formatFieldLabel,
  formatWorkspaceNavLabel,
} from '../src/lib/lcdpFormat';

describe('lcdpFormat', () => {
  it('formats dotted, snake_case, kebab-case, and camelCase field labels with acronyms', () => {
    expect(formatFieldLabel('city.incidents')).toBe('City · Incidents');
    expect(formatFieldLabel('createdAt')).toBe('Created At');
    expect(formatFieldLabel('datasetId')).toBe('Dataset ID');
    expect(formatFieldLabel('iot_sensor_id')).toBe('IoT Sensor ID');
    expect(formatFieldLabel('gis-layer-url')).toBe('GIS Layer URL');
    expect(formatFieldLabel('sos.eop_kpi')).toBe('SOS · EOP KPI');
  });

  it('formats enum/status/role tokens while preserving IDs, emails, URLs, and prose', () => {
    expect(formatEnumLabel('in_progress')).toBe('In Progress');
    expect(formatEnumLabel('pending_review')).toBe('Pending Review');
    expect(formatEnumLabel('awaiting_parts')).toBe('Awaiting Parts');
    expect(formatEnumLabel('incident_commander')).toBe('Incident Commander');
    expect(formatEnumLabel('todo')).toBe('To Do');
    expect(formatEnumLabel('doing')).toBe('Doing');
    expect(formatEnumLabel('done')).toBe('Done');
    expect(formatEnumLabel('count')).toBe('Count');
    expect(formatEnumLabel('average')).toBe('Average');
    expect(formatEnumLabel('none')).toBe('None');
    expect(formatEnumLabel('admin')).toBe('Admin');
    expect(formatEnumLabel('technician')).toBe('Technician');

    expect(formatEnumLabel('user@example.com')).toBe('user@example.com');
    expect(formatEnumLabel('https://synapsedx.sbs/docs')).toBe('https://synapsedx.sbs/docs');
    expect(formatEnumLabel('inc-102')).toBe('inc-102');
    expect(formatEnumLabel('2026-11-28')).toBe('2026-11-28');
    expect(formatEnumLabel('Under Review')).toBe('Under Review');
    expect(formatEnumLabel(null)).toBe('—');
  });

  it('strips City/Emergency prefix and capitalizes only the leading letter', () => {
    expect(formatWorkspaceNavLabel('City alert center')).toBe('Alert center');
    expect(formatWorkspaceNavLabel('Emergency response overview')).toBe('Response overview');
    expect(formatWorkspaceNavLabel('Emergency EOP console')).toBe('EOP console');
    expect(formatWorkspaceNavLabel('City GIS workspace')).toBe('GIS workspace');
  });
});
