// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useEffect, useState } from 'react';

const axes = [
  { key: 'P', title: 'Quy trình', criteria: '2.2, 2.4, 2.5, 2.6, 7.2', levels: [['0.33', 'Phần mềm rời rạc'], ['0.66', 'Liên thông một phần'], ['1', 'Liên thông và chặn sai quy trình']] },
  { key: 'D', title: 'Dữ liệu', criteria: '2.1, 2.3, 7.2', levels: [['0', 'Tổng hợp thủ công theo ngày'], ['0.5', 'Kết xuất theo giờ'], ['1', 'Dashboard tự động thời gian thực']] },
  { key: 'I', title: 'Trí tuệ', criteria: '2.3, 7.2', levels: [['0', 'Chưa dùng AI'], ['0.33', 'Trợ lý hỏi đáp'], ['0.66', 'Dự báo và khuyến nghị'], ['1', 'Tự kích hoạt nghiệp vụ']] },
];

type Entry = { earned: string; max: string; supp: string };

function validEntry({ earned, max, supp }: Entry, index: number) {
  return earned.trim() !== '' && Number.isFinite(+earned) && Number.isFinite(+max) &&
    +max > 0 && +earned >= 0 && +earned <= +max && axes[index].levels.some(([v]) => v === supp);
}

export function hpdiScores(entries: Entry[]) {
  if (entries.length !== axes.length || !entries.every(validEntry)) return null;
  const weights = entries.map(({ earned, max, supp }) => (+earned / +max) * +supp * 30);
  return [100 - weights.reduce((sum, n) => sum + n, 0), ...weights];
}

function interpretation([h, p, d, i]: number[]) {
  if (p === 30 && d === 30 && i === 30) return 'Kim cương toàn vẹn · Cả ba trục hệ thống đạt mức tối đa.';
  if (h >= 70 && p <= 10 && Math.max(d, i) > 10) return 'Gần mẫu Ảo giác công nghệ · Đối chiếu chất lượng đầu vào và rào chắn quy trình.';
  if (p >= 20 && d <= 5 && i <= 5) return 'Gần mẫu Cánh diều lệch tâm · Quy trình đã mạnh, năng lực khai thác dữ liệu còn thấp.';
  if (h >= 80 && Math.max(p, d, i) <= 10) return 'Gần mẫu Mũi giáo phân mảnh · Việc điều hành phụ thuộc nhiều vào thao tác của con người.';
  return 'Hồ sơ hỗn hợp · Đối chiếu từng trục với bằng chứng vận hành.';
}

const inputClass = 'w-full rounded-lg border border-dx-line bg-dx-surface p-2 text-dx-fg';
const names = ['H', 'P', 'D', 'I'];
const point = (axis: number, ratio: number) => [
  150 + [0, 95, 0, -95][axis] * ratio,
  135 + [-95, 0, 95, 0][axis] * ratio,
];
const percent = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + '%';

const emptyEntries = () => axes.map(() => ({ earned: '', max: '', supp: '' }));

function loadDraft(key?: string): Entry[] {
  if (key) {
    try {
      const draft: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(draft) && draft.length === axes.length &&
          draft.every(entry => entry && ['earned', 'max', 'supp'].every(field => typeof entry[field] === 'string'))) return draft;
    } catch { /* Storage may be unavailable in some browser sessions. */ }
  }
  return emptyEntries();
}

export function HpdiDashboard({ draftScope }: { draftScope?: string }) {
  const draftKey = draftScope ? 'synapsedx.hpdi.v1:' + draftScope : undefined;
  const [entries, setEntries] = useState<Entry[]>(() => loadDraft(draftKey));
  useEffect(() => {
    if (!draftKey) return;
    try { localStorage.setItem(draftKey, JSON.stringify(entries)); } catch { /* Optional browser storage. */ }
  }, [draftKey, entries]);
  const evidence = useQuery({
    queryKey: ['hpdi', 'executive-evidence', draftScope],
    queryFn: () => api.get<{
      activeSource: { label: string };
      lagging: { totalReceived: number; completionRatePct: number | null };
      leading: { pendingApprovals: number };
    }>('/v1/capabilities/dss/executive'),
  });
  const scores = hpdiScores(entries);
  const completed = entries.filter(validEntry).length;
  function change(index: number, field: keyof Entry, value: string) {
    setEntries(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }
  return <section className="grid items-start gap-5 xl:grid-cols-2">
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dx-line bg-dx-surface p-4 text-sm">
        <p role="status" className="me-auto font-medium">{completed}/{axes.length} trục đã điền hợp lệ</p>
        {scores && <a href="#hpdi-result" className="min-h-11 rounded-lg bg-indigo-600 px-3 py-3 font-semibold text-white xl:hidden">Xem kết quả</a>}
        <button type="button" className="min-h-11 rounded-lg border border-dx-line px-3 py-2"
          disabled={!entries.some(entry => entry.earned || entry.max || entry.supp)}
          onClick={() => setEntries(emptyEntries())}>Xóa điểm đã nhập</button>
      </div>
      <div className="rounded-xl border border-dx-line p-4 text-sm">
        <h2 className="font-semibold">Dữ liệu đối chiếu từ DSS</h2>
        {evidence.isPending && <p role="status">Đang tải dữ liệu vận hành…</p>}
        {evidence.isError && <p role="alert">{formatApiError(evidence.error)}</p>}
        {evidence.data && <>
          <p>{evidence.data.activeSource.label}</p>
          <p>Đã tiếp nhận: {evidence.data.lagging.totalReceived ?? '—'} · Tỷ lệ hoàn thành: {
            evidence.data.lagging.completionRatePct == null ? '—' : percent(evidence.data.lagging.completionRatePct)
          }</p>
          <p>Yêu cầu chờ duyệt: {evidence.data.leading.pendingApprovals ?? '—'}</p>
        </>}
        <p className="mt-2 text-dx-muted">Nhập điểm DTI và chọn hệ số theo bằng chứng của từng trục.</p>
      </div>
      {axes.map((axis, i) => <fieldset key={axis.key} className="rounded-xl border border-dx-line p-4">
        <legend className="px-2 font-semibold">{axis.key} · {axis.title}</legend>
        <p className="mb-3 text-xs text-dx-muted">Tiêu chí DTI {axis.criteria}</p>
        <div className="grid grid-cols-2 gap-3 text-sm">
          {(['earned', 'max'] as const).map(field => <label key={field}>{field === 'earned' ? 'Điểm đạt' : 'Điểm tối đa'}
            <input type="number" step="any" min="0" className={inputClass} value={entries[i][field]} onChange={e => change(i, field, e.target.value)} />
          </label>)}
          <label className="col-span-2">Hệ số thực chứng
            <select className={inputClass} value={entries[i].supp} onChange={e => change(i, 'supp', e.target.value)}>
              <option value="">Chọn theo thực tế vận hành</option>
              {axis.levels.map(([v, label]) => <option key={v} value={v}>{v} · {label}</option>)}
            </select>
          </label>
        </div>
        {entries[i].max && (+entries[i].max <= 0 || +entries[i].earned > +entries[i].max || +entries[i].earned < 0) &&
          <p className="text-sm text-red-600">Điểm tối đa phải dương. Điểm đạt phải từ 0 đến điểm tối đa.</p>}
      </fieldset>)}
      {scores && <a href="#hpdi-result" className="block rounded-lg bg-indigo-600 px-3 py-3 text-center text-sm font-semibold text-white xl:hidden">Xem kết quả HPDI</a>}
    </div>
    <div className="self-start rounded-xl border border-dx-line bg-dx-surface p-5 xl:sticky xl:top-20">
      <h2 id="hpdi-result" tabIndex={-1} className="scroll-mt-24 font-semibold">Tỷ trọng điều hành HPDI</h2>
      <p className="mt-2 text-sm text-dx-muted">P, D, I = (điểm đạt / điểm tối đa) × hệ số thực chứng × 30%. H là phần còn lại của 100%.</p>
      {scores ? <>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {scores.map((value, i) => <div key={names[i]} className="rounded-lg bg-dx-subtle p-2">
            <dt className="text-dx-muted">{names[i]}</dt>
            <dd className="font-semibold">{percent(value)}</dd>
          </div>)}
        </dl>
        <svg viewBox="0 0 300 270" role="img"
          aria-label={`Radar tỷ trọng HPDI, ${scores.map((value, i) => names[i] + ' ' + percent(value)).join(', ')}`}
          className="mx-auto w-full max-w-sm">
          {[0.25, 0.5, 0.75, 1].map(r => <polygon key={r} points={names.map((_, i) => point(i, r).join(',')).join(' ')} fill="none" stroke="currentColor" opacity=".2" />)}
          <polygon points={scores.map((v, i) => point(i, v / (i === 0 ? 100 : 30)).join(',')).join(' ')} fill="#14b8a6" fillOpacity=".25" stroke="#0d9488" strokeWidth="2"/>
          {names.map((n, i) => { const [x, y] = point(i, 1.22); return <text key={n} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize="12">{n} {percent(scores[i])}</text>; })}
        </svg>
        <p className="text-xs text-dx-muted">Vành ngoài tương ứng H 100%, P/D/I 30%.</p>
        <p className="mt-4 font-medium">{interpretation(scores)}</p>
        <p className="mt-1 text-xs text-dx-muted">Gợi ý diễn giải theo hình dạng radar, cần đối chiếu với thực tế.</p>
      </> : <p className="mt-5 text-sm">Điền đủ điểm và hệ số hợp lệ của ba trục để xem kết quả.</p>}
    </div>
  </section>;
}
