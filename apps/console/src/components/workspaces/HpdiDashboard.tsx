// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  HPDI_AXES, HPDI_LIMITS, HPDI_PROFILES, HPDI_QUICK_POINTS, HPDI_RECORDS_PATH,
  hpdiScores, parseHpdiAssessment, parseHpdiAxis, parseHpdiCriterion,
  quickHpdiLevel, quickHpdiScores, summarizeHpdiCriteria,
} from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiAssessment, HpdiAssessmentInput, HpdiAxis, HpdiCriterion, HpdiScores } from '../../../../capabilities-service/src/hpdi-method';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { HpdiArchetypes, percent, Radar } from './HpdiRadar';

const guideBase = 'https://opendigitransform.gitbook.io/dx-os/phan-i-tu-duy-chien-luoc/chuong-2-mo-hinh-hpdi-va-phuong-phap-danh-gia-nang-luc-so-dti';
const guideScoring = guideBase + '/2.4.-phuong-phap-luan-thuat-toan-anh-xa-va-dashboard-hpdi';
const guideQuick = guideBase + '/2.6.-hanh-dong-thuc-tien-khao-sat-nhanh-bat-mach-to-chuc';
const nationalDti = 'https://mst.gov.vn/van-ban-phap-luat/25121.htm';
const input = 'mt-1 w-full rounded-lg border border-dx-line bg-dx-surface p-2 text-dx-fg';
const panel = 'rounded-xl border border-dx-line bg-dx-surface p-4';
const action = 'min-h-10 rounded-lg border border-dx-line px-3 py-2 text-sm font-medium disabled:opacity-50';
const primary = 'min-h-10 rounded-lg bg-dx-accent px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:text-slate-950';
const pageSize = 10;

type CriterionDraft = {
  id: string; reference: string; status: 'scored' | 'not-applicable'; earned: string; max: string; reason: string;
};
type AxisDraft = { criteria: CriterionDraft[]; factor: string; evidence: string };
type Draft = Omit<HpdiAssessmentInput, 'profile' | 'axes'> & {
  profile: HpdiAssessmentInput['profile'] | ''; axes: Record<HpdiAxis, AxisDraft>;
};
type LegacyEntry = { earned: string; max: string; supp: string };
type HistoryPage = {
  items: HpdiAssessment[]; total: number; permissions?: { canSave: boolean };
};

function emptyCriterion(reference = ''): CriterionDraft {
  return { id: crypto.randomUUID(), reference, status: 'scored', earned: '', max: '', reason: '' };
}
function emptyAxis(): AxisDraft {
  return { criteria: [emptyCriterion()], factor: '', evidence: '' };
}
function emptyDraft(): Draft {
  return { period: '', scope: '', profile: '', industry: '', dtiSource: '', axes: { P: emptyAxis(), D: emptyAxis(), I: emptyAxis() } };
}

function readLocal(key?: string): unknown {
  if (!key) return null;
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

function loadDraft(key?: string): Draft {
  const saved = readLocal(key) as Partial<Draft> | null;
  if (saved && ['period', 'scope', 'industry', 'dtiSource'].every(field => typeof saved[field as keyof Draft] === 'string') &&
      ['', 'sme', 'enterprise'].some(profile => profile === saved.profile) && HPDI_AXES.every(({ key: axis }) => {
        const entry = saved.axes?.[axis];
        return entry && typeof entry.factor === 'string' && typeof entry.evidence === 'string' &&
          Array.isArray(entry.criteria) && entry.criteria.length <= HPDI_LIMITS.criteria &&
          entry.criteria.every(row => row && (row.status === 'scored' || row.status === 'not-applicable') &&
            [row.id, row.reference, row.earned, row.max, row.reason].every(value => typeof value === 'string'));
      })) return saved as Draft;
  return emptyDraft();
}

function loadLegacyDraft(scope?: string): LegacyEntry[] | null {
  const saved = readLocal(scope ? 'synapsedx.hpdi.v1:' + scope : undefined);
  if (!Array.isArray(saved) || saved.length !== HPDI_AXES.length ||
      !saved.every(row => row && [row.earned, row.max, row.supp].every(value => typeof value === 'string')) ||
      !saved.some(row => row.earned || row.max || row.supp)) return null;
  return saved;
}

function rawAxis(entry: AxisDraft) {
  return {
    evidence: entry.evidence, factor: entry.factor ? Number(entry.factor) : null,
    criteria: entry.criteria.map(row => row.status === 'not-applicable' ? row : {
      ...row, earned: row.earned.trim() ? Number(row.earned) : null, max: row.max.trim() ? Number(row.max) : null,
    }),
  };
}

function AxisEditor({ axis, entry, profile, onChange }: {
  axis: typeof HPDI_AXES[number]; entry: AxisDraft; profile: Draft['profile']; onChange: (value: AxisDraft) => void;
}) {
  const uiCopy = useWorkspaceText();
  const changeRow = (id: string, patch: Partial<CriterionDraft>) =>
    onChange({ ...entry, criteria: entry.criteria.map(row => row.id === id ? { ...row, ...patch } : row) });
  const criteria = rawAxis(entry).criteria.map(parseHpdiCriterion).filter((row): row is HpdiCriterion => row !== null);
  const { earned, max } = summarizeHpdiCriteria(criteria);
  const format = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 4 });
  return <fieldset className={panel}>
    <legend className="px-2 font-semibold">{axis.key} · {axis.title}</legend>
    <p className="text-sm text-dx-muted">{profile === 'enterprise' ? axis.enterprise : axis.sme}</p>
    <div className="my-3 space-y-3">
      {entry.criteria.map((row, index) => <div key={row.id} className="grid grid-cols-2 gap-2 rounded-lg border border-dx-line p-3 text-sm"
        role="group" aria-label={axis.key + ' · Tiêu chí ' + (index + 1)}>
        <label className="col-span-2">{uiCopy("Mã tiêu chí và nội dung")}
          <input className={input} maxLength={HPDI_LIMITS.text} value={row.reference}
            onChange={event => changeRow(row.id, { reference: event.target.value })} />
        </label>
        <label className="col-span-2">{uiCopy("Áp dụng")}
          <select className={input} value={row.status}
            onChange={event => changeRow(row.id, { status: event.target.value === 'scored' ? 'scored' : 'not-applicable' })}>
            <option value="scored">{uiCopy("Có chấm điểm")}</option>
            <option value="not-applicable">{uiCopy("Không áp dụng")}</option>
          </select>
        </label>
        {row.status === 'scored' ? <>
          <label>{uiCopy("Điểm đạt")}
            <input type="number" min="0" step="any" max={HPDI_LIMITS.point} className={input} value={row.earned}
              onChange={event => changeRow(row.id, { earned: event.target.value })} />
          </label>
          <label>{uiCopy("Điểm tối đa")}
            <input type="number" min="0" step="any" max={HPDI_LIMITS.point} className={input} value={row.max}
              onChange={event => changeRow(row.id, { max: event.target.value })} />
          </label>
          {row.max && (+row.max <= 0 || (row.earned !== '' && (+row.earned < 0 || +row.earned > +row.max))) &&
            <p className="col-span-2 text-sm text-red-600">{uiCopy("Điểm tối đa phải dương. Điểm đạt phải nằm trong thang điểm của tiêu chí.")}</p>}
        </> : <label className="col-span-2">{uiCopy("Lý do không áp dụng")}
          <input className={input} maxLength={HPDI_LIMITS.text} value={row.reason}
            onChange={event => changeRow(row.id, { reason: event.target.value })} />
        </label>}
        {entry.criteria.length > 1 && <button type="button" className={action + ' col-span-2 justify-self-end'}
          aria-label={'Xóa tiêu chí ' + (index + 1) + ' trục ' + axis.key}
          onClick={() => onChange({ ...entry, criteria: entry.criteria.filter(item => item.id !== row.id) })}>{uiCopy("Xóa tiêu chí")}</button>}
      </div>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={action} disabled={entry.criteria.length >= HPDI_LIMITS.criteria}
        onClick={() => onChange({ ...entry, criteria: [...entry.criteria, emptyCriterion()] })}>{uiCopy("Thêm tiêu chí")}</button>
      {max > 0 && <p className="text-sm font-semibold">{uiCopy("Tổng dòng hợp lệ")}{" "} {format(earned)} / {format(max)}</p>}
    </div>
    <label className="mt-4 block text-sm">{uiCopy("Hệ số thực chứng")}
      <select className={input} value={entry.factor} onChange={event => onChange({ ...entry, factor: event.target.value })}>
        <option value="">{uiCopy("Chọn theo bằng chứng vận hành")}</option>
        {axis.levels.map(([value, label]) => <option key={value} value={value}>{value.toLocaleString('vi-VN')} · {label}</option>)}
      </select>
    </label>
    <label className="mt-3 block text-sm">{uiCopy("Bằng chứng và lý do chọn hệ số")}
      <textarea className={input} rows={3} maxLength={HPDI_LIMITS.evidence} value={entry.evidence}
        onChange={event => onChange({ ...entry, evidence: event.target.value })} />
      <span className="text-xs text-dx-muted">{axis.evidence}</span>
    </label>
  </fieldset>;
}

function HpdiResult({ scores, quick }: { scores: HpdiScores | null; quick: boolean }) {
  const uiCopy = useWorkspaceText();
  return <section className={panel} aria-labelledby="hpdi-result">
    <h2 id="hpdi-result" tabIndex={-1} className="scroll-mt-24 font-semibold">{quick ? 'HPDI sơ bộ' : 'Tỷ trọng điều hành HPDI'}</h2>
    <p className="mt-1 text-sm text-dx-muted">{quick ? 'Mỗi câu đóng góp từ 0% đến 30%. H là phần còn lại của 100%.'
      : 'P, D, I = (tổng điểm đạt / tổng điểm tối đa) × hệ số thực chứng × 30%. H là phần còn lại của 100%.'}</p>
    {scores ? <>
      <dl className="mt-4 grid grid-cols-4 gap-2 text-sm">
        {['H', 'P', 'D', 'I'].map((name, index) => <div key={name} className="rounded-lg bg-dx-subtle p-2">
          <dt className="text-dx-muted">{name}</dt><dd className="font-semibold">{percent(scores[index])}</dd>
        </div>)}
      </dl>
      <Radar scores={scores} />
      <p className="text-xs text-dx-muted">{uiCopy("Tâm là 0%. Vành ngoài là H 100% và P/D/I 30%.")}</p>
      {quick && <p className="mt-2 text-sm font-semibold">{quickHpdiLevel(scores[0])}</p>}
    </> : <p className="mt-4 text-sm">{quick ? 'Trả lời đủ ba câu để xem kết quả.' : 'Hoàn tất điểm, hệ số và bằng chứng cho cả ba trục để xem kết quả.'}</p>}
  </section>;
}

function DssReference({ scope }: { scope?: string }) {
  const uiCopy = useWorkspaceText();
  const evidence = useQuery({
    queryKey: ['hpdi', 'executive-evidence', scope],
    queryFn: () => api.get<{
      demo?: boolean;
      activeSource: { label: string };
      lagging: { totalReceived: number; completionRatePct: number | null };
      leading: { pendingApprovals: number };
    }>('/v1/capabilities/dss/executive'),
  });
  return <section className={panel + ' text-sm'}>
    <h2 className="font-semibold">{uiCopy("Dữ liệu đối chiếu từ DSS")}</h2>
    {evidence.isPending && <p role="status">{uiCopy("Đang tải dữ liệu vận hành…")}</p>}
    {evidence.isError && <p role="alert">{formatApiError(evidence.error)}</p>}
    {evidence.data?.demo && <p className="text-dx-muted">{uiCopy("Dữ liệu minh họa không dùng để chấm thực chứng.")}</p>}
    {evidence.data && !evidence.data.demo && <>
      <p>{evidence.data.activeSource.label}</p>
      <p>{uiCopy("Đã tiếp nhận")}{" "} {evidence.data.lagging.totalReceived ?? '—'} {" "}{uiCopy("· Tỷ lệ hoàn thành")}{" "} {
        evidence.data.lagging.completionRatePct == null ? '—' : percent(evidence.data.lagging.completionRatePct)
      }</p>
      <p>{uiCopy("Yêu cầu chờ duyệt")}{" "} {evidence.data.leading.pendingApprovals ?? '—'}</p>
    </>}
    {!evidence.data?.demo && <p className="mt-2 text-dx-muted">{uiCopy("Đối chiếu kỳ và phạm vi trước khi dùng số liệu DSS làm bằng chứng.")}</p>}
  </section>;
}

function AssessmentHistory({ history, offset, setOffset, onShare }: {
  history?: HistoryPage; offset: number; setOffset: (offset: number) => void; onShare?: (id: string) => void;
}) {
  const uiCopy = useWorkspaceText();
  if (!history) return null;
  return <section className={panel}>
    <h2 className="font-semibold">{uiCopy("Hồ sơ đã lưu của tổ chức")}</h2>
    {!history.items.length && <p className="mt-2 text-sm text-dx-muted">{uiCopy("Chưa có hồ sơ ở trang này.")}</p>}
    {history.items.map(item => <details key={item.id} className="mt-3 rounded-lg border border-dx-line px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">{item.period} · {item.scope} {" "}{uiCopy("· H")}{" "} {percent(item.scores[0])}</summary>
      <p className="mt-2 break-words">{HPDI_PROFILES[item.profile]} · {item.industry} · {item.methodVersion}</p>
      <p className="break-words">{uiCopy("Nguồn DTI")}{" "} {item.dtiSource}</p>
      <p className="break-words text-dx-muted">{uiCopy("Người lưu")}{" "} {item.createdBy} · {new Date(item.createdAt).toLocaleString('vi-VN')}</p>
      {onShare && <button type="button" className={action + ' mt-2'} onClick={() => onShare(item.id)}>{uiCopy("Chia sẻ hồ sơ vào DSS đã chọn")}</button>}
      {HPDI_AXES.map(({ key, title }, index) => {
        const axis = item.axes[key];
        const { earned, max } = summarizeHpdiCriteria(axis.criteria);
        return <div key={key} className="mt-3 break-words border-t border-dx-line pt-2">
          <h3 className="font-semibold">{key} · {title} · {percent(item.scores[index + 1])}</h3>
          <p>{earned} / {max} {" "}{uiCopy("· Hệ số")}{" "} {axis.factor.toLocaleString('vi-VN')}</p>
          <p className="whitespace-pre-wrap">{axis.evidence}</p>
          <ul className="mt-1 list-disc ps-5 text-dx-muted">{axis.criteria.map(row => <li key={row.reference}>
            {row.reference} · {row.status === 'scored' ? row.earned + ' / ' + row.max : 'Không áp dụng · ' + row.reason}
          </li>)}</ul>
        </div>;
      })}
    </details>)}
    {(offset > 0 || offset + pageSize < history.total) && <div className="mt-3 flex gap-2">
      <button type="button" className={action} disabled={offset === 0} onClick={() => setOffset(offset - pageSize)}>{uiCopy("Trang trước")}</button>
      <button type="button" className={action} disabled={offset + pageSize >= history.total} onClick={() => setOffset(offset + pageSize)}>{uiCopy("Trang sau")}</button>
    </div>}
  </section>;
}

export function HpdiDashboard({ draftScope, onShare }: { draftScope?: string; onShare?: (id: string) => void }) {
  const uiCopy = useWorkspaceText();
  const draftKey = draftScope ? 'synapsedx.hpdi.v2:' + draftScope : undefined;
  const [draft, setDraft] = useState(() => loadDraft(draftKey));
  const [legacy] = useState(() => loadLegacyDraft(draftScope));
  const [mode, setMode] = useState<'detail' | 'quick'>('detail');
  const [quickPoints, setQuickPoints] = useState<Array<number | null>>([null, null, null]);
  const [offset, setOffset] = useState(0);
  const queryClient = useQueryClient();
  const historyKey = ['hpdi', 'history', draftScope];
  const history = useQuery({
    queryKey: [...historyKey, offset],
    enabled: !!draftScope && mode === 'detail',
    queryFn: () => api.get<HistoryPage>(HPDI_RECORDS_PATH + '?limit=' + pageSize + '&offset=' + offset),
  });
  const save = useMutation({
    mutationFn: (value: HpdiAssessmentInput) => api.post<HpdiAssessment>(HPDI_RECORDS_PATH, value),
    onSuccess: () => {
      setOffset(0);
      void queryClient.invalidateQueries({ queryKey: historyKey });
    },
  });
  useEffect(() => {
    if (!draftKey) return;
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* Optional browser storage. */ }
  }, [draftKey, draft]);
  const raw = { ...draft, axes: { P: rawAxis(draft.axes.P), D: rawAxis(draft.axes.D), I: rawAxis(draft.axes.I) } };
  const p = parseHpdiAxis('P', raw.axes.P);
  const d = parseHpdiAxis('D', raw.axes.D);
  const i = parseHpdiAxis('I', raw.axes.I);
  const completeAxes = [p, d, i].filter(Boolean).length;
  const assessment = parseHpdiAssessment(raw);
  const scores = mode === 'quick' ? quickHpdiScores(quickPoints) : p && d && i ? hpdiScores({ P: p, D: d, I: i }) : null;
  function change(patch: Partial<Draft>) {
    setDraft(current => ({ ...current, ...patch }));
    if (!save.isPending) save.reset();
  }
  function changeAxis(axis: HpdiAxis, value: AxisDraft) {
    setDraft(current => ({ ...current, axes: { ...current.axes, [axis]: value } }));
    if (!save.isPending) save.reset();
  }
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2" role="group" aria-label={uiCopy("Phương thức đánh giá HPDI")}>
      <button type="button" className={mode === 'detail' ? primary : action} aria-pressed={mode === 'detail'}
        onClick={() => setMode('detail')}>{uiCopy("Đánh giá theo DTI")}</button>
      <button type="button" className={mode === 'quick' ? primary : action} aria-pressed={mode === 'quick'}
        onClick={() => setMode('quick')}>{uiCopy("Khảo sát nhanh")}</button>
    </div>
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className="min-w-0 space-y-4">
        {mode === 'detail' ? <>
          <section className={panel}>
            <h2 className="font-semibold">{uiCopy("Nguồn điểm DTI và phạm vi")}</h2>
            <p className="mt-1 text-sm text-dx-muted">{uiCopy("Chọn cùng kỳ và phạm vi cho cả ba trục. Đối chiếu câu trả lời giữa lãnh đạo, quản lý và nhân viên thực thi trước khi dùng điểm.")}</p>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              <label>{uiCopy("Bộ tiêu chí DTI")}
                <select className={input} value={draft.profile}
                  onChange={event => change({ profile: event.target.value as Draft['profile'] })}>
                  <option value="">{uiCopy("Chọn bộ tiêu chí")}</option>
                  {Object.entries(HPDI_PROFILES).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                </select>
              </label>
              <label>{uiCopy("Kỳ đánh giá")}
                <input className={input} type="month" value={draft.period} onChange={event => change({ period: event.target.value })} />
              </label>
              <label>{uiCopy("Ngành hoặc lĩnh vực")}
                <input className={input} value={draft.industry} maxLength={HPDI_LIMITS.text} onChange={event => change({ industry: event.target.value })} />
              </label>
              <label>{uiCopy("Phạm vi tổ chức hoặc luồng việc")}
                <input className={input} value={draft.scope} maxLength={HPDI_LIMITS.text} onChange={event => change({ scope: event.target.value })} />
              </label>
              <label className="sm:col-span-2">{uiCopy("Mã, liên kết hoặc phiên bản bảng điểm DTI")}
                <input className={input} value={draft.dtiSource} maxLength={HPDI_LIMITS.text} onChange={event => change({ dtiSource: event.target.value })} />
              </label>
            </div>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium">{uiCopy("Cách ghi tiêu chí và cộng điểm")}</summary>
              <ul className="mt-2 list-disc space-y-1 ps-5 text-dx-muted">
                <li>{uiCopy("Dùng Phụ lục I và nhóm ngành tương ứng cho SME. Với doanh nghiệp lớn, ghi mã tiêu chí thực tế theo Phụ lục II và đối chiếu nội dung với từng trục.")}</li>
                <li>{uiCopy("Chép điểm đạt và điểm tối đa từ cùng bảng điểm. Với mã dùng chung như 2.3 hoặc 7.2, ghi rõ mục con và chỉ lấy phần điểm tương ứng với từng trục.")}</li>
                <li>{uiCopy("Ghi 0 điểm khi tiêu chí áp dụng nhưng chưa đạt. Nếu không áp dụng, ghi lý do. Trục chỉ cộng các dòng có chấm điểm và cần ít nhất một dòng hợp lệ.")}</li>
                <li>{uiCopy("Chọn mức cao nhất có bằng chứng đáp ứng đầy đủ trong phạm vi đánh giá. Nếu tổng điểm đạt của P bằng 0, dùng hệ số P thấp nhất để ghi nhận P bằng 0%.")}</li>
              </ul>
              <p className="mt-2 text-dx-muted">{uiCopy("Ví dụ đầy đủ với P 8/10 × 0,66, D 6/10 × 0,50 và I 5/10 × 0,33. Sau khi nhân mỗi trục với 30%, kết quả là P 15,84%, D 9%, I 4,95% và H 70,21%.")}</p>
            </details>
            <p className="mt-3 flex flex-wrap gap-4 text-sm">
              <a className="text-dx-accent underline" href={nationalDti} target="_blank" rel="noreferrer">{uiCopy("Bộ tiêu chí 1567/QĐ-BKHCN")}</a>
              <a className="text-dx-accent underline" href={guideScoring} target="_blank" rel="noreferrer">{uiCopy("Phương pháp DX-OS §2.4")}</a>
            </p>
          </section>
          {legacy && <details className={panel + ' text-sm'}>
            <summary className="cursor-pointer font-medium">{uiCopy("Điểm từ bản nháp trước đây")}</summary>
            <p className="mt-2 text-dx-muted">{uiCopy("Đối chiếu các số đã nhập với bảng điểm nguồn khi điền từng tiêu chí.")}</p>
            <ul className="mt-1 space-y-1">{HPDI_AXES.map(({ key }, index) => <li key={key}>
              {key} · {legacy[index].earned || '—'} / {legacy[index].max || '—'} {" "}{uiCopy("· Hệ số")}{" "} {legacy[index].supp || '—'}
            </li>)}</ul>
          </details>}
          <DssReference scope={draftScope} />
          {HPDI_AXES.map(axis => <AxisEditor key={axis.key} axis={axis} entry={draft.axes[axis.key]} profile={draft.profile}
            onChange={value => changeAxis(axis.key, value)} />)}
          <div className={panel + ' space-y-2 text-sm'}>
            <p role="status">{completeAxes}/3 trục đã có điểm và bằng chứng</p>
            {scores && <a className="block text-dx-accent underline xl:hidden" href="#hpdi-result">{uiCopy("Xem kết quả HPDI")}</a>}
            {history.data?.permissions?.canSave && <button type="button" className={primary}
              disabled={!assessment || save.isPending} onClick={() => assessment && save.mutate(assessment)}>
              {save.isPending ? 'Đang lưu…' : 'Lưu hồ sơ cho tổ chức'}
            </button>}
            {history.data?.permissions?.canSave === false && <p className="text-dx-muted">{uiCopy("Tài khoản này có quyền xem hồ sơ. Người có quyền ghi báo cáo có thể lưu kết quả.")}</p>}
            {save.isSuccess && <p role="status">{uiCopy("Đã lưu hồ sơ kỳ")}{" "} {save.data.period}.</p>}
            {save.isError && <p role="alert">{formatApiError(save.error)}</p>}
          </div>
          {draftScope && history.isPending && <p className={panel + ' text-sm'} role="status">{uiCopy("Đang tải hồ sơ của tổ chức…")}</p>}
          {history.isError && <p role="alert" className={panel + ' text-sm'}>{formatApiError(history.error)}</p>}
          <AssessmentHistory history={history.data} offset={offset} setOffset={setOffset} onShare={onShare} />
        </> : <>
          <section className={panel}>
            <h2 className="font-semibold">{uiCopy("Ba câu hỏi về vận hành thực tế")}</h2>
            <p className="mt-1 text-sm text-dx-muted">{uiCopy("Dùng cùng một luồng việc và chọn theo những gì đã diễn ra trong kỳ quan sát gần nhất. Kết quả là ước tính sơ bộ theo bài khảo sát DX-OS §2.6.")}</p>
            <a className="mt-2 inline-block text-sm text-dx-accent underline" href={guideQuick} target="_blank" rel="noreferrer">{uiCopy("Xem bài khảo sát DX-OS §2.6")}</a>
          </section>
          {HPDI_AXES.map((axis, index) => <fieldset key={axis.key} className={panel}>
            <legend className="px-2 font-semibold">{axis.key} · {axis.title}</legend>
            <p className="mb-2 text-sm">{axis.question}</p>
            {axis.quick.map((label, level) => <label key={label} className="flex cursor-pointer items-start gap-2 rounded-lg py-2 text-sm">
              <input type="radio" className="mt-1 accent-dx-accent" name={'quick-hpdi-' + axis.key} checked={quickPoints[index] === HPDI_QUICK_POINTS[level]}
                onChange={() => setQuickPoints(previous => previous.map((point, i) => i === index ? HPDI_QUICK_POINTS[level] : point))} />
              <span>{HPDI_QUICK_POINTS[level]}% · {label}</span>
            </label>)}
          </fieldset>)}
          {scores && <a className="block text-sm text-dx-accent underline xl:hidden" href="#hpdi-result">{uiCopy("Xem HPDI sơ bộ")}</a>}
        </>}
      </div>
      <div className="min-w-0 space-y-4">
        <HpdiResult scores={scores} quick={mode === 'quick'} />
        <HpdiArchetypes scores={scores} />
      </div>
    </div>
  </div>;
}
