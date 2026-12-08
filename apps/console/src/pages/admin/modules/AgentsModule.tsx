// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Agents lane: registry, deny-by-default tool allowlists, bounded execution
 * trace, HITL approval pause/resume and safety kill switch.
 */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Play, Plus, Power, RotateCw } from 'lucide-react';
import { api } from '../../../lib/api';
import type { ParaAnswer } from '../../../../../capabilities-service/src/para-assistant-contract';
import { ParaAssistantResult } from '../../../components/workspaces/ParaAssistant';
import { paraWorkspaceHref } from '../../../lib/para-search';
import { useAuthStore } from '../../../stores/authStore';
import { formatApiError, getWorkspaceAppScope } from '../../../lib/httpClient';
import { relativeTime } from '../../../lib/format';
import { useToastStore } from '../../../stores/toastStore';
import {
  Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, Pill, Skeleton,
  SmallButton, TableShell, Thead, Th, Td, Tr, inputClassName, selectClassName,
} from '../../../components/ui';
import { Modal } from '../../../components/Modal';

const ALLOWLIST_TOOLS = [
  { id: 'rag.query', label: 'rag.query (Tra cứu RAG)' },
  { id: 'para.query', label: 'para.query (Hỏi trong thư mục PARA)' },
  { id: 'datasets.query', label: 'datasets.query (Đọc Dataset)' },
  { id: 'files.list', label: 'files.list (Liệt kê P.A.R.A Drive)' },
  { id: 'audit.verify', label: 'audit.verify (Kiểm hash-chain)' },
  { id: 'tasks.create', label: 'tasks.create (Ghi HITL)' },
  { id: 'approvals.create', label: 'approvals.create (Tạo phiếu duyệt)' },
] as const;

interface AgentRunItem {
  id: string;
  agentId: string;
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
  prompt?: string;
  approvalId?: string;
  input?: { question?: string };
  output?: string | { summary?: string; toolResults?: Array<{ tool: string; ok: boolean }> };
  trace?: Array<{ tool?: string; status?: string; detail?: string; at?: string }>;
  createdAt?: string;
}

interface AgentItem {
  id: string;
  name: string;
  model?: string;
  promptVersion?: string;
  tools?: string[];
  riskTier?: string;
}

export function AgentsModule() {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const [killFor, setKillFor] = useState<AgentItem | null>(null);
  const [busy, setBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [agentModel, setAgentModel] = useState('dx-bounded-v1');
  const [agentRisk, setAgentRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [agentTools, setAgentTools] = useState<string[]>(['rag.query', 'datasets.query', 'files.list']);
  const [createBusy, setCreateBusy] = useState(false);

  const [runFor, setRunFor] = useState<AgentItem | null>(null);
  const [runTool, setRunTool] = useState('');
  const [runPrompt, setRunPrompt] = useState('');
  const [runBusy, setRunBusy] = useState(false);
  const [runFolder, setRunFolder] = useState('');
  const [paraResult, setParaResult] = useState<ParaAnswer[]>([]);
  const product = getWorkspaceAppScope() || 'dx';
  const identity = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  const folders = useQuery({
    queryKey: ['para-hub', identity, product, 'agent-folders'],
    queryFn: () => api.get<{ nodes: { id: string; name: string; parentId?: string; source: string }[] }>('/v1/capabilities/para/tree?treeOnly=true'),
    enabled: Boolean(runFor && runTool === 'para.query'),
    retry: false,
  });
  const folderNodes = folders.data?.nodes ?? [];
  const folderPath = (node: typeof folderNodes[number]) => {
    const path = [node.name];
    for (let parent = node.parentId; parent && path.length < 20;) {
      const next = folderNodes.find(folder => folder.id === parent);
      if (!next) break;
      path.unshift(next.name);
      parent = next.parentId;
    }
    return path.join(' / ');
  };
  const [resumeBusyId, setResumeBusyId] = useState<string | null>(null);

  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: () => api.get<{ items?: AgentItem[] }>('/v1/capabilities/agents'),
    retry: false,
  });
  const runs = useQuery({
    queryKey: ['agent-runs'],
    queryFn: () => api.get<{ items?: AgentRunItem[] }>('/v1/capabilities/agent-runs'),
    retry: false,
  });

  const agentRows = (agents.data?.items ?? []).slice(0, 50);
  const runRows = (runs.data?.items ?? []).slice(0, 20);

  const createAgent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!agentName.trim() || createBusy) return;
    setCreateBusy(true);
    try {
      await api.post('/v1/capabilities/agents', {
        name: agentName.trim(),
        model: agentModel.trim() || 'dx-bounded-v1',
        promptVersion: 'v1',
        riskTier: agentRisk,
        tools: agentTools,
      });
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
      push(`Đã đăng ký Agent "${agentName.trim()}".`);
      setAgentName('');
      setCreateOpen(false);
    } catch (failure) {
      push(formatApiError(failure, 'Không thể đăng ký Agent.'), 'bad');
    } finally {
      setCreateBusy(false);
    }
  };

  const triggerRun = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!runFor || !runTool || !runPrompt.trim() || runBusy || (runTool === 'para.query' && !runFolder)) return;
    setRunBusy(true);
    try {
      const res = await api.post<{ run?: AgentRunItem; approvalId?: string; paraAnswers?: ParaAnswer[] }>(
        `/v1/capabilities/agents/${encodeURIComponent(runFor.id)}/runs`,
        { input: { question: runPrompt.trim(), title: runPrompt.trim() }, toolCalls: [{ tool: runTool, args: runTool === 'para.query' ? { folderId: runFolder } : { title: runPrompt.trim() } }] },
      );
      void queryClient.invalidateQueries({ queryKey: ['agent-runs'] });
      if (res.run?.status === 'paused' || res.approvalId) {
        push(`Agent tạm dừng chờ duyệt HITL (${res.approvalId || res.run?.approvalId}).`, 'warn');
      } else {
        push('Agent đã thực thi hoàn tất theo allowlist.');
      }
      setRunPrompt('');
      setRunFor(null);
      setParaResult(res.paraAnswers ?? []);
    } catch (failure) {
      push(formatApiError(failure, 'Không thể khởi chạy Agent.'), 'bad');
    } finally {
      setRunBusy(false);
    }
  };

  const resumeRun = async (runId: string) => {
    setResumeBusyId(runId);
    try {
      const result = await api.post<{ paraAnswers?: ParaAnswer[] }>(`/v1/capabilities/agent-runs/${encodeURIComponent(runId)}/resume`, {});
      setParaResult(result.paraAnswers ?? []);
      void queryClient.invalidateQueries({ queryKey: ['agent-runs'] });
      push('Đã tiếp tục thực thi Agent sau khi HITL phê duyệt.');
    } catch (failure) {
      push(formatApiError(failure, 'Chưa thể resume: cần duyệt HITL trước.'), 'bad');
    } finally {
      setResumeBusyId(null);
    }
  };

  const confirmKill = async () => {
    if (!killFor || busy) return;
    setBusy(true);
    try {
      await api.post(`/v1/capabilities/agents/${encodeURIComponent(killFor.id)}/kill-switch`, { enabled: true });
      push(`Kill switch enabled for "${killFor.name}".`);
      setKillFor(null);
      void queryClient.invalidateQueries({ queryKey: ['agents'] });
    } catch (failure) {
      push(formatApiError(failure, 'The kill switch could not be enabled.'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">{uiCopy("Agent registry & HITL runtime")}</h2>
          <p className="text-sm text-dx-muted">
            {uiCopy("Cơ chế deny-by-default theo allowlist tool, chặn thao tác ghi qua HITL Gate và ngắt khẩn cấp Kill switch.")}
          </p>
        </div>
        <Button variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} aria-hidden="true" /> {" "}{uiCopy("Đăng ký Agent")}
        </Button>
      </div>

      <Card className="overflow-hidden">
        {agents.isLoading ? (
          <div className="grid gap-3 px-5 py-6">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : agents.isError ? (
          <div className="px-5 py-6"><EmptyState title={uiCopy("Agents could not be loaded")} message={(agents.error as Error)?.message} action={<Button variant="primary" onClick={() => void agents.refetch()}>{uiCopy("Retry")}</Button>} /></div>
        ) : agentRows.length === 0 ? (
          <div className="px-5 py-6"><EmptyState icon={<Bot size={26} aria-hidden="true" />} title={uiCopy("No agents registered yet")} message={uiCopy("Register an agent with an explicit tool allowlist.")} /></div>
        ) : (
          <TableShell>
            <Thead><Th>{uiCopy("Agent")}</Th><Th>{uiCopy("Tools")}</Th><Th>{uiCopy("Risk")}</Th><Th>{uiCopy("Actions")}</Th></Thead>
            <tbody>
              {agentRows.map((agent) => (
                <Tr key={agent.id}>
                  <Td>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-dx-fg">{agent.name}</p>
                      <p className="text-xs text-dx-muted">{agent.model} · {agent.promptVersion}</p>
                    </div>
                  </Td>
                  <Td className="max-w-56 truncate font-mono text-xs">{(agent.tools ?? []).join(', ')}</Td>
                  <Td><Pill tone={agent.riskTier === 'high' ? 'bad' : agent.riskTier === 'medium' ? 'warn' : 'neutral'}>{agent.riskTier || 'low'}</Pill></Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <SmallButton
                        variant="primary"
                        onClick={() => {
                          setRunPrompt('');
                          setRunTool(agent.tools?.[0] || '');
                          setRunFolder('');
                          setParaResult([]);
                          setRunFor(agent);
                        }}
                      >
                        <Play size={12} aria-hidden="true" /> {" "}{uiCopy("Chạy Agent")}
                      </SmallButton>
                      <button
                        type="button"
                        data-action="agent-kill"
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300 dark:hover:bg-red-900/60"
                        onClick={() => setKillFor(agent)}
                      >
                        <Power size={12} aria-hidden="true" /> {" "}{uiCopy("Kill switch")}
                      </button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          eyebrow={uiCopy("BOUNDED RUNTIME · TRACE & HITL")}
          title={uiCopy("Nhật ký phiên chạy Agent & Cổng duyệt HITL")}
          description={uiCopy("Mọi hành động ghi (như tasks.create) sẽ tự động tạm dừng ở trạng thái paused và chờ phê duyệt HITL.")}
        />
        {runs.isLoading ? (
          <div className="px-5 py-6"><Skeleton className="h-20 w-full" /></div>
        ) : runRows.length === 0 ? (
          <div className="px-5 py-6 text-xs text-dx-muted">
            Chưa có phiên chạy Agent nào. Bấm &ldquo;Chạy Agent&rdquo; trên một Agent ở trên để thử nghiệm luồng tool-calling &amp; HITL.
          </div>
        ) : (
          <TableShell>
            <Thead>
              <Th>{uiCopy("Phiên chạy")}</Th>
              <Th>{uiCopy("Yêu cầu / Trace")}</Th>
              <Th>{uiCopy("Trạng thái")}</Th>
              <Th>{uiCopy("Thời gian")}</Th>
              <Th>{uiCopy("Thao tác")}</Th>
            </Thead>
            <tbody>
              {runRows.map((run) => {
                const agentName = agentRows.find((a) => a.id === run.agentId)?.name || run.agentId;
                return (
                  <Tr key={run.id}>
                    <Td>
                      <p className="font-semibold text-dx-fg">{agentName}</p>
                      <p className="font-mono text-[11px] text-dx-muted">#{run.id.slice(0, 8)}</p>
                    </Td>
                    <Td className="max-w-md space-y-1 text-xs">
                      <p className="truncate font-medium text-dx-fg">{run.input?.question || run.prompt || '—'}</p>
                      {typeof run.output === 'object' && run.output?.toolResults?.length ? (
                        <p className="font-mono text-[11px] text-dx-muted">
                          {uiCopy("Tools:")}{" "} {run.output.toolResults.map((t) => `${t.tool}(${t.ok ? 'ok' : 'failed'})`).join(' → ')}
                        </p>
                      ) : null}
                      {run.output ? (
                        <p className="line-clamp-2 text-[11px] text-emerald-700 dark:text-emerald-300">{typeof run.output === 'string' ? run.output : run.output.summary}</p>
                      ) : null}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone={run.status === 'completed' ? 'ok' : run.status === 'paused' ? 'warn' : run.status === 'cancelled' || run.status === 'failed' ? 'bad' : 'neutral'}>
                          {run.status}
                        </Pill>
                        {run.approvalId ? (
                          <Link
                            to="/admin/approvals"
                            className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            {uiCopy("Duyệt HITL ↗")}
                          </Link>
                        ) : null}
                      </div>
                    </Td>
                    <Td className="text-xs text-dx-muted">{relativeTime(run.createdAt)}</Td>
                    <Td>
                      {run.status === 'paused' ? (
                        <SmallButton
                          variant="primary"
                          disabled={resumeBusyId === run.id}
                          onClick={() => void resumeRun(run.id)}
                        >
                          <RotateCw size={12} /> {resumeBusyId === run.id ? 'Đang nối…' : 'Resume'}
                        </SmallButton>
                      ) : (
                        <span className="text-xs text-dx-muted">—</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableShell>
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} dismissible={!createBusy} title={uiCopy("Đăng ký AI Agent có kiểm soát")} eyebrow={uiCopy("GOVERNED AGENT")}>
        <form onSubmit={createAgent} className="grid gap-3">
          <Field label={uiCopy("Tên Agent")} required>
            <input
              className={inputClassName}
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              placeholder={uiCopy("vd: Trợ lý Tổng hợp Sự cố & Tạo việc")}
              required
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={uiCopy("Runtime Model")}>
              <input className={inputClassName} value={agentModel} onChange={(e) => setAgentModel(e.target.value)} />
            </Field>
            <Field label={uiCopy("Mức rủi ro (Risk Tier)")}>
              <select className={selectClassName} value={agentRisk} onChange={(e) => setAgentRisk(e.target.value as 'low' | 'medium' | 'high')}>
                <option value="low">{uiCopy("Low")}</option>
                <option value="medium">{uiCopy("Medium")}</option>
                <option value="high">{uiCopy("High (HITL bắt buộc)")}</option>
              </select>
            </Field>
          </div>
          <Field label={uiCopy("Allowlist Tools (Mặc định từ chối ngoài danh sách)")}>
            <div className="space-y-1.5 rounded-xl border border-dx-line p-3 text-xs">
              {ALLOWLIST_TOOLS.map((tool) => (
                <label key={tool.id} className="flex items-center gap-2 text-dx-fg">
                  <input
                    type="checkbox"
                    checked={agentTools.includes(tool.id)}
                    onChange={(e) =>
                      setAgentTools((prev) =>
                        e.target.checked ? [...prev, tool.id] : prev.filter((id) => id !== tool.id),
                      )
                    }
                  />
                  <span>{tool.label}</span>
                </label>
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={createBusy} onClick={() => setCreateOpen(false)}>{uiCopy("Hủy")}</Button>
            <Button type="submit" variant="primary" disabled={createBusy || !agentName.trim()}>{uiCopy("Đăng ký")}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(runFor)} onClose={() => setRunFor(null)} dismissible={!runBusy} title={runFor ? `Chạy Agent · ${runFor.name}` : uiCopy("Chạy Agent")} eyebrow={uiCopy("AGENT RUN")}>
        <form onSubmit={triggerRun} className="grid gap-3">
          <Field label={uiCopy("Tool")} required>
            <select className={inputClassName} value={runTool} onChange={(e) => setRunTool(e.target.value)} required>
              {(runFor?.tools ?? []).map(tool => <option key={tool}>{tool}</option>)}
            </select>
          </Field>
          {runTool === 'para.query' && <Field label="Thư mục PARA" required>
            <select className={selectClassName} value={runFolder} onChange={event => setRunFolder(event.target.value)} required>
              <option value="">{folders.isPending ? 'Đang tải thư mục…' : uiCopy("Chọn thư mục")}</option>
              {folderNodes.filter(node => node.source !== 'personal').map(node =>
                <option key={node.id} value={node.id}>{folderPath(node)}</option>)}
            </select>
            {folders.isError && <p role="alert" className="text-sm">{formatApiError(folders.error)}</p>}
          </Field>}
          <Field label={uiCopy("Chỉ thị / Yêu cầu thực thi")} required>
            <textarea
              rows={3}
              className={inputClassName}
              value={runPrompt}
              onChange={(e) => setRunPrompt(e.target.value)}
              placeholder={uiCopy("vd: Kiểm tra audit hash-chain và lập task bảo trì mới nếu cần")}
              required
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={runBusy} onClick={() => setRunFor(null)}>{uiCopy("Hủy")}</Button>
            <Button type="submit" variant="primary" disabled={runBusy || !runTool || !runPrompt.trim() || (runTool === 'para.query' && !runFolder)}>
              {runBusy ? 'Đang chạy…' : 'Thực thi ngay'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={paraResult.length > 0} onClose={() => setParaResult([])} title="Kết quả tra cứu PARA">
        <div className="space-y-3">{paraResult.map((result, index) => <ParaAssistantResult key={index} result={result}
          href={(folder, asset) => paraWorkspaceHref(product, folder, asset)} />)}</div>
      </Modal>

      <ConfirmDialog
        open={Boolean(killFor)}
        title={killFor ? `Enable kill switch for "${killFor.name}"?` : uiCopy("Enable the agent kill switch?")}
        message={uiCopy("New runs stop immediately and every paused run is cancelled for this tenant.")}
        label={uiCopy("Enable kill switch")}
        danger
        busy={busy}
        onCancel={() => setKillFor(null)}
        onConfirm={() => void confirmKill()}
      />
    </section>
  );
}
