// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Common workspace dashboard: pure automation metrics, task/HITL execution, and H-P-D-I workflow graph. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  FileCheck,
  GitBranch,
  RefreshCw,
  ScanText,
  Sparkles,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n-context";
import { Card, Button } from "../ui";
import { cn } from "../../lib/utils";

interface OverviewResponse {
  product: string | null;
  tenant: string;
  tasks: {
    total: number;
    todo: number;
    doing: number;
    done: number;
    mine: number;
    completionPct: number;
  };
  projects: { total: number };
  processes: {
    instances: number;
    running: number;
    completed: number;
    completionPct: number;
  };
  approvals: {
    total: number;
    pending: number;
    decided: number;
    throughputPct: number;
  };
  ocr: { jobs: number; fields: number; autoFields: number; autoPct: number };
  inbox: { total: number; unread: number };
  knowledge?: { wikiPages: number; files: number; wormLocked: number };
  automation: {
    taskCompletionPct: number;
    processCompletionPct: number;
    approvalThroughputPct: number;
    ocrAutoPct: number;
    overallPct: number;
  };
}

function Bar({ value, tone }: { value: number; tone: string }) {
  return (
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-dx-line/60">
      <div
        className={cn("h-2 rounded-full transition-all", tone)}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

const LANE_BADGE: Record<"H" | "P" | "D" | "I", string> = {
  H: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  P: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  D: "bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300",
  I: "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300",
};

function Stat({
  icon: Icon,
  lane,
  label,
  value,
  sub,
  pct,
  unitLabel,
  tone,
}: {
  icon: typeof ScanText;
  lane: "H" | "P" | "D" | "I";
  label: string;
  value: string | number;
  sub: string;
  pct: number;
  unitLabel: string;
  tone: string;
}) {
  return (
    <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-dx-subtle">
          <Icon size={16} className="text-teal-600" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn("rounded px-1.5 py-0.5 text-[9px] font-bold", LANE_BADGE[lane])}>
              {lane}
            </span>
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-dx-muted">
              {label}
            </p>
          </div>
        </div>
        <span className="ml-auto text-lg font-bold tabular-nums">{value}</span>
      </div>
      <p className="mt-2 text-xs text-dx-muted">{sub}</p>
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="font-semibold tabular-nums">{pct}%</span>
        <span className="text-dx-muted">{unitLabel}</span>
      </div>
      <Bar value={pct} tone={tone} />
    </div>
  );
}

export function CommonDashboard({ product }: { product?: string }) {
  const uiCopy = useWorkspaceText();
  const { lang } = useI18n();
  const isVi = lang === "vi";
  const navigate = useNavigate();
  const client = useQueryClient();
  const openSection = (sectionId: string) => {
    const app: "city" | "sos" | undefined =
      product === "sos" ? "sos" : product === "city" ? "city" : undefined;
    void navigate({
      to: "/workspace",
      search: {
        product: app,
        page: app ? `${app}-common-workspace` : undefined,
        section: sectionId,
        module: undefined,
        record: undefined,
        resource: undefined,
        widget: undefined,
      },
    });
  };
  const [seeding, setSeeding] = useState(false);
  const [seedMessage, setSeedMessage] = useState("");
  const overview = useQuery({
    queryKey: ["common-overview", product],
    queryFn: () =>
      api.get<OverviewResponse>("/v1/capabilities/workspace-overview"),
    retry: false,
    staleTime: 30_000,
  });

  const seed = async () => {
    setSeeding(true);
    setSeedMessage("");
    try {
      const result = await api.post<{
        ok: boolean;
        seeded: boolean;
        reason?: string;
        tasks?: number;
      }>("/v1/capabilities/workspace-overview/seed", {});
      if (result.seeded) {
        setSeedMessage(
          isVi
            ? `Đã seed ${result.tasks ?? 0} tasks mẫu.`
            : `Seeded ${result.tasks ?? 0} sample tasks.`,
        );
      } else {
        setSeedMessage(
          result.reason ||
            (isVi
              ? "Đã có dữ liệu, không cần seed."
              : "Data already exists; no seeding needed."),
        );
      }
      await client.invalidateQueries({ queryKey: ["common-overview"] });
      await client.invalidateQueries({ queryKey: ["workspace-widget"] });
      await client.invalidateQueries({ queryKey: ["shared-tasks"] });
    } catch (failure) {
      setSeedMessage((failure as Error).message);
    } finally {
      setSeeding(false);
    }
  };

  // Normalise every section so partial responses cannot crash child stats.
  const data: OverviewResponse = {
    product: overview.data?.product ?? null,
    tenant: overview.data?.tenant ?? "",
    tasks: {
      total: 0,
      todo: 0,
      doing: 0,
      done: 0,
      mine: 0,
      completionPct: 0,
      ...overview.data?.tasks,
    },
    projects: { total: 0, ...overview.data?.projects },
    processes: {
      instances: 0,
      running: 0,
      completed: 0,
      completionPct: 0,
      ...overview.data?.processes,
    },
    approvals: {
      total: 0,
      pending: 0,
      decided: 0,
      throughputPct: 0,
      ...overview.data?.approvals,
    },
    ocr: {
      jobs: 0,
      fields: 0,
      autoFields: 0,
      autoPct: 0,
      ...overview.data?.ocr,
    },
    inbox: { total: 0, unread: 0, ...overview.data?.inbox },
    knowledge: {
      wikiPages: 0,
      files: 0,
      wormLocked: 0,
      ...overview.data?.knowledge,
    },
    automation: {
      taskCompletionPct: 0,
      processCompletionPct: 0,
      approvalThroughputPct: 0,
      ocrAutoPct: 0,
      overallPct: 0,
      ...overview.data?.automation,
    },
  };

  // True system automation rate measures automated process instances + AI OCR extraction,
  // kept strictly separate from manual human task completion.
  const autoDone = (data.processes.completed ?? 0) + (data.ocr.autoFields ?? 0);
  const autoTotal = (data.processes.instances ?? 0) + (data.ocr.fields ?? 0);
  const pureAutomationPct =
    autoTotal > 0 ? Math.round((autoDone / autoTotal) * 1000) / 10 : 0;

  const isEmpty =
    !overview.isLoading &&
    !overview.isError &&
    data.tasks.total === 0 &&
    data.projects.total === 0;

  return (
    <section aria-label={uiCopy("Common workspace dashboard")} className="space-y-4">
      <Card className="overflow-hidden p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-teal-600">
              <Sparkles size={12} />
              {uiCopy("Common workspace · Mô hình H-P-D-I")}
            </p>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight">
              {isVi
                ? "Hiệu suất Vận hành & Tự động hoá (H-P-D-I)"
                : "Operational Execution & System Automation (H-P-D-I)"}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-dx-muted">
              {isVi
                ? "Tách bạch tiến độ công việc con người ([H]/[P]) với mức độ tự động hoá của quy trình số & AI ([I]) trên "
                : "Separates human task/HITL execution ([H]/[P]) from genuine workflow & AI OCR automation ([I]) on "}
              <span className="font-mono">{product || "city"}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              disabled={overview.isFetching}
              onClick={() => void overview.refetch()}
              aria-label={uiCopy("Refresh dashboard")}
            >
              <RefreshCw
                size={14}
                className={overview.isFetching ? "animate-spin" : ""}
              />
              {isVi ? uiCopy("Làm mới") : uiCopy("Refresh")}
            </Button>
            {isEmpty ? (
              <Button
                variant="primary"
                disabled={seeding}
                onClick={() => void seed()}
              >
                <Database size={14} />
                {seeding
                  ? isVi
                    ? "Đang seed…"
                    : "Seeding…"
                  : isVi
                    ? "Seed dữ liệu mẫu"
                    : "Seed sample data"}
              </Button>
            ) : null}
          </div>
        </div>

        {seedMessage ? (
          <p role="status" className="mt-3 text-xs text-teal-700">
            {seedMessage}
          </p>
        ) : null}

        {overview.isLoading ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="h-28 animate-pulse rounded-2xl bg-dx-subtle"
              />
            ))}
          </div>
        ) : overview.isError ? (
          <p role="alert" className="mt-4 text-sm text-rose-600">
            {isVi ? "Không tải được dashboard: " : "Failed to load dashboard: "}
            {(overview.error as Error).message}
          </p>
        ) : (
          <>
            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-teal-200 bg-teal-50/90 p-4 dark:border-teal-900 dark:bg-teal-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold text-teal-900 dark:text-teal-100">
                    <Bot size={16} />
                    <span>{uiCopy("[I] Tự động hoá Quy trình & AI")}</span>
                  </p>
                  <p className="text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
                    {pureAutomationPct}%
                  </p>
                </div>
                <Bar value={pureAutomationPct} tone="bg-teal-500" />
                <p className="mt-2 text-xs text-teal-800 dark:text-teal-200">
                  {data.processes.completed}/{data.processes.instances} {" "}{uiCopy("quy trình tự động hoàn tất ·")}{" "}
                  {data.ocr.autoFields}/{data.ocr.fields} {" "}{uiCopy("trường OCR tự động")}{" "}
                  <span className="opacity-80">{uiCopy("(không gộp công việc thủ công)")}</span>
                </p>
              </div>

              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/75 p-4 dark:border-indigo-900 dark:bg-indigo-950/35">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                    <CheckCircle2 size={16} />
                    <span>{uiCopy("[H] Tiến độ Công việc & Phê duyệt HITL")}</span>
                  </p>
                  <p className="text-2xl font-bold tabular-nums text-indigo-700 dark:text-indigo-300">
                    {data.tasks.completionPct}%
                  </p>
                </div>
                <Bar value={data.tasks.completionPct} tone="bg-indigo-500" />
                <p className="mt-2 text-xs text-indigo-900 dark:text-indigo-200">
                  {data.tasks.done}/{data.tasks.total} {" "}{uiCopy("công việc hoàn thành ·")}{" "}
                  {data.tasks.doing} {" "}{uiCopy("đang xử lý ·")}{" "}
                  {data.approvals.decided}/{data.approvals.total} {" "}{uiCopy("phê duyệt 4 mắt đã xử lý")}
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat
                icon={CheckCircle2}
                lane="H"
                label={isVi ? uiCopy("Công việc (Thủ công)") : uiCopy("Tasks (Human)")}
                value={`${data.tasks.done}/${data.tasks.total}`}
                sub={`${data.tasks.mine} việc của bạn · ${data.tasks.doing} đang làm`}
                pct={data.automation.taskCompletionPct}
                unitLabel="hoàn thành"
                tone="bg-indigo-500"
              />
              <Stat
                icon={BarChart3}
                lane="P"
                label={isVi ? uiCopy("Quy trình số") : uiCopy("Workflow Runs")}
                value={`${data.processes.completed}/${data.processes.instances}`}
                sub={`${data.processes.running} đang chạy · ${data.projects.total} dự án`}
                pct={data.automation.processCompletionPct}
                unitLabel="chạy xong"
                tone="bg-amber-500"
              />
              <Stat
                icon={FileCheck}
                lane="P"
                label={isVi ? uiCopy("Phê duyệt HITL") : uiCopy("HITL Approvals")}
                value={`${data.approvals.decided}/${data.approvals.total}`}
                sub={`${data.approvals.pending} hồ sơ đang chờ duyệt 4 mắt`}
                pct={data.automation.approvalThroughputPct}
                unitLabel="đã xử lý"
                tone="bg-emerald-500"
              />
              <Stat
                icon={ScanText}
                lane="I"
                label={isVi ? uiCopy("OCR Tự động") : uiCopy("Automated OCR")}
                value={`${data.ocr.autoFields}/${data.ocr.fields}`}
                sub={`${data.ocr.jobs} jobs trích xuất · ${data.inbox.unread} tin chưa đọc`}
                pct={data.automation.ocrAutoPct}
                unitLabel="trích xuất tự động"
                tone="bg-sky-500"
              />
            </div>

            {isEmpty ? (
              <p className="mt-4 rounded-xl border border-dashed border-dx-line p-4 text-sm text-dx-muted">
                {isVi ? "Workspace chưa có dữ liệu. Bấm " : "This workspace has no records yet. Click "}
                <span className="font-semibold">
                  {isVi ? "“Seed dữ liệu mẫu”" : "“Seed sample data”"}
                </span>{" "}
                {isVi
                  ? "để tạo dự án, tasks, wiki và quy trình mẫu cho app này."
                  : "to populate sample projects, tasks, wiki pages and workflows."}
              </p>
            ) : null}

            <div className="mt-4 rounded-2xl border border-dx-line bg-dx-subtle/35 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
                  <GitBranch size={14} className="text-teal-600" />
                  {uiCopy("Đồ thị Vận hành Vòng kín H-P-D-I (Phi tuyến · Điều phối · Phê duyệt · AI Feedback)")}
                </span>
                <span className="text-[11px] text-dx-muted">
                  {uiCopy("Nhấp từng khối để mở đúng phân hệ · Không còn điểm nghẽn Inbox")}
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <div className="relative" style={{ width: 940, height: 272 }}>
                  {/* Column lane headers */}
                  {[
                    { x: 12, w: 186, title: "[H] Con người số", cls: "border-indigo-200/80 bg-indigo-50/70 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200" },
                    { x: 250, w: 188, title: "[P] Quy trình & HITL", cls: "border-amber-200/80 bg-amber-50/70 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" },
                    { x: 490, w: 188, title: "[D] Dữ liệu & Tri thức", cls: "border-teal-200/80 bg-teal-50/70 text-teal-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-200" },
                    { x: 730, w: 196, title: "[I] Trí tuệ & Tự động hoá", cls: "border-violet-200/80 bg-violet-50/70 text-violet-900 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-200" },
                  ].map((col) => (
                    <div
                      key={col.title}
                      style={{ position: "absolute", left: col.x, top: 4, width: col.w, height: 22 }}
                      className={cn("flex items-center justify-center rounded-md border text-[10px] font-bold uppercase tracking-wider", col.cls)}
                    >
                      {col.title}
                    </div>
                  ))}

                  <svg width={940} height={272} className="pointer-events-none absolute inset-0" aria-hidden="true">
                    <defs>
                      <marker id="hpdi-main" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#14b8a6" />
                      </marker>
                      <marker id="hpdi-branch" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#6366f1" />
                      </marker>
                      <marker id="hpdi-loop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f59e0b" />
                      </marker>
                      <marker id="hpdi-ai" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8b5cf6" />
                      </marker>
                    </defs>
                    {[
                      // [H] -> [P]
                      { d: "M 198 63 C 224 63, 224 72, 248 72", kind: "main" },
                      { d: "M 198 129 C 224 129, 224 84, 248 84", kind: "main" },
                      { d: "M 198 195 C 224 195, 224 174, 248 174", kind: "branch", dashed: true },
                      // Forms -> HITL inside [P]
                      { d: "M 344 104 L 344 136", kind: "main" },
                      // Rework loop: HITL -> Forms (within [P])
                      { d: "M 412 138 C 426 124, 426 112, 412 104", kind: "loop", dashed: true },
                      // Rework loop: HITL -> Tasks ([P] -> [H])
                      { d: "M 250 156 C 222 156, 222 76, 200 76", kind: "loop", dashed: true },
                      // [P] -> [D]
                      { d: "M 438 156 C 464 156, 464 74, 488 74", kind: "main" },
                      { d: "M 438 166 C 464 166, 464 134, 488 134", kind: "main" },
                      // [P] -> [I] OCR through middle lane y=116
                      { d: "M 438 78 C 540 120, 628 120, 728 78", kind: "branch" },
                      // [I] OCR -> [D] Reports & Files
                      { d: "M 728 84 C 704 94, 704 132, 680 134", kind: "branch", dashed: true },
                      // [D] Wiki & Reports/Files -> [I] Assistant RAG
                      { d: "M 678 72 C 704 72, 704 156, 728 156", kind: "ai" },
                      { d: "M 678 138 C 704 138, 704 168, 728 168", kind: "ai" },
                      { d: "M 678 188 C 704 188, 704 178, 728 178", kind: "ai" },
                      // Closed-loop AI feedback: [I] Assistant -> [P] HITL & Workflows
                      { d: "M 828 194 C 828 248, 344 248, 344 196", kind: "ai", dashed: true },
                    ].map((edge, i) => {
                      const stroke =
                        edge.kind === "loop"
                          ? "#f59e0b"
                          : edge.kind === "ai"
                            ? "#8b5cf6"
                            : edge.kind === "branch"
                              ? "#6366f1"
                              : "#14b8a6";
                      const marker =
                        edge.kind === "loop"
                          ? "url(#hpdi-loop)"
                          : edge.kind === "ai"
                            ? "url(#hpdi-ai)"
                            : edge.kind === "branch"
                              ? "url(#hpdi-branch)"
                              : "url(#hpdi-main)";
                      return (
                        <path
                          key={i}
                          d={edge.d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={1.75}
                          strokeDasharray={edge.dashed ? "5 3" : undefined}
                          markerEnd={marker}
                          opacity={0.85}
                        />
                      );
                    })}
                    <rect x={486} y={230} width={224} height={20} rx={10} fill="#f5f3ff" stroke="#c4b5fd" />
                    <text x={598} y={244} textAnchor="middle" fontSize={10} fontWeight={700} fill="#6d28d9">
                      {uiCopy("↺ AI gợi ý duyệt & tự động hoá quy trình")}
                    </text>
                  </svg>

                  {[
                    // Col 1: [H]
                    { id: "tasks", title: `Công việc (${data.tasks.done}/${data.tasks.total})`, sub: `${data.tasks.doing} đang làm`, x: 12, y: 38, w: 186, h: 50, section: "tasks", tone: "border-indigo-300 bg-indigo-50/90 dark:border-indigo-800 dark:bg-indigo-950/40" },
                    { id: "projects", title: `Dự án (${data.projects.total})`, sub: "Lịch & Kanban kế hoạch", x: 12, y: 104, w: 186, h: 50, section: "projects", tone: "border-indigo-300 bg-indigo-50/90 dark:border-indigo-800 dark:bg-indigo-950/40" },
                    { id: "inbox", title: `Hộp thư (${data.inbox.unread}/${data.inbox.total})`, sub: "Luồng nhắc việc & trao đổi", x: 12, y: 170, w: 186, h: 50, section: "inbox", tone: "border-sky-300 bg-sky-50/90 dark:border-sky-800 dark:bg-sky-950/40" },
                    // Col 2: [P]
                    { id: "forms", title: `◆ Biểu mẫu & Quy trình`, sub: `${data.processes.instances} phiên chạy (${data.processes.running} đang chạy)`, x: 250, y: 48, w: 188, h: 56, section: "forms", tone: "border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40" },
                    { id: "hitl", title: `◆ Phê duyệt HITL (${data.approvals.pending} chờ)`, sub: "Quy tắc 4 mắt · ↺ Sửa lại", x: 250, y: 138, w: 188, h: 56, section: "forms", tone: "border-emerald-300 bg-emerald-50/90 dark:border-emerald-800 dark:bg-emerald-950/40" },
                    // Col 3: [D]
                    { id: "wiki", title: `Wiki & SOP (${data.knowledge?.wikiPages ?? 0} trang)`, sub: "Chuẩn P.A.R.A · Đồng bộ RAG", x: 490, y: 46, w: 188, h: 52, section: "workspace", tone: "border-teal-300 bg-teal-50/90 dark:border-teal-800 dark:bg-teal-950/40" },
                    { id: "reports", title: "Báo cáo & Thống kê", sub: "BI định kỳ & đánh giá hiệu quả", x: 490, y: 112, w: 188, h: 46, section: "reports", tone: "border-teal-300 bg-teal-50/90 dark:border-teal-800 dark:bg-teal-950/40" },
                    { id: "files", title: `P.A.R.A Drive (${data.knowledge?.files ?? 0} tệp)`, sub: `${data.knowledge?.wormLocked ?? 0} niêm phong WORM`, x: 490, y: 168, w: 188, h: 42, section: "files", tone: "border-cyan-300 bg-cyan-50/90 dark:border-cyan-800 dark:bg-cyan-950/40" },
                    // Col 4: [I]
                    { id: "ocr", title: `OCR Tự động (${data.ocr.jobs} jobs)`, sub: `${data.automation.ocrAutoPct}% trường tự động`, x: 730, y: 48, w: 196, h: 56, section: "ocr", tone: "border-sky-300 bg-sky-50/90 dark:border-sky-800 dark:bg-sky-950/40" },
                    { id: "assistant", title: "Trợ lý AI / RAG", sub: "Hỏi đáp Wiki · Gợi ý quy trình", x: 730, y: 138, w: 196, h: 56, section: "assistant", tone: "border-violet-300 bg-violet-50/90 dark:border-violet-800 dark:bg-violet-950/40" },
                  ].map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      style={{
                        position: "absolute",
                        left: node.x,
                        top: node.y,
                        width: node.w,
                        height: node.h,
                      }}
                      onClick={() => openSection(node.section)}
                      className={cn(
                        "flex cursor-pointer flex-col justify-center rounded-xl border px-3 py-1 text-left shadow-2xs transition hover:ring-2 hover:ring-teal-500",
                        node.tone,
                      )}
                    >
                      <span className="truncate text-[11px] font-bold text-dx-fg">{node.title}</span>
                      <span className="truncate text-[9.5px] text-dx-muted">{node.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
