// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
export const PARA_WORKFLOW_LIBRARY = 'area:workflows';

export const SOS_PARA_REPORTS = 'arch:sos-reports';

export const SOS_PARA_FEEDS = 'area:sos:hazard-feeds';

export const SOS_CRAWLER_REFERENCES = [
  { id: 'kttv-warnings', title: 'Cảnh báo KTTV đã thu thập', subtitle: 'Bản ghi từ NCHMF và VNDMS' },
  { id: 'kttv-bulletins', title: 'Kho bản tin KTTV', subtitle: 'Bản tin gốc và PDF đã lập chỉ mục' },
] as const;
