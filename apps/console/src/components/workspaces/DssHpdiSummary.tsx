// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useQuery } from '@tanstack/react-query';
import { HPDI_DSS_PATH, HPDI_OPERATIONAL_VERSION } from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiDssShare } from '../../../../capabilities-service/src/hpdi-method';
import { api } from '../../lib/api';
import { formatApiError, getWorkspaceAppScope } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import { Card } from '../ui';
import { Radar, percent } from './HpdiRadar';

export function DssHpdiSummary() {
  const tenant = useAuthStore(state => state.context?.tenant);
  const user = useAuthStore(state => state.context?.user?.id);
  const query = useQuery({
    queryKey: ['hpdi-dss', tenant, user, getWorkspaceAppScope()],
    queryFn: () => api.get<{ assessment: HpdiDssShare | null }>(HPDI_DSS_PATH),
    retry: false,
  });
  const share = query.data?.assessment;
  if (query.isError) return <p className="text-sm text-dx-muted" role="alert">HPDI · {formatApiError(query.error)}</p>;
  if (!share) return null;
  return <Card className="p-4">
    <div className="grid items-center gap-3 sm:grid-cols-[1fr_230px]">
      <div>
        <h2 className="font-semibold">Radar HPDI</h2>
        <p className="mt-1 text-sm text-dx-muted">{share.scope} · Kỳ {share.period} · {
          share.methodVersion === HPDI_OPERATIONAL_VERSION ? 'Dữ liệu vận hành' : 'Điểm DTI và thực chứng'
        }</p>
        <dl className="mt-3 flex flex-wrap gap-3 text-sm">{['H', 'P', 'D', 'I'].map((axis, index) =>
          <div key={axis} className="rounded-lg bg-dx-subtle px-3 py-2"><dt>{axis}</dt><dd className="font-semibold">{percent(share.scores[index])}</dd></div>)}</dl>
        <p className="mt-3 text-xs text-dx-muted">Quản trị viên chia sẻ ngày {new Date(share.sharedAt).toLocaleDateString('vi-VN')}.</p>
      </div>
      <Radar scores={share.scores} />
    </div>
  </Card>;
}
