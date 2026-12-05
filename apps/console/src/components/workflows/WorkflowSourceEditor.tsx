// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * JSON source editor for a saved workflow artifact. It edits data only; the
 * page forwards the JSON to DX, which validates it and delegates execution.
 */
import { lazy, Suspense, useId, useState } from "react";
const CodeEditor = lazy(() =>
  import("../workspaces/CodeEditor").then((module) => ({
    default: module.CodeEditor,
  })),
);
import {
  Code2,
  Download,
  GitBranch,
  Play,
  Power,
  RefreshCw,
  Save,
  ShieldAlert,
} from "lucide-react";
import { relativeTime } from "../../lib/format";
import { useAdminT } from "../../lib/i18n-context";
import { Button, Field, Pill, inputClassName } from "../ui";
import { StructuredRecordView } from "../workspaces/StructuredFieldView";
import { WorkflowGraphVisualizer } from "./WorkflowGraphVisualizer";
import { workflowStateLabel, workflowStateTone } from "./WorkflowArtifactList";
import {
  shortChecksum,
  type WorkflowArtifact,
} from "./workflow-artifact-model";

const MODES = ["visual", "graph", "code"] as const;
type EditorMode = (typeof MODES)[number];

export function WorkflowSourceEditor({
  artifact,
  source,
  dirty,
  onSourceChange,
  executePayload,
  onExecutePayloadChange,
  runResult,
  busy,
  error,
  executionReady,
  onSave,
  onDownload,
  onExecute,
  onReconcile,
  onToggleActive,
}: {
  artifact: WorkflowArtifact;
  source: string;
  dirty?: boolean;
  onSourceChange: (value: string) => void;
  executePayload: string;
  onExecutePayloadChange: (value: string) => void;
  runResult: unknown;
  busy: boolean;
  error?: string | null;
  executionReady?: boolean;
  onSave: () => void;
  onDownload: () => void;
  onExecute: () => void;
  onReconcile: () => void;
  onToggleActive: () => void;
}) {
  const t = useAdminT();
  const [mode, setMode] = useState<EditorMode>("visual");
  const [nodeName, setNodeName] = useState("");
  const baseId = useId();
  let graph: {
    nodes: Array<{
      name: string;
      type: string;
      parameters?: Record<string, unknown>;
    }>;
    connections: unknown;
    settings?: unknown;
  } | null = null;
  try {
    const parsed = JSON.parse(source);
    if (parsed && Array.isArray(parsed.nodes)) graph = parsed;
  } catch {
    /* Keep invalid JSON editable in graph mode. */
  }
  const codeNodes =
    graph?.nodes.filter((node) =>
      ["code", "synapseone.code", "n8n-nodes-base.code"].includes(node.type),
    ) || [];
  const selectedNode =
    codeNodes.find((node) => node.name === nodeName) || codeNodes[0];
  const codeKey =
    selectedNode?.parameters?.code !== undefined
      ? "code"
      : selectedNode?.parameters?.jsCode !== undefined
        ? "jsCode"
        : "code";
  const updateCode = (value: string) => {
    if (!graph || !selectedNode) return;
    onSourceChange(
      JSON.stringify(
        {
          ...graph,
          nodes: graph.nodes.map((node) =>
            node.name === selectedNode.name
              ? {
                  ...node,
                  parameters: { ...node.parameters, [codeKey]: value },
                }
              : node,
          ),
        },
        null,
        2,
      ),
    );
  };
  const addCodeNode = () => {
    if (!graph) return;
    let name = "CustomLogic",
      i = 1;
    while (graph.nodes.some((node) => node.name === name))
      name = `CustomLogic${i++}`;
    onSourceChange(
      JSON.stringify(
        {
          ...graph,
          nodes: [
            ...graph.nodes,
            {
              name,
              type: "n8n-nodes-base.code",
              typeVersion: 2,
              position: [400, 400],
              parameters: {
                code: "// Runs in the workflow sandbox.\nreturn { ...$input, processed: true };",
              },
            },
          ],
        },
        null,
        2,
      ),
    );
    setNodeName(name);
    setMode("code");
  };
  const needsReconcile =
    artifact.syncState === "pending" || artifact.syncState === "failed";

  const onTabKeyDown = (event: React.KeyboardEvent, idx: number) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const nextIdx =
      event.key === "ArrowRight"
        ? (idx + 1) % MODES.length
        : (idx - 1 + MODES.length) % MODES.length;
    setMode(MODES[nextIdx]);
    document.getElementById(`${baseId}-tab-${MODES[nextIdx]}`)?.focus();
  };

  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-lg font-semibold tracking-tight text-dx-fg">
              {artifact.name}
            </h2>
            <Pill tone={workflowStateTone(artifact.syncState, artifact.active)}>
              {workflowStateLabel(artifact.syncState, artifact.active, t)}
            </Pill>
            <Pill tone={artifact.protected ? "ok" : "warn"}>
              {artifact.protected ? t("đã bảo vệ", "owner-only") : t("chưa bảo vệ", "legacy unprotected")}
            </Pill>
            <Pill tone="neutral">rev {artifact.revision}</Pill>
            {dirty ? <Pill tone="warn">{t("chưa lưu", "unsaved edits")}</Pill> : null}
          </div>
          <p className="mt-1 font-mono text-[11px] text-dx-muted">
            {artifact.workflowId} · checksum {shortChecksum(artifact.checksum)} · {t("cập nhật", "updated")}{" "}
            {relativeTime(artifact.updatedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onDownload} disabled={busy}>
            <Download size={14} aria-hidden="true" /> {t("Tải xuống", "Download export")}
          </Button>
          <Button
            type="button"
            onClick={onToggleActive}
            disabled={busy || needsReconcile}
          >
            <Power size={14} aria-hidden="true" /> {artifact.active ? t("Tắt", "Deactivate") : t("Kích hoạt", "Activate")}
          </Button>
          <Button
            type="button"
            variant="ok"
            onClick={onSave}
            disabled={busy || needsReconcile}
          >
            <Save size={14} aria-hidden="true" /> {t("Lưu phiên bản", "Save revision")}
          </Button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </p>
      ) : null}

      {artifact.syncError ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
        >
          {artifact.syncError}
        </p>
      ) : null}

      {!artifact.protected ? (
        <p
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
        >
          {t(
            "Quy trình này vẫn gắn với bản cũ thuộc người dùng. Hãy chụp bản sao mới để gắn vào các trang workspace.",
            "This artifact still points at a legacy user-owned workflow. Re-import it as a protected clone before binding to workspace pages.",
          )}
        </p>
      ) : null}

      {artifact.credentialRedactions.length ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          <ShieldAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {t(
              `${artifact.credentialRedactions.length} thông tin nhạy cảm đã được ẩn khi lưu/xuất. Hãy nhập lại dưới dạng tham chiếu credential.`,
              `${artifact.credentialRedactions.length} credential value(s) were redacted before saving/export. Re-enter credentials as credential references; plaintext values are never stored here.`,
            )}
          </span>
        </div>
      ) : null}

      {needsReconcile ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <span>
            {t(
              `Quy trình đang ở trạng thái "${workflowStateLabel(artifact.syncState, artifact.active, t)}". Chỉnh sửa và chạy thử bị khóa tới khi đồng bộ lại.`,
              `This artifact is ${artifact.syncState}. Editing and execution are blocked until reconciled.`,
            )}
          </span>
          <Button
            type="button"
            variant="danger"
            onClick={onReconcile}
            disabled={busy}
          >
            <RefreshCw size={14} aria-hidden="true" /> {t("Đồng bộ lại", "Reconcile workflow")}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label={t("Chế độ trình sửa quy trình", "Workflow source mode")}
        >
          <Button
            id={`${baseId}-tab-visual`}
            type="button"
            role="tab"
            variant={mode === "visual" ? "primary" : "ghost"}
            aria-selected={mode === "visual"}
            aria-controls={`${baseId}-panel`}
            tabIndex={mode === "visual" ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 0)}
            onClick={() => setMode("visual")}
          >
            <GitBranch size={14} aria-hidden="true" /> {t("Sơ đồ quy trình", "Flow diagram")}
          </Button>
          <Button
            id={`${baseId}-tab-graph`}
            type="button"
            role="tab"
            variant={mode === "graph" ? "primary" : "ghost"}
            aria-selected={mode === "graph"}
            aria-controls={`${baseId}-panel`}
            tabIndex={mode === "graph" ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 1)}
            onClick={() => setMode("graph")}
          >
            <Code2 size={14} aria-hidden="true" /> Workflow JSON
          </Button>
          <Button
            id={`${baseId}-tab-code`}
            type="button"
            role="tab"
            variant={mode === "code" ? "primary" : "ghost"}
            aria-selected={mode === "code"}
            aria-controls={`${baseId}-panel`}
            tabIndex={mode === "code" ? 0 : -1}
            onKeyDown={(e) => onTabKeyDown(e, 2)}
            onClick={() => setMode("code")}
          >
            {t("Node JavaScript", "JavaScript nodes")}
          </Button>
        </div>
        <Button
          type="button"
          onClick={addCodeNode}
          disabled={!graph || needsReconcile || busy}
        >
          {t("Thêm node JS", "Add code node")}
        </Button>
      </div>

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${mode}`}
      >
        {mode === "visual" ? (
          graph ? (
            <WorkflowGraphVisualizer
              nodes={graph.nodes}
              connections={
                graph.connections && typeof graph.connections === "object"
                  ? (graph.connections as Record<string, unknown>)
                  : undefined
              }
            />
          ) : (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {t(
                "JSON hiện tại chưa hợp lệ nên chưa vẽ được sơ đồ. Chuyển sang tab Workflow JSON để sửa.",
                "Current JSON is invalid so the diagram cannot render. Switch to Workflow JSON to fix it.",
              )}
            </p>
          )
        ) : mode === "graph" ? (
          <Suspense fallback={<p className="text-sm text-dx-muted">{t("Đang tải trình soạn thảo…", "Loading editor…")}</p>}>
            <CodeEditor
              label="Workflow graph JSON"
              value={source}
              language="json"
              onChange={onSourceChange}
              readOnly={needsReconcile || busy}
            />
          </Suspense>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-dx-muted">
              {t(
                "Viết mã xử lý tại đây, lưu phiên bản rồi nối node mới vào đồ thị trong Workflow JSON trước khi chạy.",
                "Write server logic here, save a revision, and connect newly added nodes inside Workflow JSON before running.",
              )}
            </p>
            {selectedNode ? (
              <>
                <select
                  aria-label="JavaScript workflow node"
                  className={inputClassName}
                  value={selectedNode.name}
                  onChange={(event) => setNodeName(event.target.value)}
                >
                  {codeNodes.map((node) => (
                    <option key={node.name} value={node.name}>
                      {node.name}
                    </option>
                  ))}
                </select>
                <Suspense fallback={<p className="text-sm text-dx-muted">{t("Đang tải trình soạn thảo…", "Loading editor…")}</p>}>
                  <CodeEditor
                    label="Workflow JavaScript source"
                    language="javascript"
                    value={String(selectedNode.parameters?.[codeKey] || "")}
                    onChange={updateCode}
                    readOnly={needsReconcile || busy}
                  />
                </Suspense>
              </>
            ) : (
              <p className="text-sm text-dx-muted">
                {t(
                  "Quy trình này chưa có node JavaScript nào. Hãy thêm node hoặc sửa đồ thị.",
                  "No JavaScript nodes in this graph. Add a code node or edit the graph.",
                )}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
        <Field label={t("Dữ liệu đầu vào chạy thử (JSON)", "Execution payload (JSON object)")}>
          <textarea
            value={executePayload}
            onChange={(event) => onExecutePayloadChange(event.target.value)}
            className={`${inputClassName} min-h-[92px] font-mono text-xs`}
            placeholder='{"incidentId":"INC-42"}'
            spellCheck={false}
            disabled={needsReconcile}
          />
        </Field>
        <Button
          type="button"
          variant="primary"
          onClick={onExecute}
          disabled={busy || needsReconcile || executionReady === false}
          title={executionReady === false ? t("Môi trường thực thi quy trình chưa sẵn sàng", "Workflow execution runtime is not ready") : undefined}
        >
          <Play size={14} aria-hidden="true" /> {t("Chạy quy trình", "Run workflow")}
        </Button>
      </div>

      {runResult !== null && runResult !== undefined ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            {t("Kết quả thực thi quy trình", "Workflow execution result")}
          </p>
          {typeof runResult === "object" && !Array.isArray(runResult) ? (
            <StructuredRecordView
              record={runResult as Record<string, unknown>}
            />
          ) : (
            <p className="rounded-xl border border-dx-line bg-dx-surface p-3 text-sm text-dx-fg">
              {String(runResult)}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
