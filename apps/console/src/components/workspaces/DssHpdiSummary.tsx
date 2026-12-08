// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useQuery } from '@tanstack/react-query';
import { HPDI_DSS_PATH, HPDI_OPERATIONAL_VERSION } from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiDssShare } from '../../../../capabilities-service/src/hpdi-method';
import { api } from '../../lib/api';
import { formatApiError, getWorkspaceAppScope } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import { Card } from '../ui';
import { Radar, percent } from './HpdiRadar';

export function DssHpdiSummary() {
  const uiCopy = useWorkspaceText();
  const tenant = useAuthStore(state => state.context?.tenant);
  const user = useAuthStore(state => state.context?.user?.id);
  const query = useQuery({
    queryKey: ['hpdi-dss', tenant, user, getWorkspaceAppScope()],
    queryFn: () => api.get<{ assessment: HpdiDssShare | null }>(HPDI_DSS_PATH),
    retry: false,
  });
  const share = query.data?.assessment;
  if (query.isError) return <p className="text-sm text-dx-muted" role="alert">{uiCopy("HPDI ·")}{" "} {formatApiError(query.error)}</p>;
  if (!share) return null;
  return <Card className="p-4">
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]">
      <div className="min-w-0">
        <h2 className="font-semibold">{uiCopy("Radar HPDI")}</h2>
        <p className="mt-1 text-sm text-dx-muted [overflow-wrap:anywhere]">{share.scope} {" "}{uiCopy("· Kỳ")}{" "} {share.period} · {
          share.methodVersion === HPDI_OPERATIONAL_VERSION ? 'Dữ liệu vận hành' : 'Điểm DTI và thực chứng'
        }</p>
        <dl className="mt-3 grid max-w-lg grid-cols-2 gap-2 text-sm min-[26rem]:grid-cols-4">{['H', 'P', 'D', 'I'].map((axis, index) =>
          <div key={axis} className="rounded-lg bg-dx-subtle px-2.5 py-2">
            <dt className="font-medium text-dx-muted">{axis}</dt><dd className="font-semibold tabular-nums">{percent(share.scores[index])}</dd>
          </div>)}</dl>
        <p className="mt-3 text-xs text-dx-muted">{uiCopy("Quản trị viên chia sẻ ngày")}{" "} {new Date(share.sharedAt).toLocaleDateString('vi-VN')}.</p>
      </div>
      <div className="mx-auto w-full max-w-64"><Radar scores={share.scores} /></div>
    </div>
  </Card>;
}
