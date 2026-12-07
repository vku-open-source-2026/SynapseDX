// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { WorkspaceIconName } from '../../lib/workspaceIcons';

export const MODULE_CATALOG = [
  {
    id: 'chat',
    label: 'Chat & Hộp thư',
    lane: 'H',
    icon: 'message-square',
    description: 'Nhắn tin nội bộ, nhóm điều phối, tag @member & chia sẻ tài nguyên qua SynapseStream',
  },
  {
    id: 'inbox',
    label: 'Inbox',
    lane: 'H',
    icon: 'inbox',
    description: 'Messages, mentions and team collaboration',
  },
  {
    id: 'workspace',
    label: 'Workspace & wiki',
    lane: 'H',
    icon: 'book-open',
    description: 'Knowledge, SOP pages, PARA folders and RAG sync',
  },
  {
    id: 'drive',
    label: 'P.A.R.A Data Hub & Drive',
    lane: 'D',
    icon: 'folder-open',
    description: 'Kho tài sản dữ liệu toàn hệ thống theo P.A.R.A (Files · Datasets · Wiki · Forms · Reports · Archive WORM)',
  },
  {
    id: 'tasks',
    label: 'Tasks',
    lane: 'H',
    icon: 'clipboard-check',
    description: 'Kanban task board, schedule and operator assignment',
  },
  {
    id: 'forms',
    label: 'Forms & process',
    lane: 'P',
    icon: 'file-check',
    description: 'Dynamic forms validation, HITL processes and running instances',
  },
  {
    id: 'projects',
    label: 'Projects',
    lane: 'P',
    icon: 'folder-kanban',
    description: 'Portfolio, HITL stage gates and timesheet capacity',
  },
  {
    id: 'people',
    label: 'People & KPIs',
    lane: 'P',
    icon: 'users',
    description: 'Directory, KPI goal check-ins and operator workload',
  },
  {
    id: 'reports',
    label: 'Reports',
    lane: 'D',
    icon: 'bar-chart',
    description: 'Saved analytics queries, dashboards and CSV export',
  },
  {
    id: 'quality',
    label: 'Data quality',
    lane: 'D',
    icon: 'shield-check',
    description: 'Dataset contracts, validation rules and quality gate runs',
  },
  {
    id: 'ocr',
    label: 'OCR queue',
    lane: 'I',
    icon: 'scan-text',
    description: 'Phân loại tài liệu, bóc tách công điện thành Task, đọc hóa đơn duyệt HITL & bảng kê cập nhật Tài sản',
  },
  {
    id: 'assistant',
    label: 'Assistant',
    lane: 'I',
    icon: 'bot',
    description: 'Grounded RAG assistant, knowledge indexing and citations',
  },
  {
    id: 'agents',
    label: 'Agents',
    lane: 'I',
    icon: 'sparkles',
    description: 'Governed AI agent registry and safety kill switch',
  },
] as const satisfies readonly {
  id: string;
  label: string;
  lane: 'H' | 'P' | 'D' | 'I';
  icon: WorkspaceIconName;
  description: string;
}[];
