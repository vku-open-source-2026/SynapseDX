// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Saved workflow artifact list (metadata only; graphs load on selection). */
import { useMemo, useState } from 'react';
import { Search, Workflow } from 'lucide-react';
import { relativeTime } from '../../lib/format';
import { Pill, Skeleton, TableShell, Td, Th, Thead, Tr, inputClassName } from '../ui';
import type { WorkflowArtifactSummary } from './workflow-artifact-model';

function stateTone(artifact: WorkflowArtifactSummary): 'ok' | 'warn' | 'bad' | 'neutral' {
  if (artifact.syncState === 'failed') return 'bad';
  if (artifact.syncState === 'pending') return 'warn';
  return artifact.active ? 'ok' : 'neutral';
}

function stateLabel(artifact: WorkflowArtifactSummary): string {
  if (artifact.syncState === 'failed') return 'needs reconcile';
  if (artifact.syncState === 'pending') return 'updating';
  return artifact.active ? 'active' : 'inactive';
}

export function WorkflowArtifactList({
  items,
  total,
  loading,
  selectedId,
  onSelect,
}: {
  items: WorkflowArtifactSummary[];
  total: number;
  loading: boolean;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (activeOnly && !item.active) return false;
      if (!q) return true;
      return `${item.name} ${item.workflowId}`.toLowerCase().includes(q);
    });
  }, [items, query, activeOnly]);

  if (loading) {
    return (
      <div className="space-y-2 p-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (!items.length) {
    return (
      <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
        <Workflow className="text-slate-300 dark:text-slate-600" size={28} />
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">No saved workflow artifacts</p>
        <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
          Import an exported workflow bundle or snapshot a Tier-1 workflow above.
        </p>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-xs text-slate-500 dark:border-[#1f2c40] dark:text-slate-400">
        <div className="relative min-w-[180px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter workflows…"
            aria-label="Filter workflows"
            className={`${inputClassName} py-1.5 pl-8 text-xs`}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(e) => setActiveOnly(e.target.checked)}
          />
          Active only
        </label>
        <span className="tabular-nums">{filtered.length}/{total} artifacts</span>
      </div>
      <TableShell>
        <Thead>
          <Th className="px-2.5 py-2">Workflow</Th>
          <Th className="px-2.5 py-2">State</Th>
          <Th className="px-2.5 py-2">Rev</Th>
          <Th className="px-2.5 py-2">Nodes</Th>
          <Th className="px-2.5 py-2">Secrets</Th>
          <Th className="px-2.5 py-2">Updated</Th>
        </Thead>
        <tbody>
          {filtered.map((artifact) => (
            <Tr
              key={artifact.id}
              className={selectedId === artifact.id ? 'bg-sky-50/70 dark:bg-sky-950/30' : undefined}
            >
              <Td className="max-w-[155px] px-2.5 py-2">
                <button
                  type="button"
                  className="group max-w-full text-left"
                  onClick={() => onSelect(artifact.id)}
                >
                  <span className="block truncate text-sm font-semibold text-slate-800 group-hover:text-teal-600 dark:text-slate-100">
                    {artifact.name}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {artifact.workflowId}
                  </span>
                </button>
              </Td>
              <Td className="whitespace-nowrap px-2.5 py-2"><Pill tone={stateTone(artifact)}>{stateLabel(artifact)}</Pill></Td>
              <Td className="whitespace-nowrap px-2.5 py-2">
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  v{artifact.revision}
                </span>
              </Td>
              <Td className="whitespace-nowrap px-2.5 py-2">
                <span className="rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                  {artifact.nodeCount}
                </span>
              </Td>
              <Td className="whitespace-nowrap px-2.5 py-2 font-mono text-xs">{artifact.credentialRedactions.length}</Td>
              <Td className="whitespace-nowrap px-2.5 py-2 text-xs text-slate-500 dark:text-slate-400">{relativeTime(artifact.updatedAt)}</Td>
            </Tr>
          ))}
        </tbody>
      </TableShell>
    </div>
  );
}
