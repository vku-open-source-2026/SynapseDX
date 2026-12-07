// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

import type { HpdiScores } from '../hpdi-method';
import type { DssRow } from './dss-metrics';

export const DSS_TASK_SOURCE = { id: 'tasks', label: 'Công việc và dự án' };

const DSS_DEMO_SOURCE = {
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

const cityTeams = [
  { category: 'Thoát nước', assignee: 'Minh Anh', tasks: ['Khơi thông cửa thu nước', 'Kiểm tra hố ga', 'Nạo vét tuyến cống'] },
  { category: 'Cơ điện', assignee: 'Quốc Bảo', tasks: ['Chạy thử máy bơm dự phòng', 'Kiểm tra tủ điều khiển', 'Thay phao báo mực nước'] },
  { category: 'Giao thông', assignee: 'Thu Hà', tasks: ['Bổ sung biển cảnh báo', 'Kiểm tra điểm ngập đường bộ', 'Khôi phục đèn tín hiệu'] },
  { category: 'Chiếu sáng', assignee: 'Văn Nam', tasks: ['Thay bộ đèn hỏng', 'Đo điện trở tiếp địa', 'Kiểm tra tủ chiếu sáng'] },
  { category: 'Quan trắc', assignee: 'Hải Yến', tasks: ['Hiệu chuẩn cảm biến mực nước', 'Kiểm tra trạm đo mưa', 'Khôi phục kết nối trạm đo'] },
];
const sosTeams = [
  { category: 'Sơ tán', assignee: 'Tổ sơ tán', tasks: ['Xác minh tuyến sơ tán', 'Cập nhật số hộ cần hỗ trợ', 'Kiểm tra lối vào điểm tập kết'] },
  { category: 'Y tế', assignee: 'Tổ y tế', tasks: ['Kiểm kê túi sơ cứu', 'Xác minh phương tiện trực', 'Cập nhật điểm sơ cứu'] },
  { category: 'Hậu cần', assignee: 'Tổ hậu cần', tasks: ['Kiểm kê nước uống', 'Xác minh sức chứa điểm trú', 'Chuẩn bị vật tư dự phòng'] },
  { category: 'Thông tin', assignee: 'Tổ thông tin', tasks: ['Kiểm tra bộ đàm', 'Soạn bản tin diễn tập', 'Xác minh đầu mối liên lạc'] },
];

export function demoDssScenario(product?: string) {
  const sos = product === 'sos';
  const teams = sos ? sosTeams : cityTeams;
  const hpdiScores: HpdiScores = sos ? [48, 22, 18, 12] : [37, 23, 24, 16];
  return {
    source: sos ? { id: DSS_DEMO_SOURCE.id, label: 'Dữ liệu demo · Diễn tập ứng phó ngập' } : DSS_DEMO_SOURCE,
    teams,
    hpdiScores,
    note: sos
      ? 'Ghi chú diễn tập ứng phó ngập. Tổ sơ tán xác minh tuyến sơ tán khu Bắc trước 15 giờ. Tổ hậu cần kiểm tra sức chứa điểm trú khu Đông. Cần kiểm tra bộ đàm dự phòng trong ca chiều.'
      : 'Biên bản giao ban giả lập. Tổ thoát nước kiểm tra hố ga khu Bắc trước 15 giờ. Tổ cơ điện chạy thử máy bơm dự phòng tại khu Đông. Cần bổ sung biển cảnh báo ở điểm ngập đường bộ.',
    resources: [
      ...teams.map((team, index) => ({
        id: 'demo-team-' + index, name: team.assignee, skills: [team.category], capacity: index === 0 ? 1 : 3, available: index !== teams.length - 1,
      })),
      { id: 'demo-reserve', name: 'Tổ dự phòng', skills: teams.slice(0, 2).map(team => team.category), capacity: 2, available: true },
    ],
  };
}

const locations = ['khu Bắc', 'khu Đông', 'khu Tây', 'khu Nam', 'khu Trung tâm'];
const priorities = ['medium', 'low', 'high', 'medium', 'urgent', 'medium', 'high', 'low'];
const dailyVolumes = [6, 9, 5, 11, 8, 9, 7, 10, 6, 12, 8, 9, 6, 8];
const hour = 3_600_000;
const day = 24 * hour;

export function demoDssRows(now: number, slaHours: number, { teams } = demoDssScenario()): DssRow[] {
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
        requiredSkills: [team.category],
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
