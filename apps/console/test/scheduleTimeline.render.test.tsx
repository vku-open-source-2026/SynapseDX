// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScheduleTimeline } from '../src/components/ScheduleTimeline';

function laneTops(html: string): string[] {
  return [...html.matchAll(/top:(\d+)px/g)].map((match) => match[1]);
}

describe('ScheduleTimeline', () => {
  it('renders a day column header and stacks overlapping tasks in separate lanes', () => {
    const html = renderToStaticMarkup(
      <ScheduleTimeline
        groups={[
          {
            value: 'technician1',
            label: 'Nguyễn Văn An',
            role: 'technician',
            items: [
              { id: 'a', title: 'Vá đường', status: 'doing', startDate: '2026-11-24', endDate: '2026-11-27' },
              { id: 'b', title: 'Kiểm tra cống', status: 'todo', startDate: '2026-11-25', endDate: '2026-11-26' },
            ],
          },
        ]}
      />,
    );

    expect(html).toContain('Nguyễn Văn An');
    expect(html).toContain('Vá đường');
    expect(html).toMatch(/font-mono text-\[10px\]">\d{2}\/\d{2}</);
    expect(new Set(laneTops(html)).size).toBe(2);
  });

  it('keeps sequential tasks on the same lane', () => {
    const html = renderToStaticMarkup(
      <ScheduleTimeline
        groups={[
          {
            value: 'technician1',
            label: 'Nguyễn Văn An',
            role: 'technician',
            items: [
              { id: 'a', title: 'Vá đường', status: 'done', startDate: '2026-11-24', endDate: '2026-11-25' },
              { id: 'b', title: 'Kiểm tra cống', status: 'todo', startDate: '2026-11-26', endDate: '2026-11-27' },
            ],
          },
        ]}
      />,
    );

    expect(new Set(laneTops(html)).size).toBe(1);
  });

  it('shows the empty hint when no task has dates', () => {
    const html = renderToStaticMarkup(<ScheduleTimeline groups={[{ value: 'technician1', label: 'Nguyễn Văn An', items: [] }]} />);
    expect(html).toContain('Chưa có task nào có ngày');
  });
});
