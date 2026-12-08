// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Data quality lane: dataset selector, contracts, rules editor and live quality gate runs. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, ShieldCheck, Loader2, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  EmptyState,
  Field,
  Pill,
  TableShell,
  Thead,
  Th,
  Td,
  Tr,
  inputClassName,
  selectClassName,
} from '../../../components/ui';
import { previewJson, relativeTime } from '../../../lib/format';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toastStore';
import type { DatasetDto } from '../../../types';

interface ForeignKeyRef {
  field: string;
  refDatasetId: string;
  refField: string;
}

interface Contract {
  version?: string | number;
  compatibility?: string;
  license?: string;
  primaryKey?: string;
  foreignKeys?: ForeignKeyRef[];
  enforceOnWrite?: boolean;
  protectedColumns?: string[];
  schema?: Record<string, unknown>;
}
interface QualityRule {
  name?: string;
  type: 'required' | 'unique' | 'range' | 'regex' | 'freshness';
  field: string;
  min?: number;
  max?: number;
  pattern?: string;
}
interface QualityRuleResult {
  name?: string;
  type?: string;
  field?: string;
  passed?: number;
  failed?: number;
  ruleError?: string;
}
interface QualityRun {
  id?: string;
  status?: string;
  failed?: number;
  checked?: number;
  createdAt?: string;
  results?: QualityRuleResult[];
}
interface QualityPayload {
  rules: { rules?: QualityRule[]; blockPublication?: boolean } | null;
  latest: QualityRun | null;
  runs?: QualityRun[];
}

export function QualityModule() {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const [selectedSlug, setSelectedSlug] = useState('');
  const [runBusy, setRunBusy] = useState(false);
  const [ruleBusy, setRuleBusy] = useState(false);
  const [newRuleType, setNewRuleType] = useState<QualityRule['type']>('required');
  const [newRuleField, setNewRuleField] = useState('');
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleMin, setNewRuleMin] = useState('');
  const [newRuleMax, setNewRuleMax] = useState('');
  const [contractOpen, setContractOpen] = useState(false);
  const [contractBusy, setContractBusy] = useState(false);
  const [pkField, setPkField] = useState('');
  const [fkLines, setFkLines] = useState('');
  const [protectedColsText, setProtectedColsText] = useState('');
  const [enforceOnWrite, setEnforceOnWrite] = useState(true);

  const datasets = useQuery({
    queryKey: ['datasets', 'quality-all'],
    queryFn: () => api.get<DatasetDto[]>('/v1/capabilities/datasets?limit=200'),
    retry: false,
  });

  const datasetList = datasets.data ?? [];
  const activeDataset =
    datasetList.find((d) => (d.slug || d.id) === selectedSlug) ?? datasetList[0];
  const rawSlug = activeDataset ? activeDataset.slug || activeDataset.id : '';
  const slug = rawSlug ? encodeURIComponent(rawSlug) : '';

  const contract = useQuery({
    queryKey: ['contract', slug],
    enabled: Boolean(slug),
    queryFn: () => api.get<{ contract: Contract | null }>(`/v1/capabilities/datasets/${slug}/contract`),
    retry: false,
  });
  const quality = useQuery({
    queryKey: ['quality', slug],
    enabled: Boolean(slug),
    queryFn: () => api.get<QualityPayload>(`/v1/capabilities/datasets/${slug}/quality`),
    retry: false,
  });

  const value = contract.data?.contract;
  const rulesDoc = quality.data?.rules;
  const currentRules = rulesDoc?.rules ?? [];
  const latest = quality.data?.latest;
  const recentRuns = (quality.data?.runs ?? []).slice(0, 5);
  const fieldCount = value?.schema
    ? Object.keys((value.schema as { properties?: object }).properties ?? value.schema).length
    : 0;

  const runQualityNow = async () => {
    if (!slug || runBusy) return;
    setRunBusy(true);
    try {
      const res = await api.post<{ run: QualityRun }>(`/v1/capabilities/datasets/${slug}/quality/run`, {});
      void queryClient.invalidateQueries({ queryKey: ['quality', slug] });
      push(
        `Đã kiểm tra ${res.run.checked ?? 0} bản ghi (${res.run.failed ?? 0} lỗi · trạng thái ${res.run.status ?? 'done'}).`,
        (res.run.failed ?? 0) > 0 ? 'bad' : 'ok',
      );
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể chạy kiểm tra chất lượng.', 'bad');
    } finally {
      setRunBusy(false);
    }
  };

  const saveRules = async (nextRules: QualityRule[], blockPublication: boolean) => {
    if (!slug || ruleBusy) return;
    setRuleBusy(true);
    try {
      await api.put(`/v1/capabilities/datasets/${slug}/quality/rules`, {
        rules: nextRules,
        blockPublication,
      });
      void queryClient.invalidateQueries({ queryKey: ['quality', slug] });
      push('Đã cập nhật bộ quy tắc kiểm soát chất lượng dữ liệu.');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể lưu quy tắc chất lượng.', 'bad');
    } finally {
      setRuleBusy(false);
    }
  };

  const addRule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const field = newRuleField.trim();
    if (!field) return;
    const rule: QualityRule = {
      name: `${newRuleType}:${field}`,
      type: newRuleType,
      field,
      ...(newRuleType === 'regex' && newRulePattern.trim() ? { pattern: newRulePattern.trim() } : {}),
      ...(newRuleMin.trim() !== '' && !Number.isNaN(Number(newRuleMin)) ? { min: Number(newRuleMin) } : {}),
      ...(newRuleMax.trim() !== '' && !Number.isNaN(Number(newRuleMax)) ? { max: Number(newRuleMax) } : {}),
    };
    await saveRules([...currentRules, rule], Boolean(rulesDoc?.blockPublication));
    setNewRuleField('');
    setNewRulePattern('');
    setNewRuleMin('');
    setNewRuleMax('');
  };

  const openContractEditor = () => {
    setPkField(value?.primaryKey ?? '');
    setFkLines(
      (value?.foreignKeys ?? [])
        .map((fk) => `${fk.field}:${fk.refDatasetId}:${fk.refField}`)
        .join('\n'),
    );
    setProtectedColsText((value?.protectedColumns ?? []).join(', '));
    setEnforceOnWrite(value?.enforceOnWrite !== false);
    setContractOpen((prev) => !prev);
  };

  const saveContract = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slug || contractBusy) return;
    setContractBusy(true);
    try {
      const foreignKeys: ForeignKeyRef[] = fkLines
        .split(/\r?\n/)
        .map((line) => line.split(':').map((s) => s.trim()))
        .filter((parts) => parts[0] && parts[1])
        .map((parts) => ({
          field: parts[0],
          refDatasetId: parts[1],
          refField: parts[2] || 'id',
        }));
      const protectedColumns = protectedColsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await api.post(`/v1/capabilities/datasets/${slug}/contract`, {
        version: value?.version ?? '1.0.0',
        compatibility: value?.compatibility ?? 'BACKWARD',
        license: value?.license ?? 'Apache-2.0',
        ...(pkField.trim() ? { primaryKey: pkField.trim() } : {}),
        foreignKeys,
        protectedColumns,
        enforceOnWrite,
        schema: value?.schema ?? { type: 'object', properties: {} },
      });
      void queryClient.invalidateQueries({ queryKey: ['contract', slug] });
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
      setContractOpen(false);
      push('Đã cập nhật hợp đồng PK/FK & Table Protection.');
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể lưu hợp đồng dữ liệu.', 'bad');
    } finally {
      setContractBusy(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            {uiCopy("Data contracts and quality")}
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            {uiCopy("Chọn bất kỳ dataset nào để kiểm tra hợp đồng schema, cấu hình rule và chạy quality gate trước khi công bố.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/datasets"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {uiCopy("Danh mục Datasets ↗")}
          </Link>
          <Link
            to="/admin/moderation"
            className="rounded-lg border border-dx-line bg-dx-surface px-3 py-1.5 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
          >
            {uiCopy("Kiểm duyệt công bố ↗")}
          </Link>
        </div>
      </div>

      {datasets.isLoading ? (
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100" />
      ) : !activeDataset ? (
        <EmptyState
          title={uiCopy("No dataset yet")}
          message={uiCopy("Create a dataset before contracts and quality rules can run.")}
          action={
            <Link
              to="/admin/datasets"
              className="inline-flex items-center rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500"
            >
              {uiCopy("Open catalog")}
            </Link>
          }
        />
      ) : (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-semibold text-dx-fg">
              <span>{uiCopy("Dataset kiểm tra:")}</span>
              <select
                aria-label={uiCopy("Chọn dataset kiểm tra chất lượng")}
                className={`${selectClassName} min-w-60 max-w-md`}
                value={rawSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
              >
                {datasetList.map((ds) => {
                  const key = ds.slug || ds.id;
                  return (
                    <option key={ds.id} value={key}>
                      {ds.name || key} ({key})
                    </option>
                  );
                })}
              </select>
            </label>
            <Button variant="primary" disabled={runBusy} onClick={() => void runQualityNow()}>
              {runBusy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {uiCopy("Chạy kiểm tra chất lượng ngay")}
            </Button>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">{uiCopy("Contract")}</p>
              {contract.isError ? (
                <>
                  <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">{uiCopy("Contract unavailable")}</h3>
                  <p role="alert" className="mt-1 text-sm text-red-700">
                    {uiCopy("The contract could not be loaded:")}{" "} {(contract.error as Error)?.message}{' '}
                    <button type="button" className="font-semibold underline" onClick={() => void contract.refetch()}>
                      {uiCopy("Retry")}
                    </button>
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
                      {value ? `v${value.version ?? 1} · ${value.compatibility || 'n/a'}` : 'No contract'}
                    </h3>
                    <Button variant="ghost" onClick={openContractEditor}>
                      {contractOpen ? 'Đóng cấu hình' : 'Cấu hình PK / FK & Bảo vệ cột'}
                    </Button>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {value
                      ? `${fieldCount} fields · license ${value.license || '—'}${value.primaryKey ? ` · PK: ${value.primaryKey}` : ''}${value.foreignKeys?.length ? ` · ${value.foreignKeys.length} FK` : ''}`
                      : 'Publish a contract to pin PK, FK, protected columns, owner and SLA.'}
                  </p>
                  {value ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {value.primaryKey ? <Pill tone="ok">{uiCopy("PK:")}{" "} {value.primaryKey}</Pill> : null}
                      {(value.foreignKeys ?? []).map((fk) => (
                        <Pill key={`${fk.field}-${fk.refDatasetId}`} tone="neutral">
                          {uiCopy("FK:")}{" "} {fk.field} → {fk.refDatasetId}.{fk.refField}
                        </Pill>
                      ))}
                      {(value.protectedColumns ?? []).length > 0 ? (
                        <Pill tone="warn">{uiCopy("Protected:")}{" "} {(value.protectedColumns ?? []).join(', ')}</Pill>
                      ) : null}
                      <Pill tone={value.enforceOnWrite ? 'ok' : 'neutral'}>
                        {value.enforceOnWrite ? 'Table Protection ON' : 'Advisory only'}
                      </Pill>
                    </div>
                  ) : null}
                  {contractOpen ? (
                    <form onSubmit={saveContract} className="mt-3 space-y-2.5 rounded-xl border border-dx-line bg-dx-subtle/50 p-3">
                      <Field label={uiCopy("Khóa chính (Primary Key field)")}>
                        <input
                          className={`${inputClassName} text-xs`}
                          value={pkField}
                          onChange={(e) => setPkField(e.target.value)}
                          placeholder={uiCopy("vd: asset_code hoặc code")}
                        />
                      </Field>
                      <Field label={uiCopy("Khóa ngoại (mỗi dòng: field:refDatasetId:refField)")}>
                        <textarea
                          rows={2}
                          className={`${inputClassName} font-mono text-xs`}
                          value={fkLines}
                          onChange={(e) => setFkLines(e.target.value)}
                          placeholder={uiCopy("department_id:departments:id")}
                        />
                      </Field>
                      <Field label={uiCopy("Cột bảo vệ bất biến khi cập nhật (cách nhau dấu phẩy)")}>
                        <input
                          className={`${inputClassName} text-xs`}
                          value={protectedColsText}
                          onChange={(e) => setProtectedColsText(e.target.value)}
                          placeholder={uiCopy("vd: createdBy, sourceFormId")}
                        />
                      </Field>
                      <label className="flex items-center gap-2 text-xs text-dx-fg">
                        <input
                          type="checkbox"
                          checked={enforceOnWrite}
                          onChange={(e) => setEnforceOnWrite(e.target.checked)}
                        />
                        {uiCopy("Bật rào chắn Table Protection (chặn ghi PK trùng / sai FK / sửa cột bảo vệ)")}
                      </label>
                      <div className="flex justify-end gap-2">
                        <Button variant="primary" type="submit" disabled={contractBusy}>
                          {contractBusy ? 'Đang lưu…' : 'Lưu Contract PK/FK'}
                        </Button>
                      </div>
                    </form>
                  ) : null}
                  {value ? (
                    <pre className="mt-3 max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                      {previewJson(value.schema, 800)}
                    </pre>
                  ) : null}
                </>
              )}
            </Card>

            <Card className="p-5 space-y-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">{uiCopy("Quality gate")}</p>
                {quality.isError ? (
                  <>
                    <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">
                      {uiCopy("Quality run unavailable")}
                    </h3>
                    <p role="alert" className="mt-1 text-sm text-red-700">
                      {uiCopy("The latest quality run could not be loaded:")}{" "} {(quality.error as Error)?.message}{' '}
                      <button type="button" className="font-semibold underline" onClick={() => void quality.refetch()}>
                        {uiCopy("Retry")}
                      </button>
                    </p>
                  </>
                ) : (
                  <>
                    <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
                      {latest ? `${latest.status ?? 'unknown'} · ${latest.failed ?? 0} failed` : 'Chưa có lần chạy nào'}
                    </h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {latest
                        ? `Đã kiểm ${latest.checked ?? 0} bản ghi · ${relativeTime(latest.createdAt)}`
                        : 'Bấm "Chạy kiểm tra chất lượng ngay" để đánh giá các bản ghi hiện có.'}
                    </p>
                    {latest ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Pill tone={(latest.failed ?? 0) === 0 ? 'ok' : 'warn'}>
                          {(latest.failed ?? 0) === 0 ? 'All records pass' : `${latest.failed} record(s) need attention`}
                        </Pill>
                        <Pill tone={rulesDoc?.blockPublication ? 'warn' : 'neutral'}>
                          {rulesDoc?.blockPublication ? 'Đang bật cổng chặn công bố' : 'Chế độ cảnh báo'}
                        </Pill>
                      </div>
                    ) : null}
                  </>
                )}
              </div>

              {(latest?.results ?? []).length > 0 ? (
                <TableShell>
                  <Thead>
                    <Th>{uiCopy("Rule")}</Th>
                    <Th>{uiCopy("Field")}</Th>
                    <Th>{uiCopy("Passed")}</Th>
                    <Th>{uiCopy("Failed")}</Th>
                  </Thead>
                  <tbody>
                    {(latest?.results ?? []).map((res, idx) => (
                      <Tr key={idx}>
                        <Td className="font-medium text-xs">{res.name || res.type}</Td>
                        <Td className="font-mono text-xs">{res.field}</Td>
                        <Td className="font-mono text-xs text-emerald-700">{res.passed ?? 0}</Td>
                        <Td className="font-mono text-xs text-rose-700">{res.failed ?? 0}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </TableShell>
              ) : null}

              {/* Rules config + Add rule */}
              <div className="space-y-2 border-t border-dx-line pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
                    <ShieldCheck size={14} className="text-indigo-600" />
                    {uiCopy("Quy tắc chất lượng (")}{currentRules.length})
                  </p>
                  <label className="flex items-center gap-1.5 text-xs text-dx-muted">
                    <input
                      type="checkbox"
                      checked={Boolean(rulesDoc?.blockPublication)}
                      disabled={ruleBusy}
                      onChange={(e) => void saveRules(currentRules, e.target.checked)}
                    />
                    {uiCopy("Chặn Publish khi lỗi")}
                  </label>
                </div>

                {currentRules.length > 0 ? (
                  <ul className="space-y-1">
                    {currentRules.map((rule, idx) => (
                      <li
                        key={`${rule.type}-${rule.field}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-dx-line bg-dx-subtle/40 px-2.5 py-1.5 text-xs"
                      >
                        <span>
                          <span className="font-mono font-semibold text-indigo-700">{rule.type}</span> {" "}{uiCopy("trên")}{' '}
                          <code className="font-mono">{rule.field}</code>
                          {rule.pattern ? ` (/${rule.pattern}/)` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={ruleBusy}
                          onClick={() =>
                            void saveRules(
                              currentRules.filter((_, i) => i !== idx),
                              Boolean(rulesDoc?.blockPublication),
                            )
                          }
                          className="text-rose-600 hover:text-rose-800"
                          title={uiCopy("Xóa quy tắc")}
                        >
                          <Trash2 size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <form onSubmit={addRule} className="grid gap-2 sm:grid-cols-6">
                  <select
                    aria-label={uiCopy("Loại quy tắc")}
                    className={`${selectClassName} text-xs`}
                    value={newRuleType}
                    onChange={(e) => setNewRuleType(e.target.value as QualityRule['type'])}
                  >
                    <option value="required">{uiCopy("required")}</option>
                    <option value="unique">{uiCopy("unique")}</option>
                    <option value="regex">{uiCopy("regex")}</option>
                    <option value="range">{uiCopy("range")}</option>
                    <option value="freshness">{uiCopy("freshness")}</option>
                  </select>
                  <Field label="">
                    <input
                      className={`${inputClassName} text-xs`}
                      value={newRuleField}
                      onChange={(e) => setNewRuleField(e.target.value)}
                      placeholder={uiCopy("Tên trường (vd: status)")}
                    />
                  </Field>
                  <input
                    className={`${inputClassName} text-xs`}
                    value={newRulePattern}
                    onChange={(e) => setNewRulePattern(e.target.value)}
                    placeholder={newRuleType === 'regex' ? uiCopy("Regex pattern") : uiCopy("Pattern")}
                    disabled={newRuleType !== 'regex'}
                  />
                  <input
                    type="number"
                    className={`${inputClassName} text-xs`}
                    value={newRuleMin}
                    onChange={(e) => setNewRuleMin(e.target.value)}
                    placeholder={newRuleType === 'freshness' ? uiCopy("Max hours") : uiCopy("Min")}
                    disabled={newRuleType !== 'range' && newRuleType !== 'freshness'}
                  />
                  <input
                    type="number"
                    className={`${inputClassName} text-xs`}
                    value={newRuleMax}
                    onChange={(e) => setNewRuleMax(e.target.value)}
                    placeholder={uiCopy("Max")}
                    disabled={newRuleType !== 'range'}
                  />
                  <Button variant="ghost" type="submit" disabled={ruleBusy || !newRuleField.trim()}>
                    <Plus size={13} /> {" "}{uiCopy("Thêm rule")}
                  </Button>
                </form>

                {recentRuns.length > 0 ? (
                  <p className="text-[11px] text-dx-muted">
                    {uiCopy("Lịch sử:")}{" "} {recentRuns.map((r) => `${r.status} (${r.failed ?? 0} lỗi)`).join(' · ')}
                  </p>
                ) : null}
              </div>
            </Card>
          </div>
        </>
      )}
    </section>
  );
}
