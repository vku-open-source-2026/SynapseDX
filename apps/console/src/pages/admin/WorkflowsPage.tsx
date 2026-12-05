// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * DX admin workflow artifact studio: import/export workflow code,
 * edit the JSON graph, keep revisions and execute. Credentials
 * are scrubbed server-side; the browser never evaluates imported code.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useSearch } from '@tanstack/react-router';
import { Workflow } from 'lucide-react';
import { formatApiError, httpClient } from '../../lib/httpClient';
import { useAdminT } from '../../lib/i18n-context';
import { canOpenView } from '../../lib/rbac';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { Button, Card, CardHeader, ConfirmDialog, EmptyState } from '../../components/ui';
import { WorkflowImportPanel } from '../../components/workflows/WorkflowImportPanel';
import { WorkflowArtifactList } from '../../components/workflows/WorkflowArtifactList';
import { WorkflowSourceEditor } from '../../components/workflows/WorkflowSourceEditor';
import {
  downloadFileName,
  formatWorkflowSource,
  parseExecutePayload,
  parseWorkflowSource,
  type WorkflowArtifact,
  type WorkflowArtifactExport,
  type WorkflowArtifactPage,
  type WorkflowArtifactSummary,
} from '../../components/workflows/workflow-artifact-model';

const BASE = '/v1/capabilities/workflow-artifacts';

interface WorkflowReadiness {
  pluginFormsCanSubmit: boolean;
  workflowExecution: {
    ready: boolean;
    installedVersion: string | null;
    minimumVersion: string;
    requirement: string;
  };
  workflowTechnicalIdentity?: {
    ready: boolean;
    org: string;
    configured: boolean;
    verified: boolean;
    accountId?: string;
    reason?: string;
    requirement: string;
  };
  workflowCredentialDestinationProtection?: {
    ready: boolean;
    admittedByEngine: boolean;
    engineMarker: number | null;
    reason?: string;
    requirement: string;
  };
}

export function WorkflowsPage() {
  const context = useAuthStore((state) => state.context);
  const push = useToastStore((state) => state.push);
  const t = useAdminT();
  const navigate = useNavigate();
  const search = useSearch({ from: '/admin/workflows' });
  const initialArtifactRef = useRef(search.artifact);

  const canManage = canOpenView(context, 'workflows');

  const [items, setItems] = useState<WorkflowArtifactSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [artifact, setArtifact] = useState<WorkflowArtifact | null>(null);
  const [source, setSource] = useState('');
  const [executePayload, setExecutePayload] = useState('{}');
  const [runResult, setRunResult] = useState<unknown>(null);
  const [listBusy, setListBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<WorkflowReadiness | null>(null);
  const [readinessWarning, setReadinessWarning] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    label: string;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);

  const isSourceDirty = Boolean(artifact && source !== formatWorkflowSource(artifact));

  const loadList = useCallback(async () => {
    setListError(null);
    const response = await httpClient.get<WorkflowArtifactPage>(BASE, { params: { limit: 100 } });
    setItems(response.data.items);
    setTotal(response.data.total);
  }, []);

  const fetchInitial = useCallback(async () => {
    if (!canManage) return;
    setLoading(true);
    setListError(null);
    try {
      await loadList();
      const requested = initialArtifactRef.current;
      if (requested && /^[A-Za-z0-9_-]{8,120}$/.test(requested)) {
        const res = await httpClient.get<WorkflowArtifact>(`${BASE}/${encodeURIComponent(requested)}`);
        setSelectedId(requested);
        setArtifact(res.data);
        setSource(formatWorkflowSource(res.data));
      }
      try {
        const ready = await httpClient.get<WorkflowReadiness>(`${BASE}/readiness`);
        setReadiness(ready.data);
        setReadinessWarning(null);
      } catch {
        setReadinessWarning(t('Không kiểm tra được trạng thái sẵn sàng thực thi quy trình.', 'Could not verify workflow execution readiness.'));
      }
    } catch (failure) {
      setListError(formatApiError(failure, t('Không tải được danh sách quy trình.', 'Could not load workflow artifacts.')));
    } finally {
      setLoading(false);
    }
  }, [canManage, loadList, t]);

  useEffect(() => {
    void fetchInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  const loadMore = async () => {
    if (listBusy) return;
    setListBusy(true);
    setListError(null);
    try {
      const response = await httpClient.get<WorkflowArtifactPage>(BASE, { params: { limit: 100, offset: items.length } });
      setItems((current) => [...current, ...response.data.items.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setTotal(response.data.total);
    } catch (failure) {
      setListError(formatApiError(failure, t('Không tải thêm được quy trình.', 'Load more failed.')));
    } finally {
      setListBusy(false);
    }
  };

  const sourceBlocker = useBlocker({
    withResolver: true,
    shouldBlockFn: ({ current, next }) => {
      if (!isSourceDirty) return false;
      return current.pathname !== next.pathname;
    },
  });

  useEffect(() => {
    if (sourceBlocker.status !== 'blocked') return;
    setPendingConfirm({
      title: t('Bỏ thay đổi chưa lưu?', 'Discard unsaved workflow changes?'),
      message: t('Bạn có chỉnh sửa JSON chưa lưu. Rời khỏi trang sẽ làm mất các thay đổi này.', 'You have unsaved workflow JSON edits. Leaving will discard them.'),
      label: t('Bỏ thay đổi', 'Discard changes'),
      onConfirm: () => {
        setPendingConfirm(null);
        sourceBlocker.proceed();
      },
      onCancel: () => {
        setPendingConfirm(null);
        sourceBlocker.reset();
      },
    });
  }, [sourceBlocker, t]);

  useEffect(() => {
    if (!isSourceDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isSourceDirty]);

  const performSelect = useCallback(async (id: string) => {
    setActionBusy(true);
    setEditorError(null);
    try {
      const response = await httpClient.get<WorkflowArtifact>(`${BASE}/${encodeURIComponent(id)}`);
      setSelectedId(id);
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      setRunResult(null);
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không tải được quy trình.', 'Could not load workflow artifact.')));
    } finally {
      setActionBusy(false);
    }
  }, [t]);

  const select = useCallback((id: string) => {
    if (actionBusy || id === selectedId) return;
    if (isSourceDirty) {
      setPendingConfirm({
        title: t('Bỏ thay đổi chưa lưu?', 'Discard unsaved workflow changes?'),
        message: t('Bạn có chỉnh sửa chưa lưu ở quy trình hiện tại. Chuyển quy trình sẽ làm mất chúng.', 'You have unsaved edits in the current workflow. Switching will discard them.'),
        label: t('Bỏ thay đổi và chuyển', 'Discard & switch'),
        onConfirm: () => {
          setPendingConfirm(null);
          void performSelect(id);
        },
        onCancel: () => {
          setPendingConfirm(null);
          if (selectedId && search.artifact !== selectedId) {
            void navigate({ to: '/admin/workflows', search: { artifact: selectedId }, replace: true });
          }
        },
      });
      return;
    }
    void performSelect(id);
  }, [actionBusy, selectedId, isSourceDirty, performSelect, navigate, search.artifact, t]);

  useEffect(() => {
    if (!selectedId || search.artifact === selectedId) return;
    void navigate({
      to: '/admin/workflows',
      search: { artifact: selectedId },
      replace: false,
    });
  }, [navigate, search.artifact, selectedId]);

  useEffect(() => {
    if (!search.artifact || search.artifact === selectedId) return;
    if (!/^[A-Za-z0-9_-]{8,120}$/.test(search.artifact)) return;
    select(search.artifact);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.artifact]);

  if (!canManage) {
    return (
      <Card className="p-6">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">
          {t('Vai trò hiện tại không có quyền quản trị quy trình.', 'Your role cannot manage workflow artifacts.')}
        </p>
      </Card>
    );
  }

  const importBundle = async (text: string) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      let bundle: unknown;
      try {
        bundle = JSON.parse(text);
      } catch {
        throw new Error(t('Gói quy trình phải là JSON hợp lệ.', 'Bundle must be valid JSON.'));
      }
      const response = await httpClient.post<WorkflowArtifact>(`${BASE}/import`, bundle);
      await loadList();
      setSelectedId(response.data.id);
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      setRunResult(null);
      setEditorError(null);
      push(t('Đã nhập gói quy trình.', 'Workflow bundle imported.'));
    } finally {
      setActionBusy(false);
    }
  };

  const importWorkflow = async (workflowId: string, name: string) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const response = await httpClient.post<WorkflowArtifact>(`${BASE}/import`, {
        workflowId,
        clone: true,
        ...(name ? { name } : {}),
      });
      await loadList();
      setSelectedId(response.data.id);
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      setRunResult(null);
      setEditorError(null);
      push(t('Đã chụp bản sao quy trình vào tổ chức.', 'Workflow snapshotted into organization.'));
    } finally {
      setActionBusy(false);
    }
  };

  const save = async (activate?: boolean): Promise<boolean> => {
    if (!artifact || actionBusy) return false;
    setActionBusy(true);
    setEditorError(null);
    try {
      const definition = parseWorkflowSource(source);
      const response = await httpClient.put<WorkflowArtifact>(`${BASE}/${encodeURIComponent(artifact.id)}`, {
        version: artifact.version,
        definition,
        ...(activate === undefined ? {} : { activate }),
      });
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      await loadList();
      push(activate === undefined ? t('Đã lưu phiên bản quy trình.', 'Workflow revision saved.') : activate ? t('Đã kích hoạt quy trình.', 'Workflow activated.') : t('Đã tắt quy trình.', 'Workflow deactivated.'));
      return true;
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không thể lưu quy trình.', 'Save failed.')));
      return false;
    } finally {
      setActionBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!artifact || actionBusy) return;
    if (isSourceDirty) {
      setPendingConfirm({
        title: t('Bỏ thay đổi chưa lưu trước khi bật/tắt?', 'Discard unsaved edits before toggling?'),
        message: t('Bật hoặc tắt trạng thái quy trình sẽ tải lại bản đã lưu gần nhất và bỏ qua chỉnh sửa hiện tại.', 'Toggling active state reloads the latest saved revision and discards unsaved edits.'),
        label: t('Bỏ thay đổi và tiếp tục', 'Discard & continue'),
        onConfirm: () => {
          setPendingConfirm(null);
          void runToggleActive();
        },
      });
      return;
    }
    await runToggleActive();
  };

  const runToggleActive = async () => {
    if (!artifact || actionBusy) return;
    setActionBusy(true);
    setEditorError(null);
    try {
      const response = await httpClient.put<WorkflowArtifact>(`${BASE}/${encodeURIComponent(artifact.id)}`, {
        version: artifact.version,
        activate: !artifact.active,
      });
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      await loadList();
      push(response.data.active ? t('Đã kích hoạt quy trình.', 'Workflow activated.') : t('Đã tắt quy trình.', 'Workflow deactivated.'));
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không đổi được trạng thái quy trình.', 'Toggle failed.')));
    } finally {
      setActionBusy(false);
    }
  };

  const download = async () => {
    if (!artifact || actionBusy) return;
    setActionBusy(true);
    setEditorError(null);
    try {
      const response = await httpClient.get<WorkflowArtifactExport>(
        `${BASE}/${encodeURIComponent(artifact.id)}/export`,
      );
      const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = downloadFileName(response.data.artifact?.name || artifact.name);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      push(
        response.data.redacted
          ? t('Đã xuất quy trình (đã ẩn thông tin nhạy cảm).', 'Exported with redacted credentials.')
          : t('Đã xuất quy trình.', 'Workflow exported.'),
        response.data.redacted ? 'warn' : 'ok',
      );
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không thể tải xuống quy trình.', 'Download failed.')));
    } finally {
      setActionBusy(false);
    }
  };

  const runExecute = async () => {
    if (!artifact || actionBusy) return;
    setActionBusy(true);
    setEditorError(null);
    try {
      const payload = parseExecutePayload(executePayload);
      const response = await httpClient.post<{ execution: unknown }>(`${BASE}/${encodeURIComponent(artifact.id)}/execute`, { payload });
      setRunResult(response.data.execution);
      push(t('Đã gửi yêu cầu chạy quy trình.', 'Workflow execution started.'));
      const refreshed = await httpClient.get<WorkflowArtifact>(`${BASE}/${encodeURIComponent(artifact.id)}`);
      setArtifact(refreshed.data);
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không thể chạy quy trình.', 'Execute failed.')));
    } finally {
      setActionBusy(false);
    }
  };

  const execute = () => {
    if (!artifact || actionBusy) return;
    if (isSourceDirty) {
      setPendingConfirm({
        title: t('Chỉnh sửa chưa được lưu', 'Unsaved workflow edits'),
        message: t(
          'Bạn có thay đổi JSON chưa lưu. Lưu phiên bản mới trước rồi mới chạy để đảm bảo chạy đúng định nghĩa mới nhất?',
          'You have unsaved workflow edits. Save a new revision first so the latest changes run, or cancel to keep editing.',
        ),
        label: t('Lưu & Chạy ngay', 'Save & Execute'),
        onConfirm: () => {
          setPendingConfirm(null);
          void (async () => {
            const ok = await save();
            if (ok) await runExecute();
          })();
        },
      });
      return;
    }
    void runExecute();
  };

  const reconcile = async () => {
    if (!artifact || actionBusy) return;
    setActionBusy(true);
    setEditorError(null);
    try {
      const response = await httpClient.post<WorkflowArtifact>(
        `${BASE}/${encodeURIComponent(artifact.id)}/reconcile`,
        { version: artifact.version },
      );
      setArtifact(response.data);
      setSource(formatWorkflowSource(response.data));
      await loadList();
      push(t('Đã đồng bộ lại quy trình từ máy chủ thực thi.', 'Artifact reconciled.'));
    } catch (failure) {
      setEditorError(formatApiError(failure, t('Không thể đồng bộ lại quy trình.', 'Reconcile failed.')));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          eyebrow={t('NĂNG LỰC QUY TRÌNH', 'WORKFLOW CAPABILITY')}
          title={t('Quy trình tự động hóa', 'Workflow artifacts')}
          description={t(
            'Quản lý đồ thị và mã xử lý quy trình thuộc tổ chức. Mọi thông tin đăng nhập bí mật được lọc ở máy chủ.',
            'Manage exported workflow graphs and code. Execution, queueing and tenant authorization are enforced server-side.',
          )}
        />
        {readinessWarning ? (
          <p role="alert" className="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            {readinessWarning}
          </p>
        ) : null}
        {readiness && !readiness.pluginFormsCanSubmit ? (
          <div className="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
            <span className="font-semibold">{t('Chạy quy trình từ biểu mẫu đang tạm khóa. ', 'Form workflow execution is currently gated. ')}</span>
            {readiness.workflowExecution.requirement}.{' '}
            {readiness.workflowTechnicalIdentity && !readiness.workflowTechnicalIdentity.ready
              ? `${readiness.workflowTechnicalIdentity.requirement}. `
              : ''}
            {readiness.workflowCredentialDestinationProtection && !readiness.workflowCredentialDestinationProtection.ready
              ? `${readiness.workflowCredentialDestinationProtection.requirement}. `
              : ''}
            {t('Việc nhập/xuất và chỉnh sửa cấu hình vẫn hoạt động bình thường.', 'Management import/export and editing stay available.')}
          </div>
        ) : null}
        <WorkflowImportPanel
          busy={actionBusy}
          onImportBundle={importBundle}
          onImportWorkflow={importWorkflow}
        />
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <CardHeader
            eyebrow={t('DANH SÁCH ĐÃ LƯU', 'SAVED ARTIFACTS')}
            title={t('Quy trình của tổ chức', 'Organization workflows')}
            description={t('Phạm vi theo tổ chức; quản trị viên có thể chỉnh sửa và kích hoạt.', 'Tenant-scoped; administrators can edit and activate workflows.')}
          />
          {listError ? (
            <div className="px-5 py-8">
              <EmptyState
                title={t('Không tải được danh sách quy trình', 'Workflows could not be loaded')}
                message={listError}
                action={<Button variant="primary" onClick={() => void fetchInitial()}>{t('Thử lại', 'Retry')}</Button>}
              />
            </div>
          ) : (
            <WorkflowArtifactList
              items={items}
              total={total}
              loading={loading}
              disabled={actionBusy}
              selectedId={selectedId}
              onSelect={select}
            />
          )}
          {items.length < total ? (
            <div className="flex justify-center border-t border-dx-line px-5 py-3">
              <Button variant="ghost" onClick={() => void loadMore()} disabled={listBusy}>
                {listBusy ? t('Đang tải…', 'Loading…') : t(`Tải thêm ${Math.min(100, total - items.length)} / ${total}`, `Load ${Math.min(100, total - items.length)} more of ${total}`)}
              </Button>
            </div>
          ) : null}
        </Card>

        <Card className="overflow-hidden">
          {artifact ? (
            <WorkflowSourceEditor
              artifact={artifact}
              source={source}
              dirty={isSourceDirty}
              onSourceChange={setSource}
              executePayload={executePayload}
              onExecutePayloadChange={setExecutePayload}
              runResult={runResult}
              busy={actionBusy}
              error={editorError}
              executionReady={readiness?.workflowExecution?.ready}
              onSave={() => void save()}
              onDownload={() => void download()}
              onExecute={execute}
              onReconcile={() => void reconcile()}
              onToggleActive={() => void toggleActive()}
            />
          ) : (
            <div className="p-5">
              <EmptyState
                icon={<Workflow size={28} aria-hidden="true" />}
                title={t('Chọn một quy trình', 'Select a workflow artifact')}
                message={t('Chọn một quy trình bên trái để xem sơ đồ, chỉnh sửa, lưu phiên bản hoặc chạy thử.', 'Choose an artifact on the left to view its graph, download it, save a revision or execute it.')}
              />
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message}
        label={pendingConfirm?.label}
        onCancel={() => {
          pendingConfirm?.onCancel?.();
          setPendingConfirm(null);
        }}
        onConfirm={() => pendingConfirm?.onConfirm()}
      />
    </div>
  );
}
