// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo, type ComponentType } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatWorkspace } from './ChatWorkspace';
import { InboxModule } from '../../pages/admin/modules/InboxModule';
import { WorkspaceModule } from '../../pages/admin/modules/WorkspaceModule';
import { DriveModule } from '../../pages/admin/modules/DriveModule';
import { PeopleModule } from '../../pages/admin/modules/PeopleModule';
import { ProjectsModule } from '../../pages/admin/modules/ProjectsModule';
import { TasksModule } from '../../pages/admin/modules/TasksModule';
import { FormsModule } from '../../pages/admin/modules/FormsModule';
import { ReportsModule } from '../../pages/admin/modules/ReportsModule';
import { QualityModule } from '../../pages/admin/modules/QualityModule';
import { OcrModule } from '../../pages/admin/modules/OcrModule';
import { AgentsModule } from '../../pages/admin/modules/AgentsModule';
import { AssistantModule } from '../../pages/admin/modules/AssistantModule';
import type { WorkspaceIconName } from '../../lib/workspaceIcons';

export const MODULE_CATALOG = [
  {
    id: 'chat',
    label: 'Chat & Hộp thư',
    lane: 'H',
    icon: 'message-square',
    description: 'Nhắn tin nội bộ, nhóm điều phối, tag @member & chia sẻ tài nguyên qua SynapseStream',
    component: ChatWorkspace,
  },
  {
    id: 'inbox',
    label: 'Inbox',
    lane: 'H',
    icon: 'inbox',
    description: 'Messages, mentions and team collaboration',
    component: InboxModule,
  },
  {
    id: 'workspace',
    label: 'Workspace & wiki',
    lane: 'H',
    icon: 'book-open',
    description: 'Knowledge, SOP pages, PARA folders and RAG sync',
    component: WorkspaceModule,
  },
  {
    id: 'drive',
    label: 'P.A.R.A Data Hub & Drive',
    lane: 'D',
    icon: 'folder-open',
    description: 'Kho tài sản dữ liệu toàn hệ thống theo P.A.R.A (Files · Datasets · Wiki · Forms · Reports · Archive WORM)',
    component: DriveModule,
  },
  {
    id: 'tasks',
    label: 'Tasks',
    lane: 'H',
    icon: 'clipboard-check',
    description: 'Kanban task board, schedule and operator assignment',
    component: TasksModule,
  },
  {
    id: 'forms',
    label: 'Forms & process',
    lane: 'P',
    icon: 'file-check',
    description: 'Dynamic forms validation, HITL processes and running instances',
    component: FormsModule,
  },
  {
    id: 'projects',
    label: 'Projects',
    lane: 'P',
    icon: 'folder-kanban',
    description: 'Portfolio, HITL stage gates and timesheet capacity',
    component: ProjectsModule,
  },
  {
    id: 'people',
    label: 'People & KPIs',
    lane: 'P',
    icon: 'users',
    description: 'Directory, KPI goal check-ins and operator workload',
    component: PeopleModule,
  },
  {
    id: 'reports',
    label: 'Reports',
    lane: 'D',
    icon: 'bar-chart',
    description: 'Saved analytics queries, dashboards and CSV export',
    component: ReportsModule,
  },
  {
    id: 'quality',
    label: 'Data quality',
    lane: 'D',
    icon: 'shield-check',
    description: 'Dataset contracts, validation rules and quality gate runs',
    component: QualityModule,
  },
  {
    id: 'ocr',
    label: 'OCR queue',
    lane: 'I',
    icon: 'scan-text',
    description: 'Phân loại tài liệu, bóc tách công điện thành Task, đọc hóa đơn duyệt HITL & bảng kê cập nhật Tài sản',
    component: OcrModule,
  },
  {
    id: 'assistant',
    label: 'Assistant',
    lane: 'I',
    icon: 'bot',
    description: 'Grounded RAG assistant, knowledge indexing and citations',
    component: AssistantModule,
  },
  {
    id: 'agents',
    label: 'Agents',
    lane: 'I',
    icon: 'sparkles',
    description: 'Governed AI agent registry and safety kill switch',
    component: AgentsModule,
  },
] as const satisfies readonly {
  id: string;
  label: string;
  lane: 'H' | 'P' | 'D' | 'I';
  icon: WorkspaceIconName;
  description: string;
  component: unknown;
}[];
export function CapabilityModule({ module, product = 'city' }: { module: string; product?: string }) {
  const client = useMemo(() => new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}), [product]);
  const entry = MODULE_CATALOG.find((item) => item.id === module);
  if (!entry) return <p role="alert">This capability is unavailable.</p>;
  const Component = entry.component as ComponentType<{ product?: string }>;
  return <QueryClientProvider client={client}><Component product={product} /></QueryClientProvider>;
}
