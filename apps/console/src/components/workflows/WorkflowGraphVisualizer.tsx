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

function classifyNodeTheme(node: VisualWorkflowNode): NodeTheme {
  const t = String(node.type || "").toLowerCase();
  const n = String(node.name || "").toLowerCase();

  if (t.includes("cron") || t.includes("webhook") || t.includes("trigger")) {
    return {
      key: "trigger",
      categoryLabel: t.includes("cron") ? "Lịch Cron" : "Trigger",
      icon: t.includes("cron") ? Clock : Play,
      headerGrad: "from-amber-500 to-orange-500",
      border: "border-amber-300 dark:border-amber-700/80",
      bg: "bg-amber-50/70 dark:bg-amber-950/30",
      badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/70 dark:text-amber-200",
      edgeColor: "#f59e0b",
    };
  }
  if (t.includes("decision") || n.includes("decision engine") || n.includes("ai")) {
    return {
      key: "decision",
      categoryLabel: "Synapse Decision Engine",
      icon: Sparkles,
      headerGrad: "from-violet-600 via-fuchsia-500 to-pink-500",
      border: "border-violet-300 dark:border-violet-700/80",
      bg: "bg-violet-50/70 dark:bg-violet-950/35",
      badge: "bg-violet-100 text-violet-800 dark:bg-violet-900/70 dark:text-violet-200",
      edgeColor: "#8b5cf6",
    };
  }
  if (t === "if" || t.endsWith(".if") || t.includes("switch")) {
    return {
      key: "condition",
      categoryLabel: "Rẽ nhánh điều kiện",
      icon: GitBranch,
      headerGrad: "from-teal-500 to-cyan-500",
      border: "border-teal-300 dark:border-teal-700/80",
      bg: "bg-teal-50/70 dark:bg-teal-950/30",
      badge: "bg-teal-100 text-teal-800 dark:bg-teal-900/70 dark:text-teal-200",
      edgeColor: "#14b8a6",
    };
  }
  if (t.includes("httprequest") || t.includes("http")) {
    return {
      key: "http",
      categoryLabel: "HTTP API",
      icon: Globe,
      headerGrad: "from-sky-500 to-blue-600",
      border: "border-sky-300 dark:border-sky-700/80",
      bg: "bg-sky-50/70 dark:bg-sky-950/30",
      badge: "bg-sky-100 text-sky-800 dark:bg-sky-900/70 dark:text-sky-200",
      edgeColor: "#0ea5e9",
    };
  }
  if (t.includes("human") || t.includes("wait") || t.includes("approval") || n.includes("hitl")) {
    return {
      key: "hitl",
      categoryLabel: "Duyệt HITL",
      icon: UserCheck,
      headerGrad: "from-rose-500 to-pink-500",
      border: "border-rose-300 dark:border-rose-700/80",
      bg: "bg-rose-50/70 dark:bg-rose-950/30",
      badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200",
      edgeColor: "#f43f5e",
    };
  }
  if (t === "code" || t.endsWith(".code")) {
    if (n.includes("summarize") || n.includes("no pending") || n.includes("output") || n.includes("done")) {
      return {
        key: "output",
        categoryLabel: "Kết quả / Tóm tắt",
        icon: CheckCircle2,
        headerGrad: "from-emerald-500 to-teal-500",
        border: "border-emerald-300 dark:border-emerald-700/80",
        bg: "bg-emerald-50/70 dark:bg-emerald-950/30",
        badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200",
        edgeColor: "#10b981",
      };
    }
    return {
      key: "code",
      categoryLabel: "Xử lý Logic (JS)",
      icon: Code2,
      headerGrad: "from-indigo-500 to-blue-500",
      border: "border-indigo-300 dark:border-indigo-700/80",
      bg: "bg-indigo-50/70 dark:bg-indigo-950/30",
      badge: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/70 dark:text-indigo-200",
      edgeColor: "#6366f1",
    };
  }

  return {
    key: "default",
    categoryLabel: node.type || "Node",
    icon: Workflow,
    headerGrad: "from-slate-500 to-slate-600",
    border: "border-slate-300 dark:border-slate-700",
    bg: "bg-slate-50/70 dark:bg-slate-900/40",
    badge: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
    edgeColor: "#64748b",
  };
}

function summarizeNodeParams(node: VisualWorkflowNode): string[] {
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
    if (keys.length) lines.push(`Nhánh: ${keys.join(" / ")}`);
  }
  if (params.conditions && typeof params.conditions === "object") {
    lines.push("Kiểm tra điều kiện rẽ nhánh");
  }
  const code = params.code ?? params.jsCode;
  if (typeof code === "string" && code.trim()) {
    const lineCount = code.split("\n").length;
    lines.push(`${lineCount} dòng JavaScript`);
  }
  return lines;
}

function parseGraphEdges(
  nodes: VisualWorkflowNode[],
  connections: Record<string, unknown> | undefined,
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
            label = portIndex === 0 ? "Đúng" : "Sai";
          } else if (sourceType.includes("decision")) {
            const opts = Object.keys(
              (sourceNode?.parameters?.options as Record<string, unknown>) || {},
            );
            label = opts[portIndex] || `Nhánh ${portIndex + 1}`;
          } else {
            label = `Out ${portIndex + 1}`;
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

  // Fallback for disconnected nodes or cycles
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
  const [selectedName, setSelectedName] = useState<string | null>(
    nodes[0]?.name ?? null,
  );
  const [compactZoom, setCompactZoom] = useState(false);

  const edges = useMemo(
    () => parseGraphEdges(nodes, connections),
    [nodes, connections],
  );
  const layers = useMemo(() => buildStageLayers(nodes, edges), [nodes, edges]);

  const layout = useMemo(() => {
    const NODE_W = 224;
    const NODE_H = 112;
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
  const selectedTheme = selectedNode ? classifyNodeTheme(selectedNode) : null;
  const incomingEdges = selectedNode
    ? edges.filter((e) => e.to === selectedNode.name)
    : [];
  const outgoingEdges = selectedNode
    ? edges.filter((e) => e.from === selectedNode.name)
    : [];

  if (!nodes.length) {
    return (
      <div className="rounded-2xl border border-dashed border-dx-line p-6 text-center text-sm text-dx-muted">
        Workflow chưa có node nào.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line bg-gradient-to-r from-amber-50/70 via-sky-50/60 to-emerald-50/70 px-3.5 py-2.5 dark:from-amber-950/25 dark:via-sky-950/25 dark:to-emerald-950/25">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-dx-fg">
          <Workflow size={15} className="text-teal-600" />
          <span>Sơ đồ luồng thực thi</span>
          <span className="rounded-full bg-white/90 px-2 py-0.5 font-mono text-[11px] text-dx-muted dark:bg-slate-900">
            {nodes.length} nodes · {edges.length} kết nối · {layers.length} bước
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => setCompactZoom((z) => !z)}
            className="rounded-full border border-dx-line bg-white/90 px-2.5 py-0.5 text-dx-fg hover:bg-white dark:bg-slate-900"
          >
            {compactZoom ? "Thu phóng: 80%" : "Thu phóng: 100%"}
          </button>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
            Trigger
          </span>
          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200">
            HTTP API
          </span>
          <span className="rounded-full bg-violet-100 px-2 py-0.5 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200">
            Decision AI
          </span>
          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200">
            Điều kiện
          </span>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200">
            Script
          </span>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
            Kết quả
          </span>
        </div>
      </div>

      {/* Interactive 2D DAG Canvas with SVG Bezier edges & arrowheads */}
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
                { id: "wf-main", color: "#14b8a6" },
                { id: "wf-true", color: "#10b981" },
                { id: "wf-false", color: "#f43f5e" },
                { id: "wf-ai", color: "#8b5cf6" },
                { id: "wf-loop", color: "#f59e0b" },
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
              const isFalse = edge.label === "Sai" || /reject|error|fail/i.test(edge.label || "");
              const isTrue = edge.label === "Đúng" || /approve/i.test(edge.label || "");
              const sourceTheme = classifyNodeTheme(nodes.find((n) => n.name === edge.from) || { name: "", type: "" });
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
                ? "#f59e0b"
                : isFalse
                  ? "#f43f5e"
                  : isTrue
                    ? "#10b981"
                    : sourceTheme.key === "decision"
                      ? "#8b5cf6"
                      : "#14b8a6";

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
              const tag = isBack ? (edge.label ? `↺ ${edge.label}` : "↺ Lặp lại") : edge.label;
              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={2}
                    strokeDasharray={isBack || isFalse ? "5 3" : undefined}
                    markerEnd={`url(#${markerId})`}
                    opacity={selectedName === edge.from || selectedName === edge.to ? 1 : 0.72}
                  />
                  {tag ? (
                    <g>
                      <rect
                        x={labelX - tag.length * 3.2 - 6}
                        y={labelY - 8}
                        width={tag.length * 6.4 + 12}
                        height={16}
                        rx={8}
                        fill="var(--color-dx-surface, #ffffff)"
                        stroke={stroke}
                        strokeWidth={0.9}
                      />
                      <text
                        x={labelX}
                        y={labelY + 3}
                        textAnchor="middle"
                        fontSize={9}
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
              const theme = classifyNodeTheme(node);
              const Icon = theme.icon;
              const active = selectedNode?.name === node.name;
              const summary = summarizeNodeParams(node);
              const outEdges = edges.filter((e) => e.from === node.name);

              return (
                <button
                  key={node.name}
                  type="button"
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
                    active ? "ring-2 ring-teal-500 shadow-md z-10" : "hover:shadow-sm",
                  )}
                >
                  <div className={cn("h-1.5 w-full shrink-0 bg-gradient-to-r", theme.headerGrad)} />
                  <div className="flex flex-1 flex-col justify-between p-2.5">
                    <div className="flex items-start gap-2">
                      <span
                        className={cn(
                          "flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-xs",
                          theme.headerGrad,
                        )}
                      >
                        <Icon size={13} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "inline-block truncate rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                              theme.badge,
                            )}
                          >
                            {theme.categoryLabel}
                          </span>
                          <span className="shrink-0 font-mono text-[9px] text-dx-muted">
                            #{stageIdx + 1}
                          </span>
                        </div>
                        <h4 className="mt-1 truncate text-xs font-bold text-dx-fg">
                          {node.name}
                        </h4>
                      </div>
                    </div>

                    {summary.length > 0 ? (
                      <p className="truncate font-mono text-[10px] text-dx-muted" title={summary[0]}>
                        {summary[0]}
                      </p>
                    ) : outEdges.length > 0 ? (
                      <p className="flex items-center gap-1 truncate text-[9px] text-dx-muted">
                        <ArrowRight size={9} />
                        {outEdges.map((e) => e.to).join(", ")}
                      </p>
                    ) : null}
                  </div>
                </button>
              );
            }),
          )}
        </div>
      </div>

      {/* Selected node details panel */}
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
                <selectedTheme.icon size={16} />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-bold text-dx-fg">
                    {selectedNode.name}
                  </h4>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                      selectedTheme.badge,
                    )}
                  >
                    {selectedTheme.categoryLabel}
                  </span>
                </div>
                <p className="font-mono text-[11px] text-dx-muted">
                  type: {selectedNode.type}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {incomingEdges.length > 0 ? (
                <span className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-dx-muted">
                  Nhận từ: <strong className="text-dx-fg">{incomingEdges.map((e) => e.from).join(", ")}</strong>
                </span>
              ) : null}
              {outgoingEdges.length > 0 ? (
                <span className="rounded-lg border border-dx-line bg-dx-surface px-2 py-1 text-dx-muted">
                  Đi tới:{" "}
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
                      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                        Logic JavaScript ({pKey})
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
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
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
              Node này không có tham số cấu hình thêm.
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
  if (!nodes.length) {
    return (
      <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-sm text-dx-muted">
        Quy trình chưa có bước nào.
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
                    bar: "from-sky-500 to-indigo-500",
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
                        <palette.Icon size={13} />
                      </span>
                      <div className="min-w-0">
                        <p className="font-mono text-[10px] font-bold uppercase text-dx-muted">
                          Bước {index + 1}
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
                  <ArrowRight size={16} className="shrink-0 text-teal-500" />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
