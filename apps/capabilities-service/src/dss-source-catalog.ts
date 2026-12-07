// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { HpdiScores } from './hpdi-method';

export const DSS_TASK_SOURCE = { id: 'tasks', label: 'Công việc và dự án' };
export const DSS_DEMO_OPTION = { id: ':demo', label: 'Dữ liệu mô phỏng' };

export const DSS_DATASET_SOURCES = [
  { id: 'city-incidents', name: 'Sự cố hạ tầng · City' },
  { id: 'sos-emergency-events', name: 'Sự kiện khẩn cấp · SOS' },
] as const;

export const DSS_DEMO_HPDI: Record<'city' | 'sos', HpdiScores> = {
  city: [37, 23, 24, 16],
  sos: [48, 22, 18, 12],
};
