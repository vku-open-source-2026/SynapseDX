// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { DSS_DEMO_HPDI } from '../../../../capabilities-service/src/dss-source-catalog';
import { HPDI_DSS_PATH, HPDI_DSS_TARGETS, HPDI_OPERATIONAL_VERSION } from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiDssShare } from '../../../../capabilities-service/src/hpdi-method';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { canOpenView } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';
import { Button, Card, Skeleton } from '../ui';
import { Radar, percent } from './HpdiRadar';

const axes = ['H · Con người', 'P · Quy trình', 'D · Dữ liệu', 'I · Trí tuệ'];

export function DssHpdiSummary({ demo, workspace }: { demo: boolean; workspace: 'city' | 'sos' | null }) {
  const uiCopy = useWorkspaceText();
  const identity = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  const canManage = useAuthStore(state => canOpenView(state.context, 'hpdi'));
  const target = workspace ?? 'org';
  const query = useQuery({
    queryKey: ['hpdi-dss', identity, target],
    queryFn: () => api.get<{ assessment: HpdiDssShare | null }>(HPDI_DSS_PATH),
    enabled: !demo,
    refetchInterval: 60_000,
    retry: false,
  });
  const share = demo ? null : query.data?.assessment;
  const scores = demo ? DSS_DEMO_HPDI[workspace ?? 'city'] : share?.scores;
  const measurement = share?.methodVersion === HPDI_OPERATIONAL_VERSION ? 'Dữ liệu vận hành' : 'DTI và thực chứng';
  const lastChecked = query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null;
  return <Card className="space-y-3 p-4" aria-labelledby="dss-hpdi-title">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="font-semibold" id="dss-hpdi-title">Monitor HPDI</h2>
        <p className="mt-1 text-sm text-dx-muted">
          {HPDI_DSS_TARGETS[target]} · {demo ? 'Điểm mô phỏng' : 'Đánh giá đã chia sẻ · Kiểm tra mỗi phút'}
        </p>
      </div>
      {!demo && <Button type="button" variant="ghost" disabled={query.isFetching} onClick={() => void query.refetch()} className="print:hidden">
        <RefreshCw size={14} aria-hidden="true" />
        {query.isFetching ? 'Đang cập nhật HPDI…' : 'Cập nhật HPDI'}
      </Button>}
    </div>
    {!demo && query.isPending && <Skeleton className="h-20 w-full" aria-label="Đang tải đánh giá HPDI" />}
    {!demo && query.isError && <p className="break-words text-sm" role="alert">
      {share ? 'Đang hiển thị đánh giá từ lần tải thành công gần nhất. ' : ''}{formatApiError(query.error, 'Không tải được đánh giá HPDI.')}
    </p>}
    {!demo && query.isSuccess && !share && <div className="space-y-1 text-sm">
      <p role="status">Quản trị viên chưa chia sẻ đánh giá HPDI cho phạm vi này.</p>
      {canManage && <a className="inline-flex min-h-10 items-center text-dx-accent underline" href="/admin/hpdi">Mở quản trị HPDI</a>}
    </div>}
    {scores && <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)]">
      <div className="min-w-0 space-y-2">
        {share && <p className="break-words text-sm text-dx-muted">{share.scope} {" "}{uiCopy("· Kỳ")}{" "} {share.period} · {measurement}</p>}
        <dl className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">{axes.map((axis, index) =>
          <div key={axis} className="rounded-lg bg-dx-subtle px-2.5 py-2">
            <dt className="font-medium text-dx-muted">{axis}</dt>
            <dd className="font-semibold tabular-nums">{percent(scores[index])}</dd>
          </div>)}</dl>
        {share && <p className="text-xs text-dx-muted">Chia sẻ ngày {new Date(share.sharedAt).toLocaleDateString('vi-VN', { timeZone: 'UTC' })} (UTC).</p>}
      </div>
      <div className="mx-auto w-full max-w-48"><Radar scores={scores} /></div>
    </div>}
    {!demo && lastChecked && <p className="text-xs text-dx-muted">
      Kiểm tra thành công lúc <time dateTime={lastChecked.toISOString()}>{lastChecked.toLocaleTimeString('vi-VN', { timeZone: 'UTC' })} UTC</time>.
    </p>}
  </Card>;
}
