// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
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
import { MODULE_CATALOG } from './capability-catalog';
export { MODULE_CATALOG } from './capability-catalog';


const COMPONENTS = {
  chat: ChatWorkspace,
  inbox: InboxModule,
  workspace: WorkspaceModule,
  drive: DriveModule,
  tasks: TasksModule,
  forms: FormsModule,
  projects: ProjectsModule,
  people: PeopleModule,
  reports: ReportsModule,
  quality: QualityModule,
  ocr: OcrModule,
  assistant: AssistantModule,
  agents: AgentsModule,
} satisfies Record<(typeof MODULE_CATALOG)[number]['id'], unknown>;

export function CapabilityModule({ module, product = 'city', datasetId }: {
  module: string;
  product?: string;
  datasetId?: string;
}) {
  const uiCopy = useWorkspaceText();
  const client = useMemo(() => new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}}), [product]);
  const entry = MODULE_CATALOG.find((item) => item.id === module);
  if (!entry) return <p role="alert">{uiCopy("This capability is unavailable.")}</p>;
  const Component = COMPONENTS[entry.id] as ComponentType<{ product?: string; datasetId?: string }>;
  return <QueryClientProvider client={client}><Component product={product} datasetId={datasetId} /></QueryClientProvider>;
}
