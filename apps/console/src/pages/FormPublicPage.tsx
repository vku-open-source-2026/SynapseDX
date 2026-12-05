// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Pillar 3 ([P] Public Intake Form Runner): customer/end-user Poka-Yoke form
 * entrypoint replacing external Google Forms with schema & format barriers.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatApiError } from '../lib/httpClient';
import { Button, Card, EmptyState, Skeleton, inputClassName, selectClassName } from '../components/ui';

interface PublicFormDto {
  id: string;
  name: string;
  description?: string;
  version: number;
  schema: {
    properties?: Record<string, { type?: string; title?: string; description?: string; enum?: string[]; format?: string }>;
    required?: string[];
  };
  pokaYoke?: Record<string, string>;
}

export function FormPublicPage() {
  const { formId } = useParams({ from: '/forms/$formId' });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ submissionId: string; approvalId?: string } | null>(null);

  const formQuery = useQuery({
    queryKey: ['public-form', formId],
    queryFn: () => api.get<{ form: PublicFormDto }>(`/v1/capabilities/forms/${encodeURIComponent(formId)}/public`),
    retry: false,
  });

  const form = formQuery.data?.form;
  const props = form?.schema?.properties || {};
  const required = new Set(form?.schema?.required || []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const res = await api.post<{ ok: boolean; submissionId: string; approvalId?: string }>(
        `/v1/capabilities/forms/${encodeURIComponent(formId)}/public-submit`,
        { values },
      );
      setReceipt({ submissionId: res.submissionId, approvalId: res.approvalId });
    } catch (err) {
      const details = (err as any)?.details?.errors;
      setErrors(Array.isArray(details) ? details.map(String) : [formatApiError(err, 'Dữ liệu chưa hợp lệ.')]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f7f9] px-4 py-10 dark:bg-dx-bg">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600">
            <ShieldCheck size={16} /> DX-OS · Biểu mẫu thu thập Poka-Yoke
          </div>
          <a href="/" className="text-xs font-medium text-dx-muted hover:underline">
            SynapseDX
          </a>
        </div>

        {formQuery.isLoading ? (
          <Card className="space-y-4 p-6">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-32 w-full" />
          </Card>
        ) : formQuery.isError || !form ? (
          <Card className="p-6">
            <EmptyState
              title="Không tìm thấy biểu mẫu công khai"
              message="Biểu mẫu này chưa được xuất bản công khai hoặc đã thu hồi."
            />
          </Card>
        ) : receipt ? (
          <Card className="space-y-4 p-8 text-center">
            <CheckCircle2 size={44} className="mx-auto text-emerald-600" />
            <h1 className="text-2xl font-bold text-dx-fg">Gửi yêu cầu thành công</h1>
            <p className="text-sm text-dx-muted">
              Dữ liệu của bạn đã vượt qua rào chắn xác thực Poka-Yoke và được ghi nhận vào hệ thống trung tâm.
            </p>
            <div className="rounded-xl border border-dx-line bg-dx-subtle/60 p-3 font-mono text-xs text-dx-fg">
              Mã tiếp nhận: {receipt.submissionId}
              {receipt.approvalId ? ` · HITL Gate: ${receipt.approvalId}` : ''}
            </div>
            <div>
              <Button
                variant="primary"
                onClick={() => {
                  setReceipt(null);
                  setValues({});
                }}
              >
                Gửi phiếu mới
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-6 sm:p-8">
            <p className="font-mono text-[11px] text-dx-muted">Phiên bản v{form.version}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-dx-fg">{form.name}</h1>
            {form.description ? <p className="mt-2 text-sm text-dx-muted">{form.description}</p> : null}

            <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4">
              {Object.entries(props).map(([key, def]) => {
                const poka = form.pokaYoke?.[key];
                const isReq = required.has(key);
                const val = String(values[key] ?? '');
                return (
                  <label key={key} className="block space-y-1">
                    <span className="flex items-center gap-2 text-xs font-semibold text-dx-fg">
                      <span>
                        {def.title || key} {isReq ? <span className="text-rose-600">*</span> : null}
                      </span>
                      {poka ? (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          Poka-Yoke: {poka}
                        </span>
                      ) : null}
                    </span>
                    {def.enum?.length ? (
                      <select
                        required={isReq}
                        value={val}
                        onChange={(e) => setValues((prev) => ({ ...prev, [key]: e.target.value }))}
                        className={`${selectClassName} w-full`}
                      >
                        <option value="">-- Chọn giá trị --</option>
                        {def.enum.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required={isReq}
                        type={def.type === 'number' || def.type === 'integer' ? 'number' : def.format === 'date' ? 'date' : def.format === 'email' || poka === 'email' ? 'email' : 'text'}
                        placeholder={poka === 'vn_phone' ? '0912345678' : def.description || ''}
                        value={val}
                        onChange={(e) =>
                          setValues((prev) => ({
                            ...prev,
                            [key]:
                              def.type === 'number' || def.type === 'integer'
                                ? e.target.value === ''
                                  ? ''
                                  : Number(e.target.value)
                                : e.target.value,
                          }))
                        }
                        className={`${inputClassName} w-full`}
                      />
                    )}
                  </label>
                );
              })}

              {errors.length ? (
                <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800">
                  <p className="font-semibold">Rào chắn Poka-Yoke phát hiện lỗi nhập liệu:</p>
                  <ul className="mt-1 list-disc pl-4">
                    {errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="pt-2">
                <Button type="submit" variant="primary" disabled={busy}>
                  {busy ? 'Đang kiểm tra & gửi…' : 'Gửi biểu mẫu vào Trung tâm'}
                </Button>
              </div>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
