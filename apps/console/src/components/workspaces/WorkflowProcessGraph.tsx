// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Interactive non-linear 2D workflow graph for operational & work processes
 * (decision gates, parallel fork/join lanes, rejection exits, rework loops).
 */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useMemo } from "react";
import {
  CheckCircle2,
  GitBranch,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { cn } from "../../lib/utils";

export interface ProcessGraphNode {
  id: string;
  label: string;
  sublabel?: string;
  col: number;
  row: number;
  kind?: "start" | "gate" | "step" | "parallel" | "done" | "reject";
  /** Clickable semantic target forwarded to detail/workspace action handlers. */
  actionKey?: string;
}

export interface ProcessGraphEdge {
  from: string;
  to: string;
  label?: string;
  kind?: "main" | "branch" | "reject" | "loop";
}

export interface ProcessTopology {
  title: string;
  nodes: ProcessGraphNode[];
  edges: ProcessGraphEdge[];
}

export function getProcessTopology(
  resource: string | undefined,
): ProcessTopology | null {
  switch (resource) {
    case "incidents":
      return {
        title: "Đồ thị Xử lý Sự cố Đô thị (AI Triage · Bảo trì · SOS)",
        nodes: [
          { id: "unverified", label: "Báo cáo mới", sublabel: "QR / Công dân / IoT", col: 0, row: 1, kind: "start" },
          { id: "gate_ai", label: "AI Triage + HITL", sublabel: "Decision Engine", col: 1, row: 1, kind: "gate", actionKey: "acknowledge" },
          { id: "rejected", label: "Từ chối / Spam", sublabel: "Đóng hồ sơ rác", col: 2, row: 0, kind: "reject", actionKey: "reject" },
          { id: "acknowledged", label: "Đã tiếp nhận", sublabel: "Sẵn sàng phân công", col: 2, row: 1, kind: "step", actionKey: "assign" },
          { id: "maintenance", label: "+ Lệnh Bảo trì", sublabel: "Nhánh sửa chữa", col: 3, row: 0, kind: "parallel", actionKey: "maintenance" },
          { id: "assigned", label: "Phân công KTV", sublabel: "Giao đội hiện trường", col: 3, row: 1, kind: "step", actionKey: "assign" },
          { id: "sos", label: "Chuyển SOS", sublabel: "Kích hoạt khẩn cấp", col: 3, row: 2, kind: "parallel", actionKey: "sos" },
          { id: "investigating", label: "Đang xử lý", sublabel: "Kiểm tra & khắc phục", col: 4, row: 1, kind: "step", actionKey: "resolve" },
          { id: "resolved", label: "Chờ nghiệm thu", sublabel: "Kiểm tra 4 mắt", col: 5, row: 1, kind: "gate", actionKey: "verify" },
          { id: "closed", label: "Đã đóng · PDDL", sublabel: "Cập nhật bản đồ mở", col: 6, row: 1, kind: "done", actionKey: "close" },
        ],
        edges: [
          { from: "unverified", to: "gate_ai", kind: "main" },
          { from: "gate_ai", to: "rejected", label: "Spam / Sai", kind: "reject" },
          { from: "gate_ai", to: "acknowledged", label: "Hợp lệ", kind: "main" },
          { from: "acknowledged", to: "maintenance", label: "Sửa tài sản", kind: "branch" },
          { from: "acknowledged", to: "assigned", kind: "main" },
          { from: "acknowledged", to: "sos", label: "Vượt ngưỡng", kind: "branch" },
          { from: "assigned", to: "investigating", kind: "main" },
          { from: "investigating", to: "resolved", kind: "main" },
          { from: "resolved", to: "investigating", label: "Chưa đạt ↺", kind: "loop" },
          { from: "resolved", to: "closed", label: "Đạt", kind: "main" },
        ],
      };

    case "maintenance":
      return {
        title: "Đồ thị Lệnh Bảo trì (Duyệt HITL · Thi công · Nghiệm thu)",
        nodes: [
          { id: "scheduled", label: "Lập kế hoạch", sublabel: "Từ Sự cố / Định kỳ", col: 0, row: 1, kind: "start" },
          { id: "gate_hitl", label: "Duyệt & Giao KTV", sublabel: "HITL / Lập lịch", col: 1, row: 1, kind: "gate", actionKey: "assign" },
          { id: "cancelled", label: "Đã hủy lệnh", sublabel: "Không khả thi", col: 2, row: 0, kind: "reject", actionKey: "cancel" },
          { id: "assigned", label: "Đã giao KTV", sublabel: "Chờ triển khai", col: 2, row: 1, kind: "step", actionKey: "start" },
          { id: "in_progress", label: "Đang thi công", sublabel: "Hiện trường", col: 3, row: 1, kind: "step", actionKey: "complete" },
          { id: "completed", label: "Nghiệm thu xong", sublabel: "Hoàn thành", col: 4, row: 1, kind: "done" },
        ],
        edges: [
          { from: "scheduled", to: "gate_hitl", kind: "main" },
          { from: "gate_hitl", to: "cancelled", label: "Hủy", kind: "reject" },
          { from: "gate_hitl", to: "assigned", label: "Giao việc", kind: "main" },
          { from: "assigned", to: "in_progress", kind: "main" },
          { from: "in_progress", to: "assigned", label: "Đổi KTV ↺", kind: "loop" },
          { from: "in_progress", to: "completed", label: "Đạt", kind: "main" },
        ],
      };

    case "events":
      return {
        title: "Đồ thị Chỉ huy Sự kiện Khẩn cấp (Rẽ nhánh Song song EOP · Điều phối · SITREP)",
        nodes: [
          { id: "monitoring", label: "Theo dõi (VNDMS)", sublabel: "Cảnh báo sớm", col: 0, row: 1, kind: "start" },
          { id: "gate_activate", label: "Đánh giá Kích hoạt", sublabel: "Decision Engine", col: 1, row: 1, kind: "gate", actionKey: "advance" },
          { id: "cancelled", label: "Báo giả / Hủy", sublabel: "Kết thúc sớm", col: 2, row: 0, kind: "reject" },
          { id: "active", label: "Đang ứng phó", sublabel: "Tình trạng khẩn", col: 2, row: 1, kind: "step", actionKey: "advance" },
          { id: "eop", label: "Lập EOP", sublabel: "Kế hoạch 4 mắt", col: 3, row: 0, kind: "parallel", actionKey: "eop" },
          { id: "dispatch", label: "Điều phối cứu hộ", sublabel: "Gán đội & ETA", col: 3, row: 1, kind: "parallel", actionKey: "dispatch" },
          { id: "sitrep", label: "Báo cáo SITREP", sublabel: "Theo chu kỳ", col: 3, row: 2, kind: "parallel", actionKey: "sitrep" },
          { id: "contained", label: "Đã kiểm soát", sublabel: "Hội tụ 3 nhánh", col: 4, row: 1, kind: "step", actionKey: "close" },
          { id: "closed", label: "Đóng & Sinh AAR", sublabel: "Tổng kết Kho lạnh", col: 5, row: 1, kind: "done", actionKey: "aar" },
        ],
        edges: [
          { from: "monitoring", to: "gate_activate", kind: "main" },
          { from: "gate_activate", to: "cancelled", label: "An toàn", kind: "reject" },
          { from: "gate_activate", to: "active", label: "Kích hoạt", kind: "main" },
          { from: "active", to: "eop", label: "Song song", kind: "branch" },
          { from: "active", to: "dispatch", kind: "main" },
          { from: "active", to: "sitrep", label: "Định kỳ", kind: "branch" },
          { from: "eop", to: "contained", kind: "branch" },
          { from: "dispatch", to: "contained", kind: "main" },
          { from: "sitrep", to: "contained", kind: "branch" },
          { from: "contained", to: "active", label: "Tái diễn ↺", kind: "loop" },
          { from: "contained", to: "closed", label: "Đóng", kind: "main" },
        ],
      };

    case "dispatch":
      return {
        title: "Đồ thị Lệnh Điều phối Cứu hộ (Phê duyệt 4 mắt · Hiện trường)",
        nodes: [
          { id: "pending", label: "Chờ điều phối", sublabel: "Mới khởi tạo", col: 0, row: 1, kind: "start" },
          { id: "gate_four_eyes", label: "Duyệt 4 mắt", sublabel: "Tạo ≠ Duyệt", col: 1, row: 1, kind: "gate", actionKey: "assign" },
          { id: "rejected", label: "Hủy / Từ chối", sublabel: "Thiếu điều kiện", col: 2, row: 0, kind: "reject" },
          { id: "assigned", label: "Đã gán đơn vị", sublabel: "Chốt đội & ETA", col: 2, row: 1, kind: "step", actionKey: "start" },
          { id: "en_route", label: "Đang di chuyển", sublabel: "Theo dõi GPS", col: 3, row: 1, kind: "step", actionKey: "arrive" },
          { id: "on_scene", label: "Tại hiện trường", sublabel: "Tác nghiệp", col: 4, row: 1, kind: "step", actionKey: "complete" },
          { id: "completed", label: "Hoàn thành", sublabel: "Giải phóng đội", col: 5, row: 1, kind: "done" },
        ],
        edges: [
          { from: "pending", to: "gate_four_eyes", kind: "main" },
          { from: "gate_four_eyes", to: "rejected", label: "Từ chối", kind: "reject" },
          { from: "gate_four_eyes", to: "assigned", label: "Đồng ý", kind: "main" },
          { from: "assigned", to: "en_route", kind: "main" },
          { from: "en_route", to: "assigned", label: "Đổi đội ↺", kind: "loop" },
          { from: "en_route", to: "on_scene", kind: "main" },
          { from: "on_scene", to: "completed", kind: "main" },
        ],
      };

    case "eop":
    case "sitrep": {
      const noun = resource === "eop" ? "Kế hoạch EOP" : "Báo cáo SITREP";
      return {
        title: `Đồ thị Phê duyệt & Ban hành ${noun}`,
        nodes: [
          { id: "draft", label: "Bản nháp", sublabel: "Soạn nội dung", col: 0, row: 1, kind: "start" },
          { id: "submitted", label: "Chờ phê duyệt", sublabel: "Decision AI + HITL", col: 1, row: 1, kind: "gate", actionKey: "decision" },
          { id: "rejected", label: "Trả lại / Từ chối", sublabel: "Chưa đạt", col: 2, row: 0, kind: "reject" },
          { id: "published", label: "Đã ban hành", sublabel: "Khóa bất biến", col: 2, row: 1, kind: "done" },
        ],
        edges: [
          { from: "draft", to: "submitted", label: "Trình", kind: "main" },
          { from: "submitted", to: "rejected", label: "Từ chối", kind: "reject" },
          { from: "submitted", to: "draft", label: "Yêu cầu sửa ↺", kind: "loop" },
          { from: "submitted", to: "published", label: "Ban hành", kind: "main" },
        ],
      };
    }

    case "commonApprovals":
    case "approvals":
    case "budgets":
    case "commonTasks":
    case "tasks":
      return {
        title:
          resource === "commonTasks" || resource === "tasks"
            ? "Đồ thị Luồng Công Việc (Nhận việc · HITL · Làm lại)"
            : "Đồ thị Phê duyệt HITL Quy tắc 4 mắt",
        nodes:
          resource === "commonTasks" || resource === "tasks"
            ? [
                { id: "todo", label: "Cần làm (To do)", col: 0, row: 1, kind: "start" },
                { id: "doing", label: "Đang xử lý", col: 1, row: 1, kind: "step", actionKey: "status" },
                { id: "gate", label: "Kiểm tra kết quả", col: 2, row: 1, kind: "gate" },
                { id: "done", label: "Hoàn thành (Done)", col: 3, row: 1, kind: "done" },
              ]
            : [
                { id: "submitted", label: "Yêu cầu mới", col: 0, row: 1, kind: "start" },
                { id: "ai_screened", label: "Decision Model", col: 1, row: 1, kind: "gate" },
                { id: "pending", label: "Chờ 4 mắt duyệt", col: 2, row: 1, kind: "gate", actionKey: "decide" },
                { id: "rejected", label: "Từ chối / Hủy", col: 3, row: 0, kind: "reject" },
                { id: "decided", label: "Đã phê duyệt", col: 3, row: 1, kind: "done" },
              ],
        edges:
          resource === "commonTasks" || resource === "tasks"
            ? [
                { from: "todo", to: "doing", kind: "main" },
                { from: "doing", to: "gate", kind: "main" },
                { from: "gate", to: "doing", label: "Sửa lại ↺", kind: "loop" },
                { from: "gate", to: "done", label: "Đạt", kind: "main" },
              ]
            : [
                { from: "submitted", to: "ai_screened", kind: "main" },
                { from: "ai_screened", to: "pending", label: "Đề xuất", kind: "main" },
                { from: "pending", to: "rejected", label: "Từ chối", kind: "reject" },
                { from: "pending", to: "decided", label: "Chấp thuận", kind: "main" },
              ],
      };

    case "commonPages":
    case "wiki":
      return {
        title: "Đồ thị Vòng đời Tài liệu Wiki & Tri thức (Soạn thảo · Thẩm định · RAG · Lưu trữ)",
        nodes: [
          { id: "draft", label: "Bản nháp", sublabel: "Soạn thảo Markdown", col: 0, row: 1, kind: "start", actionKey: "edit" },
          { id: "in_review", label: "Thẩm định SOP", sublabel: "Rà soát & phê duyệt", col: 1, row: 1, kind: "gate", actionKey: "edit" },
          { id: "needs_revision", label: "Yêu cầu sửa lại", sublabel: "Chưa đạt chuẩn", col: 1, row: 0, kind: "reject", actionKey: "edit" },
          { id: "published", label: "Đã ban hành", sublabel: "Hiệu lực vận hành", col: 2, row: 1, kind: "step", actionKey: "edit" },
          { id: "rag_indexed", label: "Đồng bộ AI / RAG", sublabel: "Nạp kho tri thức", col: 3, row: 0, kind: "parallel", actionKey: "assistant" },
          { id: "archived", label: "Lưu trữ (Archive)", sublabel: "Hết hiệu lực", col: 3, row: 1, kind: "done", actionKey: "edit" },
        ],
        edges: [
          { from: "draft", to: "in_review", label: "Gửi duyệt", kind: "main" },
          { from: "in_review", to: "needs_revision", label: "Chưa đạt", kind: "reject" },
          { from: "needs_revision", to: "draft", label: "Chỉnh sửa ↺", kind: "loop" },
          { from: "in_review", to: "published", label: "Đạt chuẩn", kind: "main" },
          { from: "published", to: "rag_indexed", label: "Nạp tri thức AI", kind: "branch" },
          { from: "published", to: "draft", label: "Cập nhật v+1 ↺", kind: "loop" },
          { from: "published", to: "archived", label: "Hết hiệu lực", kind: "main" },
        ],
      };

    default:
      return null;
  }
}

const NODE_W = 152;
const NODE_H = 54;
const COL_GAP = 54;
const ROW_GAP = 22;
const PAD_X = 16;
const PAD_Y = 24;

function nodePosition(col: number, row: number) {
  return {
    x: PAD_X + col * (NODE_W + COL_GAP),
    y: PAD_Y + row * (NODE_H + ROW_GAP),
  };
}

export function WorkflowProcessGraph({
  resource,
  currentStepKey,
  isRejected,
  stepOrder,
  onNodeClick,
}: {
  resource?: string;
  currentStepKey?: string;
  isRejected?: boolean;
  stepOrder: string[];
  onNodeClick?: (actionKey: string) => void;
}) {
  const uiCopy = useWorkspaceText();
  const topology = useMemo(() => getProcessTopology(resource), [resource]);
  if (!topology) return null;

  const maxCol = Math.max(...topology.nodes.map((n) => n.col), 0);
  const maxRow = Math.max(...topology.nodes.map((n) => n.row), 0);
  const svgWidth = PAD_X * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP;
  const svgHeight = PAD_Y * 2 + (maxRow + 1) * NODE_H + maxRow * ROW_GAP + 18;

  const currentIdx = currentStepKey ? stepOrder.indexOf(currentStepKey) : -1;
  const nodeMap = new Map(topology.nodes.map((n) => [n.id, n]));

  const resolveState = (node: ProcessGraphNode): "current" | "done" | "rejected" | "branch" | "pending" => {
    if (isRejected && node.kind === "reject") return "rejected";
    if (node.kind === "parallel") return "branch";
    if (node.id === currentStepKey) return "current";
    const idx = stepOrder.indexOf(node.id);
    if (idx >= 0 && currentIdx >= 0 && idx < currentIdx) return "done";
    if (node.id === "gate_ai" && currentIdx > 0) return "done";
    if (node.id === "gate_hitl" && currentIdx > 0) return "done";
    if (node.id === "gate_activate" && currentIdx > 0) return "done";
    if (node.id === "gate_four_eyes" && currentIdx > 0) return "done";
    return "pending";
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-dx-fg">
          <GitBranch size={13} className="text-teal-600" />
          {topology.title}
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[10px] text-dx-muted">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-teal-500" /> {" "}{uiCopy("Luồng chính")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-sky-500" /> {" "}{uiCopy("Nhánh song song")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-amber-500" /> {" "}{uiCopy("Lặp / Sửa ↺")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" /> {" "}{uiCopy("Từ chối / Hủy")}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-dx-line bg-dx-subtle/35 p-2">
        <div className="relative" style={{ width: svgWidth, height: svgHeight }}>
          <svg
            width={svgWidth}
            height={svgHeight}
            className="pointer-events-none absolute inset-0"
            aria-hidden="true"
          >
            <defs>
              {[
                { id: "arrow-main", color: "#14b8a6" },
                { id: "arrow-branch", color: "#0ea5e9" },
                { id: "arrow-reject", color: "#f43f5e" },
                { id: "arrow-loop", color: "#f59e0b" },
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

            {topology.edges.map((edge, idx) => {
              const fromNode = nodeMap.get(edge.from);
              const toNode = nodeMap.get(edge.to);
              if (!fromNode || !toNode) return null;
              const fromPos = nodePosition(fromNode.col, fromNode.row);
              const toPos = nodePosition(toNode.col, toNode.row);
              const kind = edge.kind || "main";
              const stroke =
                kind === "reject"
                  ? "#f43f5e"
                  : kind === "loop"
                    ? "#f59e0b"
                    : kind === "branch"
                      ? "#0ea5e9"
                      : "#14b8a6";

              let d: string;
              let labelX: number;
              let labelY: number;
              if (kind === "loop" || fromNode.col >= toNode.col) {
                const startX = fromPos.x + NODE_W * 0.5;
                const startY = fromPos.y + NODE_H;
                const endX = toPos.x + NODE_W * 0.5;
                const endY = toPos.y + NODE_H;
                const arcY = Math.max(startY, endY) + 34;
                d = `M ${startX} ${startY} C ${startX} ${arcY}, ${endX} ${arcY}, ${endX} ${endY + 3}`;
                labelX = (startX + endX) / 2;
                labelY = arcY - 6;
              } else {
                const startX = fromPos.x + NODE_W;
                const startY = fromPos.y + NODE_H / 2;
                const endX = toPos.x;
                const endY = toPos.y + NODE_H / 2;
                const dx = Math.max(24, (endX - startX) * 0.5);
                d = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX - 3} ${endY}`;
                labelX = (startX + endX) / 2;
                labelY = (startY + endY) / 2 - 6;
              }

              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={kind === "main" ? 2.2 : 1.75}
                    strokeDasharray={kind === "reject" || kind === "loop" ? "5 3" : undefined}
                    markerEnd={`url(#arrow-${kind})`}
                    opacity={0.85}
                  />
                  {edge.label ? (
                    <g>
                      <rect
                        x={labelX - edge.label.length * 3.1 - 6}
                        y={labelY - 8}
                        width={edge.label.length * 6.2 + 12}
                        height={15}
                        rx={7}
                        fill="var(--color-dx-surface, #ffffff)"
                        stroke={stroke}
                        strokeWidth={0.8}
                      />
                      <text
                        x={labelX}
                        y={labelY + 3}
                        textAnchor="middle"
                        fontSize={9}
                        fontWeight={600}
                        fill={stroke}
                      >
                        {edge.label}
                      </text>
                    </g>
                  ) : null}
                </g>
              );
            })}
          </svg>

          {topology.nodes.map((node) => {
            const pos = nodePosition(node.col, node.row);
            const state = resolveState(node);
            const clickable = Boolean(node.actionKey && onNodeClick);
            const Icon =
              node.kind === "gate"
                ? Sparkles
                : node.kind === "reject"
                  ? XCircle
                  : node.kind === "parallel"
                    ? node.actionKey === "sos"
                      ? ShieldAlert
                      : Wrench
                    : state === "done" || node.kind === "done"
                      ? CheckCircle2
                      : ShieldCheck;

            const styleClass =
              state === "current"
                ? "border-amber-400 bg-amber-50/95 ring-2 ring-amber-400/30 text-amber-950 dark:border-amber-600 dark:bg-amber-950/70 dark:text-amber-100"
                : state === "done"
                  ? "border-emerald-300 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100"
                  : state === "rejected"
                    ? "border-rose-400 bg-rose-50 ring-2 ring-rose-400/25 text-rose-950 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-100"
                    : state === "branch"
                      ? "border-sky-300 bg-sky-50/90 text-sky-950 hover:border-sky-500 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-100"
                      : node.kind === "gate"
                        ? "border-violet-200 bg-violet-50/80 text-dx-fg dark:border-violet-800/80 dark:bg-violet-950/40"
                        : node.kind === "reject"
                          ? "border-rose-200/80 bg-dx-surface/80 text-dx-muted hover:border-rose-300"
                          : "border-dx-line bg-dx-surface/90 text-dx-fg opacity-80";

            const body = (
              <>
                <div className="flex items-center gap-1.5">
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px]",
                      state === "current"
                        ? "bg-amber-500 text-white"
                        : state === "done"
                          ? "bg-emerald-600 text-white"
                          : state === "rejected"
                            ? "bg-rose-600 text-white"
                            : node.kind === "gate"
                              ? "bg-violet-600 text-white"
                              : state === "branch"
                                ? "bg-sky-600 text-white"
                                : "bg-dx-subtle text-dx-muted",
                    )}
                  >
                    {node.kind === "gate" ? (
                      <span className="text-[10px] font-bold leading-none">◆</span>
                    ) : state === "rejected" ? (
                      <RotateCcw size={11} />
                    ) : (
                      <Icon size={11} />
                    )}
                  </span>
                  <span className="truncate text-[11px] font-bold leading-tight">
                    {node.label}
                  </span>
                </div>
                {node.sublabel ? (
                  <p className="mt-1 truncate text-[9px] text-dx-muted">
                    {node.sublabel}
                  </p>
                ) : null}
              </>
            );

            const commonStyle: React.CSSProperties = {
              position: "absolute",
              left: pos.x,
              top: pos.y,
              width: NODE_W,
              height: NODE_H,
            };

            return clickable ? (
              <button
                key={node.id}
                type="button"
                style={commonStyle}
                onClick={() => onNodeClick?.(node.actionKey!)}
                title={`Mở thao tác: ${node.label}`}
                className={cn(
                  "flex flex-col justify-center rounded-xl border px-2.5 py-1.5 text-left shadow-2xs transition hover:shadow-md",
                  styleClass,
                )}
              >
                {body}
              </button>
            ) : (
              <div
                key={node.id}
                style={commonStyle}
                className={cn(
                  "flex flex-col justify-center rounded-xl border px-2.5 py-1.5 text-left shadow-2xs",
                  styleClass,
                )}
              >
                {body}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
