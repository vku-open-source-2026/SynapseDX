// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

import type { DssRow } from './dss-metrics';

export const DSS_DEMO_SOURCE = {
  id: 'dss-demo',
  label: 'Dữ liệu demo · Điều phối hạ tầng',
};

export const DSS_DEMO_SOVEREIGNTY = {
  structuredCount: 42,
  unstructuredCount: 28,
  openFormatResourcesPct: 92,
  nonOpenFormatResourcesCount: 2,
  wormLockedCount: 12,
  legalSnapshotsCount: 4,
  qualityRunsTotal: 24,
  qualityRunsPassed: 22,
};

const teams = [
  { category: 'Thoát nước', assignee: 'Minh Anh', tasks: ['Khơi thông cửa thu nước', 'Kiểm tra hố ga', 'Nạo vét tuyến cống'] },
  { category: 'Cơ điện', assignee: 'Quốc Bảo', tasks: ['Chạy thử máy bơm dự phòng', 'Kiểm tra tủ điều khiển', 'Thay phao báo mực nước'] },
  { category: 'Giao thông', assignee: 'Thu Hà', tasks: ['Bổ sung biển cảnh báo', 'Kiểm tra điểm ngập đường bộ', 'Khôi phục đèn tín hiệu'] },
  { category: 'Chiếu sáng', assignee: 'Văn Nam', tasks: ['Thay bộ đèn hỏng', 'Đo điện trở tiếp địa', 'Kiểm tra tủ chiếu sáng'] },
  { category: 'Quan trắc', assignee: 'Hải Yến', tasks: ['Hiệu chuẩn cảm biến mực nước', 'Kiểm tra trạm đo mưa', 'Khôi phục kết nối trạm đo'] },
];
const locations = ['khu Bắc', 'khu Đông', 'khu Tây', 'khu Nam', 'khu Trung tâm'];
const priorities = ['medium', 'low', 'high', 'medium', 'urgent', 'medium', 'high', 'low'];
const dailyVolumes = [6, 9, 5, 11, 8, 9, 7, 10, 6, 12, 8, 9, 6, 8];
const hour = 3_600_000;
const day = 24 * hour;

export function demoDssRows(now: number, slaHours: number): DssRow[] {
  const today = Math.floor(now / day);
  const rows: DssRow[] = [];

  for (let current = today - 41; current <= today; current++) {
    for (let index = 0; index < dailyVolumes[current % dailyVolumes.length]; index++) {
      const seed = current * 13 + index;
      const team = teams[(index + current * 2) % teams.length];
      const createdMs = current * day + (index + 2) * hour;
      if (createdMs > now) break;
      const cycleHours = seed % 7 === 0 ? 60 + seed % 30 : 6 + (seed * 7 % 44);
      const proposedClose = createdMs + cycleHours * hour;
      const closedMs = seed % 11 !== 0 && proposedClose <= now ? proposedClose : undefined;
      const createdAt = new Date(createdMs).toISOString();
      const closedAt = closedMs === undefined ? undefined : new Date(closedMs).toISOString();
      const status = closedAt ? 'done' : ['doing', 'todo', 'pending'][seed % 3];
      const currentLagHours = Math.round(((closedMs ?? now) - createdMs) / hour);

      rows.push({
        id: `DEMO-${createdAt.slice(0, 10).replace(/-/g, '')}-${String(index + 1).padStart(2, '0')}`,
        title: `${team.tasks[(index + current) % team.tasks.length]} · ${locations[(seed + current) % locations.length]}`,
        assignee: team.assignee,
        priority: priorities[(seed + current) % priorities.length],
        category: team.category,
        status,
        createdAt,
        updatedAt: closedAt ?? createdAt,
        closedAt,
        handlingNote: closedAt ? 'Đã nghiệm thu hiện trường' : status === 'pending' ? 'Đang chờ xác nhận phương án' : 'Theo dõi tại giao ban',
        currentLagHours,
        slaBreached: !closedAt && currentLagHours > slaHours,
        createdMs,
      });
    }
  }

  return rows;
}
