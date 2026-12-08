// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  HPDI_AUTOMATIC_PATH, HPDI_DSS_TARGETS, HPDI_SHARE_PATH,
} from '../../../../capabilities-service/src/hpdi-method';
import type {
  HpdiDssShare, HpdiDssTarget, HpdiOperationalAssessment,
} from '../../../../capabilities-service/src/hpdi-method';
import { HpdiDashboard } from '../../components/workspaces/HpdiDashboard';
import { percent, Radar } from '../../components/workspaces/HpdiRadar';
import { Button, Card, selectClassName } from '../../components/ui';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { hasRole } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';

type ShareState = { version: number; value: HpdiDssShare | null };
const targets = Object.entries(HPDI_DSS_TARGETS) as [HpdiDssTarget, string][];

export function HpdiAdminPage() {
  const context = useAuthStore(state => state.context);
  if (!context?.isOrganizationAdmin && !hasRole(context, 'admin')) {
    return <h1 className="text-xl font-semibold">HPDI dành cho quản trị viên tổ chức</h1>;
  }
  const scope = context?.tenant && context.user?.id ? JSON.stringify([context.tenant, context.user.id]) : '';
  return <HpdiAdmin key={scope} scope={scope} />;
}

function HpdiAdmin({ scope }: { scope: string }) {
  const client = useQueryClient();
  const [view, setView] = useState<'auto' | 'manual'>('auto');
  const [observationScope, setObservationScope] = useState<HpdiDssTarget>('org');
  const [target, setTarget] = useState<HpdiDssTarget>('org');
  const [selected, setSelected] = useState('');
  const shareKey = ['hpdi-shares', scope];
  const operationalKey = ['hpdi-operational', scope];
  const shares = useQuery({
    queryKey: shareKey,
    queryFn: () => api.get<{ shares: Record<HpdiDssTarget, ShareState> }>(HPDI_SHARE_PATH),
  });
  const listed = useQuery({
    queryKey: operationalKey, enabled: view === 'auto',
    queryFn: () => api.get<{ items: HpdiOperationalAssessment[] }>(HPDI_AUTOMATIC_PATH + '?limit=50'),
  });
  const collect = useMutation({
    mutationFn: () => api.post<HpdiOperationalAssessment>(HPDI_AUTOMATIC_PATH, { target: observationScope }),
    onSuccess: value => {
      setSelected(value.id);
      void client.invalidateQueries({ queryKey: operationalKey });
    },
  });
  const publish = useMutation({
    mutationFn: (input: { target: HpdiDssTarget; assessmentId: string | null }) => {
      const version = shares.data?.shares[input.target].version;
      if (version === undefined) throw new Error('Chưa tải được trạng thái chia sẻ');
      return api.put<{ value: HpdiDssShare | null }>(HPDI_SHARE_PATH, { ...input, version });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: shareKey });
      void client.invalidateQueries({ queryKey: ['hpdi-dss'] });
    },
  });
  const items = listed.data?.items ?? [];
  const current = (collect.data?.id === selected ? collect.data : items.find(item => item.id === selected)) ?? items[0];
  const operationalTarget = current?.target ?? targets.find(([, label]) => label === current?.scope)?.[0];
  const shareAssessment = (assessmentId: string) => publish.mutate({ target, assessmentId });

  return <div className="space-y-4">
    <h1 className="text-2xl font-semibold">Quản trị đánh giá HPDI</h1>
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">Chia sẻ kết quả vào DSS</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">DSS đích
          <select className={selectClassName + ' mt-1 block'} value={target} onChange={event => setTarget(event.target.value as HpdiDssTarget)}>
            {targets.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        {shares.data?.shares[target].value && <Button variant="ghost" disabled={publish.isPending}
          onClick={() => publish.mutate({ target, assessmentId: null })}>Thu hồi khỏi DSS</Button>}
      </div>
      {shares.isPending && <p role="status">Đang tải trạng thái chia sẻ…</p>}
      {shares.isError && <p role="alert">{formatApiError(shares.error)}</p>}
      {shares.data && <ul className="space-y-1 text-sm text-dx-muted">
        {targets.map(([key, name]) => {
          const share = shares.data.shares[key].value;
          return <li key={key}>{name} · {share ? share.period + ' · ' + share.scope + ' · H ' + percent(share.scores[0]) : 'Chưa chia sẻ'}</li>;
        })}
      </ul>}
      {publish.isSuccess && <p role="status">{publish.data.value ? 'Đã chia sẻ kết quả vào DSS.' : 'Đã thu hồi kết quả khỏi DSS.'}</p>}
      {publish.isError && <p role="alert">{formatApiError(publish.error)}</p>}
    </Card>

    <div className="flex flex-wrap gap-2" role="group" aria-label="Phương thức quản trị HPDI">
      <Button variant={view === 'auto' ? 'primary' : 'ghost'} aria-pressed={view === 'auto'} onClick={() => setView('auto')}>Dữ liệu vận hành</Button>
      <Button variant={view === 'manual' ? 'primary' : 'ghost'} aria-pressed={view === 'manual'} onClick={() => setView('manual')}>Cấu hình và chấm DTI</Button>
    </div>
    {view === 'manual' ? <HpdiDashboard draftScope={scope} onShare={shares.isSuccess && !publish.isPending ? shareAssessment : undefined} /> :
      <Card className="space-y-4 p-4">
        <h2 className="font-semibold">Đánh giá tự động từ dữ liệu thật</h2>
        <p className="text-sm text-dx-muted">Dùng dữ liệu 90 ngày gần nhất và danh mục dataset hiện hành.
          P, D, I lấy trung bình chỉ báo có mẫu nhân 30%. I đo dấu vết sử dụng được ghi nhận. H là phần còn lại của 100%.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">Phạm vi quan sát
            <select className={selectClassName + ' mt-1 block'} value={observationScope}
              onChange={event => setObservationScope(event.target.value as HpdiDssTarget)}>
              {targets.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <Button variant="primary" disabled={collect.isPending} onClick={() => collect.mutate()}>
            {collect.isPending ? 'Đang thu thập dữ liệu…' : 'Chạy đánh giá và lưu bộ dữ liệu'}
          </Button>
        </div>
        {(listed.isError || collect.isError) && <p role="alert">{formatApiError(collect.error ?? listed.error)}</p>}
        {items.length > 1 && <label className="block text-sm">Bộ dữ liệu đã lưu
          <select className={selectClassName + ' mt-1'} value={current?.id} onChange={event => setSelected(event.target.value)}>
            {items.map(item => <option key={item.id} value={item.id}>{item.scope} · {new Date(item.createdAt).toLocaleString('vi-VN')}</option>)}
          </select>
        </label>}
        {current && <div className="space-y-3">
          <p className="text-sm">{current.scope} · {current.from.slice(0, 10)} đến {current.createdAt.slice(0, 10)} · {current.methodVersion}</p>
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_auto]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-dx-line"><th className="p-2">Chỉ báo</th><th className="p-2">Nguồn</th><th className="p-2">Đạt / mẫu</th></tr></thead>
                <tbody>{current.indicators.map(item => <tr key={item.id} className="border-b border-dx-line">
                  <td className="p-2">{item.axis} · {item.label}</td><td className="p-2">{item.source}</td>
                  <td className="whitespace-nowrap p-2">{item.denominator ? item.numerator + ' / ' + item.denominator : 'Chưa có mẫu'}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {current.scores ? <Radar scores={current.scores} /> : <p className="text-sm text-dx-muted">Chưa đủ dữ liệu để vẽ cả bốn trục.</p>}
          </div>
          {current.scores && <Button variant="primary" disabled={!shares.isSuccess || publish.isPending || target !== operationalTarget} onClick={() => shareAssessment(current.id)}>
            Chia sẻ kết quả vào DSS {HPDI_DSS_TARGETS[target]}
          </Button>}
          {current.scores && operationalTarget && target !== operationalTarget && <p className="text-sm text-dx-muted">
            Chọn DSS {HPDI_DSS_TARGETS[operationalTarget]} để chia sẻ đánh giá này.
          </p>}
        </div>}
      </Card>}
  </div>;
}
