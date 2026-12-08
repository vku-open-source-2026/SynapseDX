// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PenLine, ShieldCheck, ShieldOff, ShieldX } from 'lucide-react';
import { Button, Skeleton } from '../ui';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { useToastStore } from '../../stores/toastStore';

interface SignatureSummary {
  id: string;
  kind: string;
  resourceId?: string;
  status: 'active' | 'revoked' | 'superseded';
  payloadHash: string;
  purpose?: string;
  signedAt: string;
  signedBy: string;
  signerKind: 'user' | 'service';
  timestampStatus?: 'none' | 'valid' | 'invalid' | 'failed';
  timestampGenTime?: string;
  timestampTsa?: string;
  revokedAt?: string;
  revokedBy?: string;
  revokeReason?: string;
  envelope?: { keyId?: string; keyName?: string; algorithm?: string };
}

interface Verification {
  valid: boolean;
  trusted: boolean;
  reason?: string;
  resourceMatch?: boolean | null;
  keyStatus?: string;
  timestampStatus?: 'none' | 'valid' | 'invalid' | 'failed';
  timestampGenTime?: string;
}

const REASON_LABELS: Record<string, string> = {
  signature_revoked: 'Chữ ký đã bị thu hồi',
  resource_changed: 'Tệp đã thay đổi sau khi ký',
  resource_unavailable: 'Không tìm thấy tệp hiện tại để đối chiếu với bản đã ký',
  payload_mismatch: 'Nội dung không khớp với chữ ký',
  key_revoked: 'Khóa ký đã bị thu hồi',
  key_revoked_without_valid_timestamp: 'Khóa ký đã bị thu hồi và chữ ký thiếu dấu thời gian hợp lệ',
  timestamp_after_revocation: 'Dấu thời gian được cấp sau khi khóa ký bị thu hồi',
  timestamp_invalid: 'Dấu thời gian không hợp lệ',
  timestamp_required: 'Chữ ký cần dấu thời gian hợp lệ',
  signature_invalid: 'Chữ ký không hợp lệ',
};

function timeLabel(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString('vi-VN') : value;
}

export function FileSignaturePanel({ fileId }: { fileId: string }) {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const notify = useToastStore(state => state.push);
  const signatures = useQuery({
    queryKey: ['file-signatures', fileId],
    queryFn: () => api.get<{ items: SignatureSummary[]; total: number }>(
      '/v1/capabilities/signatures?kind=file&limit=10&resourceId=' + encodeURIComponent(fileId),
    ),
    retry: false,
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['file-signatures', fileId] });

  const sign = useMutation({
    mutationFn: () => api.post<SignatureSummary>('/v1/capabilities/signatures', {
      kind: 'file', resourceId: fileId, purpose: 'file-seal',
    }),
    onSuccess: async () => {
      await invalidate();
      notify('Đã ký số tệp bằng khóa của tổ chức', 'ok');
    },
    onError: error => notify(formatApiError(error, 'Không thể ký số tệp.'), 'bad'),
  });

  const verify = useMutation({
    mutationFn: (id: string) => api.post<Verification>(
      `/v1/capabilities/signatures/${encodeURIComponent(id)}/verify`, {},
    ),
    onSuccess: result => {
      if (result.valid && result.trusted && result.resourceMatch === true) notify(
        result.timestampStatus === 'valid'
          ? `Chữ ký hợp lệ, tệp khớp bản đã ký và có timestamp TSA ${result.timestampGenTime ? timeLabel(result.timestampGenTime) : ''}`
          : 'Chữ ký hợp lệ và tệp hiện tại khớp với bản đã ký (chưa có timestamp tin cậy)',
        'ok',
      );
      else notify(REASON_LABELS[result.reason || ''] || 'Chữ ký không còn được tin cậy', 'bad');
    },
    onError: error => notify(formatApiError(error, 'Không thể xác minh chữ ký.'), 'bad'),
  });

  const revoke = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post<SignatureSummary>(
      `/v1/capabilities/signatures/${encodeURIComponent(id)}/revoke`, { reason },
    ),
    onSuccess: async () => {
      await invalidate();
      notify('Đã thu hồi chữ ký và ghi lý do vào nhật ký', 'ok');
    },
    onError: error => notify(formatApiError(error, 'Không thể thu hồi chữ ký.'), 'bad'),
  });

  if (signatures.isPending) return <div className="mt-3"><Skeleton /></div>;
  if (signatures.isError) {
    return <p className="mt-3 rounded-lg border border-dx-line bg-dx-surface p-3 text-sm text-dx-muted">
      {uiCopy("Không đọc được trạng thái chữ ký. Dịch vụ ký có thể chưa được bật trên môi trường này.")}
    </p>;
  }

  const items = signatures.data?.items ?? [];
  const latest = items[0];
  const active = latest?.status === 'active';
  const busy = sign.isPending || verify.isPending || revoke.isPending;

  return <section aria-label={uiCopy("Chữ ký số của tệp")} className="mt-3 rounded-lg border border-dx-line bg-dx-surface p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-dx-fg">
          {latest ? (active ? <ShieldCheck size={15} className="text-emerald-600" /> : <ShieldX size={15} className="text-rose-600" />) : <ShieldOff size={15} className="text-dx-muted" />}
          {latest ? (active ? 'Tệp đã được ký số' : 'Chữ ký đã bị thu hồi') : 'Tệp chưa có chữ ký số'}
        </p>
        {latest ? <p className="mt-1 break-words text-xs text-dx-muted">
          {uiCopy("Ký bởi")}{" "} {latest.signedBy} · {timeLabel(latest.signedAt)} {" "}{uiCopy("· khóa")}{" "} {latest.envelope?.keyName || latest.envelope?.keyId || '—'}
          {latest.revokedAt ? ` · thu hồi ${timeLabel(latest.revokedAt)}` : ''}
          {latest.timestampStatus === 'valid' && latest.timestampGenTime ? ` · TSA ${timeLabel(latest.timestampGenTime)}` : ''}
        </p> : <p className="mt-1 text-xs text-dx-muted">
          {uiCopy("Ký sau khi tệp đã được tải lên và đối chiếu SHA-256. Chữ ký không thay đổi tệp gốc.")}
        </p>}
        {latest?.revokeReason && <p className="mt-1 text-xs text-dx-muted">{uiCopy("Lý do thu hồi:")}{" "} {latest.revokeReason}</p>}
      </div>
      <div className="flex flex-wrap gap-1">
        <Button type="button" variant={latest ? 'ghost' : 'primary'} disabled={busy || active}
          onClick={() => sign.mutate()}>
          <PenLine size={14} /> {active ? 'Đã ký' : 'Ký số tệp'}
        </Button>
        {latest && <Button type="button" variant="ghost" disabled={busy} onClick={() => verify.mutate(latest.id)}>
          <ShieldCheck size={14} /> {" "}{uiCopy("Xác minh")}
        </Button>}
        {active && <Button type="button" variant="ghost" disabled={busy} onClick={() => {
          const reason = window.prompt('Lý do thu hồi chữ ký (bắt buộc):');
          if (reason?.trim()) revoke.mutate({ id: latest.id, reason: reason.trim() });
        }}><ShieldX size={14} /> {" "}{uiCopy("Thu hồi")}</Button>}
      </div>
    </div>
    {items.length > 1 && <ul className="mt-2 space-y-1 border-t border-dx-line pt-2 text-xs text-dx-muted">
      {items.slice(1).map(item => <li key={item.id} className="break-words">
        {timeLabel(item.signedAt)} · {item.signedBy} · {item.status === 'active' ? 'còn hiệu lực' : item.status === 'revoked' ? 'đã thu hồi' : 'đã thay thế'}
      </li>)}
    </ul>}
  </section>;
}
