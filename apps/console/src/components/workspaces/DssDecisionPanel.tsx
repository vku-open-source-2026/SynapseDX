// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { Button, Card, inputClassName, selectClassName } from '../ui';

export type DecisionTask = {
  id: string; title: string; assignee?: string; priority: number; overdue?: boolean; skills?: string[];
  suggestion?: { action: 'escalate' | 'assign' | 'review' | 'monitor'; riskPct: number | null; sampleSize: number; basis: 'category' | 'source' | null };
};
type DecisionDataset = { id: string; name: string };
type Extracted = { title: string; quote: string; priority: number };
type Resource = { id: string; name: string; capacity: string; skills: string; available: boolean };
type DemoInputs = { note: string; resources: Array<Omit<Resource, 'capacity' | 'skills'> & { capacity: number; skills: string[] }> };
type Allocation = {
  algorithm: 'grasp'; seed: number; assignedCount: number; demandCount: number;
  resourceUsage: Array<{ resourceId: string; used: number; capacity: number }>;
  assignments: Array<{ demandId: string; resourceId: string }>;
  unassigned: Array<{ demandId: string; reason: 'capacity' | 'no_resource' | 'skills' | 'distance' }>;
};

const ROOT = '/v1/capabilities/dss';
const LIMIT = 200;
const handling = {
  escalate: 'Chuyển xử lý quá SLA', assign: 'Chỉ định người phụ trách',
  review: 'Kiểm tra tiến độ trong ca', monitor: 'Theo dõi theo lịch',
};
const reasons = {
  capacity: 'Chưa tìm được suất phù hợp', no_resource: 'Chưa có nguồn lực khả dụng', skills: 'Thiếu kỹ năng phù hợp', distance: 'Vượt giới hạn khoảng cách',
};
const parseSkills = (text: string) => [...new Set(text.split(',').map(value => value.trim()).filter(Boolean))];
const emptyResource = (): Resource => ({ id: crypto.randomUUID(), name: '', capacity: '', skills: '', available: true });
const asText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const byPriority = (task: DecisionTask) => Math.min(5, task.priority + Number(Boolean(task.overdue)));

export function decisionPriority(value: unknown) {
  switch (String(value ?? '').toLowerCase()) {
    case 'critical':
    case 'urgent':
    case '5': return 5;
    case 'high':
    case 'severe':
    case '4': return 4;
    case 'low':
    case '2': return 2;
    case 'minor':
    case '1': return 1;
    default: return 3;
  }
}

export function decisionSkills(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(asText).filter(Boolean);
  return parseSkills(asText(value));
}

export function DssDecisionPanel({ sourceLabel, tasks, resourceDatasets = [], demo = false, demoInputs }: {
  sourceLabel: string; tasks: DecisionTask[]; resourceDatasets?: DecisionDataset[]; demo?: boolean; demoInputs?: DemoInputs;
}) {
  const uiCopy = useWorkspaceText();
  const [resources, setResources] = useState<Resource[]>(() => demoInputs?.resources.map(resource => ({
    ...resource, capacity: String(resource.capacity), skills: resource.skills.join(', '),
  })) ?? []);
  const [resourceDataset, setResourceDataset] = useState('');
  const [text, setText] = useState(demoInputs?.note ?? '');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [readingFile, setReadingFile] = useState(false);
  const [accepted, setAccepted] = useState<DecisionTask[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [retainAssignee, setRetainAssignee] = useState(true);
  const demands = [...tasks, ...accepted].sort((a, b) =>
    byPriority(b) - byPriority(a) || Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)) ||
    (b.suggestion?.riskPct ?? -1) - (a.suggestion?.riskPct ?? -1) || a.id.localeCompare(b.id));
  const selectedTasks = selected.length ? demands.filter(item => selected.includes(item.id)) : demands;
  const allocationTasks = demo && !selected.length ? selectedTasks.slice(0, 12) : selectedTasks;
  const validResources = resources.length > 0 && resources.some(row => row.available) && resources.every(row =>
    row.name.trim() && /^\d+$/.test(row.capacity) && +row.capacity >= 1 && +row.capacity <= 20);

  const loadResources = useMutation({
    mutationFn: async () => {
      const response = await api.get<{ items: Array<{ id: string; data?: Record<string, unknown>; payload?: Record<string, unknown> }> }>(
        '/v1/capabilities/datasets/' + encodeURIComponent(resourceDataset) + '/records?limit=100');
      return response.items.map(item => {
        const row = item.data ?? item.payload ?? {};
        const rawCapacity = row.maxConcurrent ?? row.max_concurrent ?? row.capacity;
        const capacityNumber = typeof rawCapacity === 'string' && /^\d+$/.test(rawCapacity.trim())
          ? Number(rawCapacity) : rawCapacity;
        const capacity = typeof capacityNumber === 'number' && Number.isInteger(capacityNumber) && capacityNumber >= 1 && capacityNumber <= 20
          ? String(capacityNumber) : '';
        const status = asText(row.status).toLowerCase();
        return {
          id: item.id, name: asText(row.name ?? row.title ?? row.code) || item.id,
          capacity, skills: decisionSkills(row.skills ?? row.capabilities ?? row.resource_type).join(', '),
          available: row.available === true || (row.available !== false && ['available', 'ready', 'idle'].includes(status)),
        };
      });
    },
    onSuccess: rows => {
      setResources(rows);
      suggest.reset();
    },
  });
  const extract = useMutation({
    mutationFn: () => api.post<{ model?: string; tasks: Extracted[] }>(ROOT + '/extract-tasks', { text, demo }),
  });
  const suggest = useMutation({
    mutationFn: async () => {
      const result = await api.post<Allocation>(ROOT + '/resource-suggestions', {
        resources: resources.map(row => ({ id: row.id, capacity: Number(row.capacity), skills: parseSkills(row.skills), available: row.available })),
        demands: allocationTasks.map(row => ({ id: row.id, priority: byPriority(row), requiredSkills: row.skills })),
        options: { costMatrix: allocationTasks.map(task => resources.map(resource => retainAssignee && task.assignee &&
          task.assignee.trim().toLowerCase() !== resource.name.trim().toLowerCase() ? 1 : 0)) },
        seed: 42, demo,
      });
      return { result, titles: new Map(allocationTasks.map(task => [task.id, task.title])),
        names: new Map(resources.map(resource => [resource.id, resource.name])) };
    },
  });
  const allocation = suggest.data;
  const readNote = async (file: File) => {
    setReadingFile(true);
    setFileError('');
    try {
      if (!/\.(txt|md)$/i.test(file.name) || file.size > 32_000) {
        throw new Error('Chọn tệp TXT hoặc Markdown tối đa 32 KB.');
      }
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim();
      if (!value || value.length > 8000) throw new Error('Tệp cần có từ 1 đến 8.000 ký tự.');
      setText(value);
      setFileName(file.name);
      extract.reset();
    } catch (error) {
      setFileError(error instanceof TypeError ? 'Tệp cần sử dụng mã hóa UTF-8.' : formatApiError(error));
    } finally {
      setReadingFile(false);
    }
  };
  const addExtracted = (task: Extracted) => {
    setAccepted(current => [...current, { id: 'reviewed-' + crypto.randomUUID(), title: task.title, priority: task.priority }]);
    suggest.reset();
  };
  const editResource = (id: string, patch: Partial<Resource>) => {
    setResources(current => current.map(row => row.id === id ? { ...row, ...patch } : row));
    suggest.reset();
  };
  const selectTask = (id: string) => {
    setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    suggest.reset();
  };

  return <Card className="space-y-3 p-4 print:hidden">
    <h2 className="font-semibold">{uiCopy("Gợi ý xử lý và phân bổ công việc")}</h2>
    <p className="text-sm text-dx-muted">{uiCopy("Nguồn công việc")}{" "} {sourceLabel || 'Dataset đang chọn'}{demo ? ' · Dữ liệu mô phỏng' : ''}{uiCopy(". Phương án dành cho người điều phối xem xét.")}</p>
    <details className="rounded-lg border border-dx-line p-3">
      <summary className="cursor-pointer text-sm font-semibold">{uiCopy("Xếp thứ tự công việc từ dữ liệu có cấu trúc")}</summary>
      <p className="mt-2 text-sm text-dx-muted">Việc quá SLA tăng một mức ưu tiên, tối đa 5. Có thể chọn riêng các việc cần phân bổ.</p>
      {demands.length < 1 ? <p className="mt-2 text-sm">{uiCopy("Chưa có công việc mở trong nguồn này.")}</p> : <ul className="mt-2 max-h-60 divide-y divide-dx-line overflow-auto">
        {demands.map(item => <li key={item.id} className="py-2 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={selected.includes(item.id)} onChange={() => selectTask(item.id)} />
            <span>
              <span className="block">{item.title} {" "}{uiCopy("· Ưu tiên")}{" "} {byPriority(item)}{item.skills?.length ? ' · ' + item.skills.join(', ') : ''}</span>
              {item.suggestion && <span className="block text-dx-muted">
                {handling[item.suggestion.action]}
                {item.suggestion.riskPct !== null
                  ? ` · Ước lượng trễ SLA ${item.suggestion.riskPct}% từ ${item.suggestion.sampleSize} hồ sơ ${item.suggestion.basis === 'category' ? 'cùng nhóm' : 'cùng nguồn'}`
                  : item.suggestion.action !== 'escalate' && ' · Chưa đủ dữ liệu để ước lượng trễ SLA'}
              </span>}
            </span>
          </label>
        </li>)}
      </ul>}
    </details>
    <details className="rounded-lg border border-dx-line p-3">
      <summary className="cursor-pointer text-sm font-semibold">{uiCopy("Trích công việc từ nội dung phi cấu trúc")}</summary>
      <label className="mt-3 block text-sm">{uiCopy("Biên bản, yêu cầu hoặc nhật ký")}
        <textarea className={inputClassName + ' mt-1 w-full'} rows={4} disabled={extract.isPending || readingFile} maxLength={8000} value={text}
          onChange={event => { setText(event.target.value); setFileName(''); extract.reset(); }} />
      </label>
      <label className="mb-2 block text-sm">Mở tệp TXT hoặc Markdown
        <input className="mt-1 block max-w-full" type="file" accept=".txt,.md,text/plain,text/markdown" disabled={readingFile || extract.isPending}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) void readNote(file);
            event.currentTarget.value = '';
          }} />
      </label>
      {fileName && <p className="break-words text-sm text-dx-muted">Nguồn văn bản · {fileName}</p>}
      {fileError && <p role="alert" className="text-sm">{fileError}</p>}
      <Button variant="primary" disabled={!text.trim() || readingFile || extract.isPending} onClick={() => extract.mutate()}>
        {extract.isPending ? 'SynapseOne đang trích xuất…' : 'Trích xuất bằng mô hình SynapseOne'}
      </Button>
      {extract.isError && <p className="mt-2 text-sm" role="alert">{formatApiError(extract.error)}</p>}
      {extract.data && <div className="mt-2 space-y-2 text-sm">
        {extract.data.model && <p className="text-dx-muted">{uiCopy("Mô hình")}{" "} {extract.data.model}</p>}
        {!extract.data.tasks.length && <p>{uiCopy("Chưa tìm được việc có trích dẫn trong nội dung nguồn.")}</p>}
        {extract.data.tasks.map(task => <div key={task.title} className="rounded-lg bg-dx-subtle p-3">
          <p className="font-semibold">{task.title} {" "}{uiCopy("· Ưu tiên")}{" "} {task.priority}</p>
          <blockquote className="mt-1 whitespace-pre-wrap break-words text-dx-muted">{task.quote}</blockquote>
          <Button variant="ghost" disabled={accepted.some(item => item.title === task.title)} onClick={() => addExtracted(task)}>
            {uiCopy("Thêm vào phương án")}
          </Button>
        </div>)}
      </div>}
    </details>
    <details className="rounded-lg border border-dx-line p-3">
      <summary className="cursor-pointer text-sm font-semibold">{uiCopy("Phân bổ nguồn lực bằng GRASP")}</summary>
      {demo && !selected.length && demands.length > 12 && <p className="mt-2 text-sm">Mô phỏng 12 việc ưu tiên cao nhất. Chọn việc cụ thể để đổi phạm vi.</p>}
      <p className="mt-2 text-sm text-dx-muted">{uiCopy("Xác nhận số việc đồng thời, trạng thái và kỹ năng của nguồn lực. Thuật toán ưu tiên xếp được nhiều việc rồi xét độ ưu tiên, chi phí đổi người và độ cân tải.")}</p>
      {!demo && resourceDatasets.length > 0 && <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">{uiCopy("Dataset nguồn lực")}
          <select className={selectClassName + ' mt-1 block'} value={resourceDataset} disabled={loadResources.isPending} onChange={event => { setResourceDataset(event.target.value); loadResources.reset(); }}>
            <option value="">{uiCopy("Chọn dataset")}</option>
            {resourceDatasets.map(dataset => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}
          </select>
        </label>
        <Button variant="ghost" disabled={!resourceDataset || loadResources.isPending} onClick={() => loadResources.mutate()}>
          {loadResources.isPending ? 'Đang tải…' : 'Nạp danh sách nguồn lực'}
        </Button>
        {loadResources.isError && <p role="alert" className="text-sm">{formatApiError(loadResources.error)}</p>}
        {loadResources.isSuccess && !loadResources.data.length && <p className="text-sm">{uiCopy("Dataset chưa có bản ghi nguồn lực.")}</p>}
      </div>}
      <div className="mt-3 space-y-3">
        {resources.map((row, index) => <fieldset key={row.id} className="grid gap-2 rounded-lg bg-dx-subtle p-3 sm:grid-cols-[1.5fr_1fr_1.5fr]">
          <legend className="px-1 text-sm font-medium">{uiCopy("Nguồn lực")}{" "} {index + 1}</legend>
          <label className="text-sm">{uiCopy("Tên hoặc mã nguồn lực")}<input className={inputClassName + ' mt-1 w-full'} maxLength={120}
            value={row.name} onChange={event => editResource(row.id, { name: event.target.value })} /></label>
          <label className="text-sm">{uiCopy("Số việc đồng thời")}<input className={inputClassName + ' mt-1 w-full'} type="number" min={1} max={20}
            value={row.capacity} onChange={event => editResource(row.id, { capacity: event.target.value })} /></label>
          <label className="text-sm">{uiCopy("Kỹ năng, cách nhau bằng dấu phẩy")}<input className={inputClassName + ' mt-1 w-full'}
            value={row.skills} onChange={event => editResource(row.id, { skills: event.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={row.available} onChange={event => editResource(row.id, { available: event.target.checked })} /> {" "}{uiCopy("Khả dụng")}
          </label>
          <Button variant="ghost" onClick={() => { setResources(current => current.filter(item => item.id !== row.id)); suggest.reset(); }}>{uiCopy("Xóa nguồn lực")}</Button>
        </fieldset>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={resources.length >= LIMIT} onClick={() => {
          setResources(current => [...current, emptyResource()]); suggest.reset();
        }}>{uiCopy("Thêm nguồn lực")}</Button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={retainAssignee} onChange={event => { setRetainAssignee(event.target.checked); suggest.reset(); }} /> {" "}{uiCopy("Ưu tiên giữ người đang phụ trách")}
        </label>
      </div>
      <p className="mt-3 text-sm text-dx-muted">{allocationTasks.length} {" "}{uiCopy("việc trong phương án.")}{" "} {selected.length ? 'Dùng danh sách đã chọn.' : 'Dùng toàn bộ việc mở.'}</p>
      {allocationTasks.length > LIMIT && <p className="text-sm">{uiCopy("Chọn tối đa")}{" "} {LIMIT} {" "}{uiCopy("việc để chạy một phương án.")}</p>}
      <Button className="mt-2" variant="primary" disabled={!validResources || !allocationTasks.length || allocationTasks.length > LIMIT || suggest.isPending}
        onClick={() => suggest.mutate()}>{suggest.isPending ? 'Đang tìm phương án…' : 'Chạy gợi ý phân bổ'}</Button>
      {suggest.isError && <p role="alert" className="mt-2 text-sm">{formatApiError(suggest.error)}</p>}
      {allocation && <div className="mt-3 space-y-2 text-sm">
        <p role="status" className="font-semibold">{uiCopy("Đã gợi ý")}{" "} {allocation.result.assignedCount}/{allocation.result.demandCount} {" "}{uiCopy("việc · GRASP")}</p>
        <ul className="space-y-1">{allocation.result.resourceUsage.map(row => <li key={row.resourceId}>{allocation.names.get(row.resourceId)} · {row.used}/{row.capacity} {" "}{uiCopy("suất")}</li>)}</ul>
        <ul className="divide-y divide-dx-line">{allocation.result.assignments.map(row => <li key={row.demandId} className="py-1">
          {allocation.titles.get(row.demandId)} → {allocation.names.get(row.resourceId)}</li>)}
          {allocation.result.unassigned.map(row => <li key={row.demandId} className="py-1 text-dx-muted">
            {allocation.titles.get(row.demandId)} · {reasons[row.reason]}</li>)}</ul>
      </div>}
    </details>
  </Card>;
}
