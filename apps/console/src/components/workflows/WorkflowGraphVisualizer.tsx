// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Clock,
  Code2,
  GitBranch,
  Globe,
  Play,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Workflow,
  CheckCircle2,
} from "lucide-react";
import { useAdminT } from "../../lib/i18n-context";
import { cn } from "../../lib/utils";
import { StructuredValue, SemanticBadge } from "../workspaces/StructuredFieldView";

export interface VisualWorkflowNode {
  id?: string;
  name: string;
  type: string;
  parameters?: Record<string, unknown>;
}

interface GraphEdge {
  from: string;
  to: string;
  portIndex: number;
  label?: string;
}

type NodeTheme = {
  key: string;
  categoryLabel: string;
  icon: typeof Workflow;
  headerGrad: string;
  border: string;
  bg: string;
  badge: string;
  edgeColor: string;
};

function classifyNodeTheme(node: VisualWorkflowNode, t: (vi: string, en: string) => string): NodeTheme {
  const typeLower = String(node.type || "").toLowerCase();
  const n = String(node.name || "").toLowerCase();

  if (typeLower.includes("cron") || typeLower.includes("webhook") || typeLower.includes("trigger")) {
    return {
      key: "trigger",
      categoryLabel: typeLower.includes("cron") ? t("Lịch Cron", "Cron Schedule") : t("Kích hoạt", "Trigger"),
      icon: typeLower.includes("cron") ? Clock : Play,
      headerGrad: "from-amber-500 to-orange-500",
      border: "border-amber-300 dark:border-amber-700/80",
      bg: "bg-amber-50/70 dark:bg-amber-950/30",
      badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200",
      edgeColor: "#b45309",
    };
  }
  if (typeLower.includes("decision") || n.includes("decision engine") || n.includes("ai")) {
    return {
      key: "decision",
      categoryLabel: "Decision Engine",
      icon: Sparkles,
      headerGrad: "from-violet-600 via-fuchsia-500 to-pink-500",
      border: "border-violet-300 dark:border-violet-700/80",
      bg: "bg-violet-50/70 dark:bg-violet-950/35",
      badge: "bg-violet-100 text-violet-800 dark:bg-violet-900/70 dark:text-violet-200",
      edgeColor: "#6d28d9",
    };
  }
  if (typeLower === "if" || typeLower.endsWith(".if") || typeLower.includes("switch")) {
    return {
      key: "condition",
      categoryLabel: t("Rẽ nhánh điều kiện", "Condition"),
      icon: GitBranch,
      headerGrad: "from-teal-500 to-cyan-500",
      border: "border-teal-300 dark:border-teal-700/80",
      bg: "bg-teal-50/70 dark:bg-teal-950/30",
      badge: "bg-teal-100 text-teal-800 dark:bg-teal-900/70 dark:text-teal-200",
      edgeColor: "#0f766e",
    };
  }
  if (typeLower.includes("httprequest") || typeLower.includes("http")) {
    return {
      key: "http",
      categoryLabel: "HTTP API",
      icon: Globe,
      headerGrad: "from-sky-500 to-blue-600",
      border: "border-sky-300 dark:border-sky-700/80",
      bg: "bg-sky-50/70 dark:bg-sky-950/30",
      badge: "bg-sky-100 text-sky-800 dark:bg-sky-900/70 dark:text-sky-200",
      edgeColor: "#0369a1",
    };
  }
  if (typeLower.includes("human") || typeLower.includes("wait") || typeLower.includes("approval") || n.includes("hitl")) {
    return {
      key: "hitl",
      categoryLabel: t("Duyệt con người", "Human Approval"),
      icon: UserCheck,
      headerGrad: "from-rose-500 to-pink-500",
      border: "border-rose-300 dark:border-rose-700/80",
      bg: "bg-rose-50/70 dark:bg-rose-950/30",
      badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200",
      edgeColor: "#be123c",
    };
  }
  if (typeLower === "code" || typeLower.endsWith(".code")) {
    if (n.includes("summarize") || n.includes("no pending") || n.includes("output") || n.includes("done")) {
      return {
        key: "output",
        categoryLabel: t("Kết quả / Tóm tắt", "Result / Summary"),
        icon: CheckCircle2,
        headerGrad: "from-emerald-500 to-teal-500",
        border: "border-emerald-300 dark:border-emerald-700/80",
        bg: "bg-emerald-50/70 dark:bg-emerald-950/30",
        badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200",
        edgeColor: "#047857",
      };
    }
    return {
      key: "code",
      categoryLabel: t("Xử lý Logic (JS)", "Script (JS)"),
      icon: Code2,
      headerGrad: "from-blue-500 to-cyan-500",
      border: "border-blue-300 dark:border-blue-700/80",
      bg: "bg-blue-50/70 dark:bg-blue-950/30",
      badge: "bg-blue-100 text-blue-800 dark:bg-blue-900/70 dark:text-blue-200",
      edgeColor: "#1d4ed8",
    };
  }

  return {
    key: "default",
    categoryLabel: node.type || "Node",
    icon: Workflow,
    headerGrad: "from-slate-500 to-slate-600",
    border: "border-dx-line",
    bg: "bg-dx-subtle/70",
    badge: "bg-dx-subtle text-dx-fg",
    edgeColor: "#475569",
  };
}

function summarizeNodeParams(node: VisualWorkflowNode, t: (vi: string, en: string) => string): string[] {
  const params = node.parameters || {};
  const lines: string[] = [];

  if (typeof params.cronExpression === "string") {
    lines.push(`Cron: ${params.cronExpression}`);
  }
  if (typeof params.method === "string" && typeof params.url === "string") {
    const shortUrl = params.url.replace(/^https?:\/\/[^/]+/, "");
    lines.push(`${params.method.toUpperCase()} ${shortUrl}`);
  } else if (typeof params.path === "string") {
    lines.push(`Path: /${params.path.replace(/^\//, "")}`);
  }
  if (params.auth && typeof params.auth === "object") {
    const ref = (params.auth as Record<string, unknown>).credentialRef;
    if (ref) lines.push(`Auth: ${String(ref)}`);
  }
  if (params.options && typeof params.options === "object") {
    const keys = Object.keys(params.options as Record<string, unknown>);
    if (keys.length) lines.push(`${t("Nhánh", "Branches")}: ${keys.join(" / ")}`);
  }
  if (params.conditions && typeof params.conditions === "object") {
    lines.push(t("Kiểm tra điều kiện rẽ nhánh", "Evaluates branch conditions"));
  }
  const code = params.code ?? params.jsCode;
  if (typeof code === "string" && code.trim()) {
    const lineCount = code.split("\n").length;
    lines.push(`${lineCount} ${t("dòng JavaScript", "JavaScript lines")}`);
  }
  return lines;
}

function parseGraphEdges(
  nodes: VisualWorkflowNode[],
  connections: Record<string, unknown> | undefined,
  t: (vi: string, en: string) => string,
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  if (!connections || typeof connections !== "object") return edges;

  const nodeNames = new Set(nodes.map((n) => n.name));
  const nodeByName = new Map(nodes.map((n) => [n.name, n]));

  for (const [sourceName, rawConn] of Object.entries(connections)) {
    if (!rawConn || typeof rawConn !== "object") continue;
    const main = (rawConn as Record<string, unknown>).main;
    if (!Array.isArray(main)) continue;

    const sourceNode = nodeByName.get(sourceName);
    const sourceType = String(sourceNode?.type || "").toLowerCase();

    main.forEach((branch, portIndex) => {
      if (!Array.isArray(branch)) return;
      for (const target of branch) {
        if (!target || typeof target !== "object") continue;
        const targetName = String((target as Record<string, unknown>).node || "");
        if (!targetName || !nodeNames.has(targetName)) continue;
        let label: string | undefined;
        if (main.length > 1) {
          if (sourceType.includes("if")) {
            label = portIndex === 0 ? t("Đúng", "True") : t("Sai", "False");
          } else if (sourceType.includes("decision")) {
            const opts = Object.keys(
              (sourceNode?.parameters?.options as Record<string, unknown>) || {},
            );
            label = opts[portIndex] || `${t("Nhánh", "Branch")} ${portIndex + 1}`;
          } else {
            label = `${t("Đầu ra", "Out")} ${portIndex + 1}`;
          }
        }
        edges.push({ from: sourceName, to: targetName, portIndex, label });
      }
    });
  }
  return edges;
}

function buildStageLayers(
  nodes: VisualWorkflowNode[],
  edges: GraphEdge[],
): VisualWorkflowNode[][] {
  if (nodes.length === 0) return [];
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const layer = new Map<string, number>();

  for (const node of nodes) {
    inDegree.set(node.name, 0);
    adj.set(node.name, []);
    layer.set(node.name, 0);
  }
  for (const edge of edges) {
    adj.get(edge.from)?.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.name) ?? 0) === 0) queue.push(node.name);
  }

  const visited = new Set<string>();
  let head = 0;
  while (head < queue.length) {
    const current = queue[head++];
    visited.add(current);
    const curLayer = layer.get(current) ?? 0;
    for (const next of adj.get(current) || []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, curLayer + 1));
      const rem = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, rem);
      if (rem === 0 && !visited.has(next)) {
        queue.push(next);
      }
    }
  }

  let maxLayer = 0;
  for (const val of layer.values()) maxLayer = Math.max(maxLayer, val);
  for (const node of nodes) {
    if (!visited.has(node.name) && (layer.get(node.name) ?? 0) === 0 && edges.length > 0 && (inDegree.get(node.name) ?? 0) > 0) {
      layer.set(node.name, maxLayer + 1);
    }
  }

  const grouped = new Map<number, VisualWorkflowNode[]>();
  for (const node of nodes) {
    const col = layer.get(node.name) ?? 0;
    if (!grouped.has(col)) grouped.set(col, []);
    grouped.get(col)!.push(node);
  }

  return [...grouped.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, group]) => group);
}

export function WorkflowGraphVisualizer({
  nodes,
  connections,
}: {
  nodes: VisualWorkflowNode[];
  connections?: Record<string, unknown>;
}) {
  const t = useAdminT();
  const [selectedName, setSelectedName] = useState<string | null>(
    nodes[0]?.name ?? null,
  );
  const [compactZoom, setCompactZoom] = useState(false);

  const edges = useMemo(
    () => parseGraphEdges(nodes, connections, t),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nodes, connections],
  );
  const layers = useMemo(() => buildStageLayers(nodes, edges), [nodes, edges]);

  const layout = useMemo(() => {
    const NODE_W = 228;
    const NODE_H = 118;
    const COL_GAP = 64;
    const ROW_GAP = 24;
    const PAD_X = 24;
    const PAD_Y = 34;
    const positions = new Map<string, { x: number; y: number; col: number; row: number }>();
    let maxRows = 1;
    layers.forEach((stageNodes, col) => {
      maxRows = Math.max(maxRows, stageNodes.length);
      stageNodes.forEach((node, row) => {
        positions.set(node.name, {
          x: PAD_X + col * (NODE_W + COL_GAP),
          y: PAD_Y + row * (NODE_H + ROW_GAP),
          col,
          row,
        });
      });
    });
    const width = PAD_X * 2 + Math.max(1, layers.length) * NODE_W + Math.max(0, layers.length - 1) * COL_GAP;
    const height = PAD_Y * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * ROW_GAP + 28;
    return { NODE_W, NODE_H, positions, width, height };
  }, [layers]);

  const selectedNode =
    nodes.find((n) => n.name === selectedName) ?? nodes[0] ?? null;
  const selectedTheme = selectedNode ? classifyNodeTheme(selectedNode, t) : null;
  const incomingEdges = selectedNode
    ? edges.filter((e) => e.to === selectedNode.name)
    : [];
  const outgoingEdges = selectedNode
    ? edges.filter((e) => e.from === selectedNode.name)
    : [];

  if (!nodes.length) {
    return (
      <div className="rounded-2xl border border-dashed border-dx-line p-6 text-center text-sm text-dx-muted">
        {t("Workflow chưa có node nào.", "No nodes in this workflow yet.")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line bg-gradient-to-r from-amber-50/70 via-sky-50/60 to-emerald-50/70 px-3.5 py-2.5 dark:from-amber-950/25 dark:via-sky-950/25 dark:to-emerald-950/25">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-dx-fg">
          <Workflow size={15} className="text-teal-600" aria-hidden="true" />
          <span>{t("Sơ đồ luồng thực thi", "Execution flow graph")}</span>
          <span className="rounded-full bg-dx-surface/90 px-2 py-0.5 font-mono text-[11px] text-dx-muted">
            {nodes.length} nodes · {edges.length} {t("kết nối", "edges")} · {layers.length} {t("bước", "stages")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <button
            type="button"
            aria-pressed={compactZoom}
            onClick={() => setCompactZoom((z) => !z)}
            className="min-h-6 rounded-full border border-dx-line bg-dx-surface px-2.5 py-1 text-dx-fg hover:bg-dx-subtle"
          >
            {compactZoom ? t("Thu phóng: 80%", "Zoom: 80%") : t("Thu phóng: 100%", "Zoom: 100%")}
          </button>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
            {t("Kích hoạt", "Trigger")}
          </span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
            HTTP API
          </span>
          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200">
            Decision AI
          </span>
          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">
            {t("Điều kiện", "Condition")}
          </span>
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200">
            Script
          </span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
            {t("Kết quả", "Result")}
          </span>
        </div>
      </div>

      <div className="overflow-auto rounded-2xl border border-dx-line bg-dx-subtle/40 p-4">
        <div
          className="relative origin-top-left transition-transform"
          style={{
            width: layout.width,
            height: layout.height,
            transform: compactZoom ? "scale(0.8)" : undefined,
          }}
        >
          <svg
            width={layout.width}
            height={layout.height}
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
          >
            <defs>
              {[
                { id: "wf-main", color: "#0f766e" },
                { id: "wf-true", color: "#047857" },
                { id: "wf-false", color: "#be123c" },
                { id: "wf-ai", color: "#6d28d9" },
                { id: "wf-loop", color: "#b45309" },
              ].map((m) => (
                <marker
                  key={m.id}
                  id={m.id}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={m.color} />
                </marker>
              ))}
            </defs>
            {edges.map((edge, idx) => {
              const fromPos = layout.positions.get(edge.from);
              const toPos = layout.positions.get(edge.to);
              if (!fromPos || !toPos) return null;
              const isBack = fromPos.col >= toPos.col;
              const isFalse = edge.label === "Sai" || edge.label === "False" || /reject|error|fail/i.test(edge.label || "");
              const isTrue = edge.label === "Đúng" || edge.label === "True" || /approve/i.test(edge.label || "");
              const sourceTheme = classifyNodeTheme(nodes.find((n) => n.name === edge.from) || { name: "", type: "" }, t);
              const markerId = isBack
                ? "wf-loop"
                : isFalse
                  ? "wf-false"
                  : isTrue
                    ? "wf-true"
                    : sourceTheme.key === "decision"
                      ? "wf-ai"
                      : "wf-main";
              const stroke = isBack
                ? "#b45309"
                : isFalse
                  ? "#be123c"
                  : isTrue
                    ? "#047857"
                    : sourceTheme.key === "decision"
                      ? "#6d28d9"
                      : "#0f766e";

              let d: string;
              let labelX: number;
              let labelY: number;
              if (isBack) {
                const startX = fromPos.x + layout.NODE_W / 2;
                const startY = fromPos.y + layout.NODE_H;
                const endX = toPos.x + layout.NODE_W / 2;
                const endY = toPos.y + layout.NODE_H;
                const arcY = Math.max(startY, endY) + 42;
                d = `M ${startX} ${startY} C ${startX} ${arcY}, ${endX} ${arcY}, ${endX} ${endY + 3}`;
                labelX = (startX + endX) / 2;
                labelY = arcY - 8;
              } else {
                const startX = fromPos.x + layout.NODE_W;
                const startY = fromPos.y + layout.NODE_H / 2 + (edge.portIndex > 0 ? 10 : 0);
                const endX = toPos.x;
                const endY = toPos.y + layout.NODE_H / 2;
                const dx = Math.max(28, (endX - startX) * 0.5);
                d = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX - 4} ${endY}`;
                labelX = (startX + endX) / 2;
                labelY = (startY + endY) / 2 - 6;
              }
              const tag = isBack ? (edge.label ? `↺ ${edge.label}` : t("↺ Lặp lại", "↺ Loop")) : edge.label;
              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={2}
                    strokeDasharray={isBack || isFalse ? "5 3" : undefined}
                    markerEnd={`url(#${markerId})`}
                    opacity={selectedName === edge.from || selectedName === edge.to ? 1 : 0.78}
                  />
                  {tag ? (
                    <g>
                      <rect
                        x={labelX - tag.length * 3.6 - 8}
                        y={labelY - 9}
                        width={tag.length * 7.2 + 16}
                        height={18}
                        rx={9}
                        fill="var(--color-dx-surface, #ffffff)"
                        stroke={stroke}
                        strokeWidth={1}
                      />
                      <text
                        x={labelX}
                        y={labelY + 3.5}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        fill={stroke}
                      >
                        {tag}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {layers.map((stageNodes, stageIdx) =>
            stageNodes.map((node) => {
              const pos = layout.positions.get(node.name);
              if (!pos) return null;
              const theme = classifyNodeTheme(node, t);
              const Icon = theme.icon;
              const active = selectedNode?.name === node.name;
              const summary = summarizeNodeParams(node, t);
              const outEdges = edges.filter((e) => e.from === node.name);

              return (
                <button
                  key={node.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedName(node.name)}
                  style={{
                    position: "absolute",
                    left: pos.x,
                    top: pos.y,
                    width: layout.NODE_W,
                    height: layout.NODE_H,
                  }}
                  className={cn(
                    "group flex flex-col overflow-hidden rounded-xl border text-left transition-all",
                    theme.border,
                    theme.bg,
                    active ? "z-10 shadow-md ring-2 ring-teal-500" : "hover:shadow-sm",
                  )}
                >
                  <span className={cn("block h-1.5 w-full shrink-0 bg-gradient-to-r", theme.headerGrad)} />
                  <span className="flex flex-1 flex-col justify-between p-2.5">
                    <span className="flex items-start gap-2">
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-xs",
                          theme.headerGrad,
                        )}
                      >
                        <Icon size={13} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "inline-block truncate rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wider",
                              theme.badge,
                            )}
                          >
                            {theme.categoryLabel}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-dx-muted">
                            #{stageIdx + 1}
                          </span>
                        </span>
                        <span className="mt-1 block truncate text-xs font-bold text-dx-fg">
                          {node.name}
                        </span>
                      </span>
                    </span>

                    {summary.length > 0 ? (
                      <span className="block truncate font-mono text-[11px] text-dx-muted" title={summary[0]}>
                        {summary[0]}
                      </span>
                    ) : outEdges.length > 0 ? (
                      <span className="flex items-center gap-1 truncate text-[11px] text-dx-muted">
                        <ArrowRight size={10} aria-hidden="true" />
                        {outEdges.map((e) => e.to).join(", ")}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            }),
          )}
        </div>
      </div>

      {selectedNode && selectedTheme ? (
        <div
          className={cn(
            "rounded-2xl border p-4",
            selectedTheme.border,
            selectedTheme.bg,
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br text-white",
                  selectedTheme.headerGrad,
                )}
              >
                <selectedTheme.icon size={16} aria-hidden="true" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-dx-fg">
                    {selectedNode.name}
                  </h3>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-bold uppercase",
                      selectedTheme.badge,
                    )}
                  >
                    {selectedTheme.categoryLabel}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-dx-muted">
                  {t("Loại", "Type")}: {selectedNode.type}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {incomingEdges.length > 0 ? (
                <span className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-dx-muted">
                  {t("Nhận từ:", "From:")} <strong className="text-dx-fg">{incomingEdges.map((e) => e.from).join(", ")}</strong>
                </span>
              ) : null}
              {outgoingEdges.length > 0 ? (
                <span className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-dx-muted">
                  {t("Đi tới:", "To:")}{" "}
                  <strong className="text-dx-fg">
                    {outgoingEdges
                      .map((e) => (e.label ? `[${e.label}] ${e.to}` : e.to))
                      .join(", ")}
                  </strong>
                </span>
              ) : null}
            </div>
          </div>

          {selectedNode.parameters &&
          Object.keys(selectedNode.parameters).length > 0 ? (
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {Object.entries(selectedNode.parameters).map(([pKey, pVal]) => {
                if (
                  (pKey === "code" || pKey === "jsCode") &&
                  typeof pVal === "string"
                ) {
                  return (
                    <div key={pKey} className="sm:col-span-2">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
                        JavaScript ({pKey})
                      </p>
                      <pre className="max-h-48 overflow-auto rounded-xl border border-dx-line bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
                        {pVal}
                      </pre>
                    </div>
                  );
                }
                return (
                  <div
                    key={pKey}
                    className={cn(
                      "rounded-xl border border-dx-line bg-dx-surface px-3 py-2",
                      typeof pVal === "object" && pVal !== null ? "sm:col-span-2" : "",
                    )}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
                      {pKey}
                    </p>
                    <div className="mt-1">
                      <StructuredValue fieldKey={pKey} value={pVal} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-3 text-xs italic text-dx-muted">
              {t("Node này không có tham số cấu hình thêm.", "This node has no additional parameters.")}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

export interface ProcessStepNode {
  id: string;
  type: string;
  config?: unknown;
}

export function ProcessFlowVisualizer({ nodes }: { nodes: ProcessStepNode[] }) {
  const t = useAdminT();
  if (!nodes.length) {
    return (
      <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-sm text-dx-muted">
        {t("Quy trình chưa có bước nào.", "No steps in this process yet.")}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-2xl border border-dx-line bg-dx-subtle/40 p-4">
        <div className="flex min-w-max items-stretch gap-2.5">
          {nodes.map((node, index) => {
            const typeLower = String(node.type || "").toLowerCase();
            const isApproval =
              /approval|hitl|review|gate|decision/.test(typeLower);
            const isEnd = index === nodes.length - 1;
            const palette = isApproval
              ? {
                  border: "border-violet-300 dark:border-violet-700",
                  bg: "bg-violet-50/70 dark:bg-violet-950/30",
                  bar: "from-violet-500 to-fuchsia-500",
                  Icon: ShieldCheck,
                }
              : isEnd
                ? {
                    border: "border-emerald-300 dark:border-emerald-700",
                    bg: "bg-emerald-50/70 dark:bg-emerald-950/30",
                    bar: "from-emerald-500 to-teal-500",
                    Icon: CheckCircle2,
                  }
                : {
                    border: "border-sky-300 dark:border-sky-700",
                    bg: "bg-sky-50/70 dark:bg-sky-950/30",
                    bar: "from-sky-500 to-blue-500",
                    Icon: Workflow,
                  };
            const configObj =
              node.config && typeof node.config === "object"
                ? (node.config as Record<string, unknown>)
                : null;

            return (
              <div key={node.id} className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "w-56 overflow-hidden rounded-xl border",
                    palette.border,
                    palette.bg,
                  )}
                >
                  <div
                    className={cn("h-1.5 w-full bg-gradient-to-r", palette.bar)}
                  />
                  <div className="space-y-2 p-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white",
                          palette.bar,
                        )}
                      >
                        <palette.Icon size={13} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="font-mono text-[11px] font-bold uppercase text-dx-muted">
                          {t("Bước", "Step")} {index + 1}
                        </p>
                        <p className="truncate text-xs font-bold text-dx-fg">
                          {node.id}
                        </p>
                      </div>
                    </div>
                    <SemanticBadge fieldKey="type" value={node.type} />
                    {configObj && Object.keys(configObj).length > 0 ? (
                      <div className="space-y-1 border-t border-black/5 pt-2 dark:border-white/10">
                        {Object.entries(configObj).map(([k, v]) => (
                          <div key={k} className="text-[11px]">
                            <span className="font-medium text-dx-muted">
                              {k}:{" "}
                            </span>
                            <span className="font-semibold text-dx-fg">
                              {typeof v === "object"
                                ? JSON.stringify(v)
                                : String(v)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
                {index < nodes.length - 1 ? (
                  <ArrowRight size={16} className="shrink-0 text-teal-500" aria-hidden="true" />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
