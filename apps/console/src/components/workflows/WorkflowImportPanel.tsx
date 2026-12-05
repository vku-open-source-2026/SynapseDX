// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Import a portable workflow bundle or snapshot an existing workflow. */
import { useRef, useState } from 'react';
import { FileJson, Upload } from 'lucide-react';
import { formatApiError } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { Button, Field, inputClassName } from '../ui';

export function WorkflowImportPanel({
  busy,
  onImportBundle,
  onImportWorkflow,
}: {
  busy: boolean;
  onImportBundle: (text: string) => Promise<void>;
  onImportWorkflow: (workflowId: string, name: string) => Promise<void>;
}) {
  const t = useAdminT();
  const [bundleText, setBundleText] = useState('');
  const [workflowId, setWorkflowId] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const importBundle = async () => {
    setError(null);
    if (!bundleText.trim()) {
      setError(t('Hãy chọn tệp hoặc dán JSON quy trình trước.', 'Choose a bundle file or paste the exported JSON first.'));
      return;
    }
    try {
      await onImportBundle(bundleText);
      setBundleText('');
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể nhập gói quy trình.', 'The workflow bundle could not be imported.')));
    }
  };

  const importWorkflow = async () => {
    setError(null);
    if (!workflowId.trim()) {
      setError(t('Mã quy trình là bắt buộc.', 'A workflow ID is required.'));
      return;
    }
    try {
      await onImportWorkflow(workflowId.trim(), name.trim());
      setWorkflowId('');
      setName('');
    } catch (failure) {
      setError(formatApiError(failure, t('Không thể chụp bản sao quy trình.', 'The workflow could not be snapshotted.')));
    }
  };

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setBundleText(await file.text());
    } catch {
      setError(t('Không đọc được tệp đã chọn.', 'The selected file could not be read.'));
    }
  };

  return (
    <div className="grid gap-4 border-t border-dx-line px-5 py-4 lg:grid-cols-2">
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
          <FileJson size={16} aria-hidden="true" />
          {t('Nhập gói quy trình JSON', 'Import exported bundle')}
        </div>
        <p className="text-xs leading-5 text-dx-muted">
          {t(
            'Hỗ trợ JSON chuẩn synapsedx-workflow-artifact v1. Thông tin bí mật được lọc ở máy chủ.',
            'Accepts synapsedx-workflow-artifact v1 JSON. Credentials are scrubbed server-side.',
          )}
        </p>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void pickFile(file);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload size={14} aria-hidden="true" /> {t('Chọn tệp JSON', 'Choose file')}
          </Button>
          <Button type="button" variant="primary" onClick={() => void importBundle()} disabled={busy || !bundleText.trim()}>
            {t('Nhập gói JSON', 'Import bundle')}
          </Button>
        </div>
        <Field label={t('Nội dung gói quy trình (JSON)', 'Workflow bundle JSON')}>
          <textarea
            value={bundleText}
            onChange={(event) => setBundleText(event.target.value)}
            className={`${inputClassName} min-h-[92px] font-mono text-xs`}
            placeholder='{"format":"synapsedx-workflow-artifact","formatVersion":1,"workflow":{...}}'
            spellCheck={false}
          />
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
          <Upload size={16} aria-hidden="true" />
          {t('Chụp bản sao từ quy trình có sẵn', 'Snapshot existing workflow')}
        </div>
        <p className="text-xs leading-5 text-dx-muted">
          {t(
            'Đọc đồ thị hiện tại và nhân bản thành quy trình riêng thuộc phạm vi tổ chức. Quy trình gốc không bị thay đổi.',
            'Reads the current graph and clones it into a protected organization-owned workflow without modifying the original.',
          )}
        </p>
        <Field label={t('Mã quy trình gốc', 'Source workflow ID')} required>
          <input
            value={workflowId}
            onChange={(event) => setWorkflowId(event.target.value)}
            className={inputClassName}
            placeholder="wf_123456"
            spellCheck={false}
          />
        </Field>
        <Field label={t('Tên quy trình mới (tùy chọn)', 'Artifact name (optional)')}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputClassName}
            placeholder={t('Ví dụ: Luồng xử lý sự cố', 'e.g. Incident triage flow')}
          />
        </Field>
        <Button type="button" onClick={() => void importWorkflow()} disabled={busy || !workflowId.trim()}>
          {t('Chụp bản sao quy trình', 'Snapshot workflow')}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="lg:col-span-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
