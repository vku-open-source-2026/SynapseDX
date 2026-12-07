// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useQuery } from '@tanstack/react-query';
import { HPDI_DSS_PATH, HPDI_DSS_TARGETS, HPDI_OPERATIONAL_VERSION } from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiDssShare, HpdiScores } from '../../../../capabilities-service/src/hpdi-method';
import { api } from '../../lib/api';
import { formatApiError, getWorkspaceAppScope } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import { Card } from '../ui';
import { Radar, percent } from './HpdiRadar';

export function DssHpdiSummary({ demo, demoScores }: { demo: boolean; demoScores?: HpdiScores }) {
  const identity = useAuthStore(state => JSON.stringify([state.context?.tenant, state.context?.user?.id, state.session?.obtainedAt]));
  const scope = getWorkspaceAppScope();
  const target = scope === 'city' || scope === 'sos' ? scope : 'org';
  const query = useQuery({
    queryKey: ['hpdi-dss', identity, scope],
    queryFn: () => api.get<{ assessment: HpdiDssShare | null }>(HPDI_DSS_PATH),
    enabled: !demo,
    retry: false,
  });
  const share = demo ? null : query.data?.assessment;
  const scores = demo ? demoScores : share?.scores;
  return <Card className="p-4">
    <div className={scores ? 'grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]' : undefined}>
      <div className="min-w-0">
        <h2 className="font-semibold">Radar HPDI</h2>
        <p className="mt-1 text-sm text-dx-muted">{HPDI_DSS_TARGETS[target]} · {demo ? 'Điểm mô phỏng của kịch bản' : 'Đánh giá đã chia sẻ cho DSS'}</p>
        {!demo && query.isPending && <p role="status" className="mt-2 text-sm">Đang tải đánh giá…</p>}
        {!demo && query.isError && <p className="mt-2 text-sm" role="alert">{formatApiError(query.error)}</p>}
        {!demo && query.isSuccess && !share && <p className="mt-2 text-sm">Quản trị viên chưa chia sẻ đánh giá HPDI cho phạm vi này.</p>}
        {demo && !scores && <p className="mt-2 text-sm">Chưa có điểm HPDI mô phỏng cho kịch bản đang xem.</p>}
        {share && <p className="mt-2 text-sm text-dx-muted [overflow-wrap:anywhere]">{share.scope} · Kỳ {share.period} · {
          share.methodVersion === HPDI_OPERATIONAL_VERSION ? 'Dữ liệu vận hành' : 'Điểm DTI và thực chứng'
        }</p>}
        {scores && <>
        <dl className="mt-3 grid max-w-lg grid-cols-2 gap-2 text-sm min-[26rem]:grid-cols-4">{['H · Con người', 'P · Quy trình', 'D · Dữ liệu', 'I · Trí tuệ'].map((axis, index) =>
          <div key={axis} className="rounded-lg bg-dx-subtle px-2.5 py-2">
            <dt className="font-medium text-dx-muted">{axis}</dt><dd className="font-semibold tabular-nums">{percent(scores[index])}</dd>
          </div>)}</dl>
        {share && <p className="mt-3 text-xs text-dx-muted">Quản trị viên chia sẻ ngày {new Date(share.sharedAt).toLocaleDateString('vi-VN')}.</p>}
        </>}
      </div>
      {scores && <div className="mx-auto w-full max-w-64"><Radar scores={scores} /></div>}
    </div>
  </Card>;
}
