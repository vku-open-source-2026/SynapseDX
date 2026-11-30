// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InboxModule } from '../../pages/admin/modules/InboxModule';
import { WorkspaceModule } from '../../pages/admin/modules/WorkspaceModule';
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
    id: 'inbox',
    label: 'Inbox',
    lane: 'H',
    icon: 'inbox',
    description: 'Messages and team collaboration',
    component: InboxModule,
  },
  {
    id: 'workspace',
    label: 'Workspace & wiki',
    lane: 'H',
    icon: 'book-open',
    description: 'Knowledge, pages and PARA folders',
    component: WorkspaceModule,
  },
  {
    id: 'tasks',
    label: 'Tasks',
    lane: 'H',
    icon: 'clipboard-check',
    description: 'Your app team’s task board',
    component: TasksModule,
  },
  {
    id: 'reports',
    label: 'Reports',
    lane: 'D',
    icon: 'bar-chart',
    description: 'Reports and business intelligence',
    component: ReportsModule,
  },
  {
    id: 'quality',
    label: 'Data quality',
    lane: 'D',
    icon: 'shield-check',
    description: 'Validation, contracts and lineage rules',
    component: QualityModule,
  },
  {
    id: 'forms',
    label: 'Forms & process',
    lane: 'P',
    icon: 'file-check',
    description: 'Forms, approvals and processes',
    component: FormsModule,
  },
  {
    id: 'projects',
    label: 'Projects',
    lane: 'P',
    icon: 'folder-kanban',
    description: 'Portfolio, milestones and capacity',
    component: ProjectsModule,
  },
  {
    id: 'people',
    label: 'People & KPIs',
    lane: 'P',
    icon: 'users',
    description: 'People, goals and performance',
    component: PeopleModule,
  },
  {
    id: 'assistant',
    label: 'Assistant',
    lane: 'I',
    icon: 'bot',
    description: 'Ask questions and find knowledge',
    component: AssistantModule,
  },
  {
    id: 'agents',
    label: 'Agents',
    lane: 'I',
    icon: 'sparkles',
    description: 'Manage intelligent agents',
    component: AgentsModule,
  },
  {
    id: 'ocr',
    label: 'OCR queue',
    lane: 'I',
    icon: 'scan-text',
    description: 'Document extraction and human review',
    component: OcrModule,
  },
] as const satisfies readonly {
  id: string;
  label: string;
  lane: 'H' | 'D' | 'P' | 'I';
  icon: WorkspaceIconName;
  description: string;
  component: unknown;
}[];
export function CapabilityModule({ module, product = 'city' }: { module: string; product?: string }) {
  const client = useMemo(() => new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}), [product]);
  const entry = MODULE_CATALOG.find((item) => item.id === module);
  if (!entry) return <p role="alert">This capability is unavailable.</p>;
  const Component = entry.component;
  return <QueryClientProvider client={client}><Component /></QueryClientProvider>;
}
