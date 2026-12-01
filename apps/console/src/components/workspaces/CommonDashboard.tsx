// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Common workspace dashboard: task completion + automation breakdown. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  FileCheck,
  GitBranch,
  Inbox,
  RefreshCw,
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

function Stat({
  icon: Icon,
  label,
  value,
  sub,
  pct,
  tone,
}: {
  icon: typeof Inbox;
  label: string;
  value: string | number;
  sub: string;
  pct: number;
  tone: string;
}) {
  return (
    <div className="rounded-2xl border border-dx-line bg-dx-surface p-4">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-dx-subtle">
          <Icon size={16} className="text-teal-600" />
        </span>
        <p className="text-xs font-semibold uppercase tracking-wider text-dx-muted">
          {label}
        </p>
        <span className="ml-auto text-lg font-bold tabular-nums">{value}</span>
      </div>
      <p className="mt-2 text-xs text-dx-muted">{sub}</p>
      <div className="mt-1 flex items-center justify-between text-xs">
        <span className="font-semibold tabular-nums">{pct}%</span>
        <span className="text-dx-muted">tự động / hoàn thành</span>
      </div>
      <Bar value={pct} tone={tone} />
    </div>
  );
}

export function CommonDashboard({ product }: { product?: string }) {
  const { lang } = useI18n();
  const isVi = lang === "vi";
  const navigate = useNavigate();
  const client = useQueryClient();
  const openSection = (sectionId: string) => {
    const app = product === "sos" ? "sos" : "city";
    void navigate({
      to: "/workspace",
      search: {
        product: app,
        page: `${app}-common-workspace`,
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

  // The overview endpoint may be served by an older Tier-1 build while a
  // console deploy rolls out. Normalise every section so a partial response
  // cannot crash the tasks module with "reading 'total' of undefined".
  const data: OverviewResponse = {
    product: overview.data?.product ?? null,
    tenant: overview.data?.tenant ?? "",
    tasks: {
      total: 0, todo: 0, doing: 0, done: 0, mine: 0, completionPct: 0,
      ...overview.data?.tasks,
    },
    projects: { total: 0, ...overview.data?.projects },
    processes: {
      instances: 0, running: 0, completed: 0, completionPct: 0,
      ...overview.data?.processes,
    },
    approvals: {
      total: 0, pending: 0, decided: 0, throughputPct: 0,
      ...overview.data?.approvals,
    },
    ocr: {
      jobs: 0, fields: 0, autoFields: 0, autoPct: 0,
      ...overview.data?.ocr,
    },
    inbox: { total: 0, unread: 0, ...overview.data?.inbox },
    automation: {
      taskCompletionPct: 0, processCompletionPct: 0, approvalThroughputPct: 0,
      ocrAutoPct: 0, overallPct: 0, ...overview.data?.automation,
    },
  };
  const isEmpty =
    !overview.isLoading &&
    !overview.isError &&
    data.tasks.total === 0 &&
    data.projects.total === 0;

  return (
    <section aria-label="Common workspace dashboard" className="space-y-4">
      <Card className="overflow-hidden p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[.16em] text-teal-600">
              <Sparkles size={12} />
              Common workspace · Dashboard
            </p>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight">
              {isVi ? "Hiệu quả & tự động hoá" : "Efficiency & automation"}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-dx-muted">
              {isVi
                ? "Tỉ lệ hoàn thành tasks, tiến độ quy trình, phê duyệt và OCR tự động — tính theo thời gian thực trên app "
                : "Task completion rate, workflow progress, HITL approvals and automated OCR — calculated in real time on "}
              <span className="font-mono">{product || "city"}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              disabled={overview.isFetching}
              onClick={() => void overview.refetch()}
              aria-label="Refresh dashboard"
            >
              <RefreshCw
                size={14}
                className={overview.isFetching ? "animate-spin" : ""}
              />
              {isVi ? "Làm mới" : "Refresh"}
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
            <div className="mt-4 rounded-2xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-900 dark:bg-teal-950/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-teal-900 dark:text-teal-100">
                  <Bot size={16} />
                  {isVi ? "Tỉ lệ tự động hoá chung" : "Overall automation rate"}
                </p>
                <p className="text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-300">
                  {data?.automation.overallPct ?? 0}%
                </p>
              </div>
              <Bar
                value={data?.automation.overallPct ?? 0}
                tone="bg-teal-500"
              />
              <p className="mt-2 text-xs text-teal-800 dark:text-teal-200">
                {data?.tasks.done ?? 0}/{data?.tasks.total ?? 0}{" "}
                {isVi ? "tasks xong" : "tasks done"} ·{" "}
                {data?.processes.completed ?? 0}/
                {data?.processes.instances ?? 0}{" "}
                {isVi ? "quy trình hoàn thành" : "processes completed"} ·{" "}
                {data?.approvals.decided ?? 0}/{data?.approvals.total ?? 0}{" "}
                {isVi ? "phê duyệt đã xử lý" : "approvals decided"} ·{" "}
                {data?.ocr.autoFields ?? 0}/{data?.ocr.fields ?? 0}{" "}
                {isVi ? "trường OCR tự động" : "OCR fields automated"}
              </p>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat
                icon={CheckCircle2}
                label={isVi ? "Công việc" : "Tasks"}
                value={`${data?.tasks.done ?? 0}/${data?.tasks.total ?? 0}`}
                sub={
                  isVi
                    ? `${data?.tasks.mine ?? 0} việc của bạn · ${data?.tasks.doing ?? 0} đang làm`
                    : `${data?.tasks.mine ?? 0} yours · ${data?.tasks.doing ?? 0} in progress`
                }
                pct={data?.automation.taskCompletionPct ?? 0}
                tone="bg-indigo-500"
              />
              <Stat
                icon={BarChart3}
                label={isVi ? "Quy trình" : "Processes"}
                value={`${data?.processes.completed ?? 0}/${data?.processes.instances ?? 0}`}
                sub={
                  isVi
                    ? `${data?.processes.running ?? 0} đang chạy · ${data?.projects.total ?? 0} dự án`
                    : `${data?.processes.running ?? 0} running · ${data?.projects.total ?? 0} projects`
                }
                pct={data?.automation.processCompletionPct ?? 0}
                tone="bg-amber-500"
              />
              <Stat
                icon={FileCheck}
                label={isVi ? "Phê duyệt" : "Approvals"}
                value={`${data?.approvals.decided ?? 0}/${data?.approvals.total ?? 0}`}
                sub={
                  isVi
                    ? `${data?.approvals.pending ?? 0} đang chờ duyệt`
                    : `${data?.approvals.pending ?? 0} pending review`
                }
                pct={data?.automation.approvalThroughputPct ?? 0}
                tone="bg-emerald-500"
              />
              <Stat
                icon={Inbox}
                label={isVi ? "OCR tự động" : "Automated OCR"}
                value={`${data?.ocr.autoFields ?? 0}/${data?.ocr.fields ?? 0}`}
                sub={
                  isVi
                    ? `${data?.ocr.jobs ?? 0} jobs · ${data?.inbox.unread ?? 0} inbox chưa đọc`
                    : `${data?.ocr.jobs ?? 0} jobs · ${data?.inbox.unread ?? 0} unread inbox`
                }
                pct={data?.automation.ocrAutoPct ?? 0}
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
                  {isVi
                    ? "Đồ thị Luồng Công Việc & Phê Duyệt Nội Bộ (H-P-D-I)"
                    : "Internal Work & Approval Graph (H-P-D-I)"}
                </span>
                <span className="text-[11px] text-dx-muted">
                  {isVi ? "Nhấp vào khối để mở phân hệ tương ứng" : "Click a node to open its module"}
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <div className="relative" style={{ width: 920, height: 220 }}>
                  <svg width={920} height={220} className="pointer-events-none absolute inset-0" aria-hidden="true">
                    <defs>
                      <marker id="hpdi-main" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#14b8a6" />
                      </marker>
                      <marker id="hpdi-loop" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f59e0b" />
                      </marker>
                    </defs>
                    {[
                      { d: "M 164 110 C 185 110, 195 110, 214 110", loop: false },
                      { d: "M 366 110 C 392 110, 392 38, 424 38", loop: false },
                      { d: "M 366 110 C 395 110, 395 86, 424 86", loop: false },
                      { d: "M 366 110 C 395 110, 395 134, 424 134", loop: false },
                      { d: "M 366 110 C 392 110, 392 182, 424 182", loop: false },
                      { d: "M 578 38 C 610 38, 610 110, 640 110", loop: false },
                      { d: "M 578 86 C 610 86, 610 110, 640 110", loop: false },
                      { d: "M 578 134 C 610 134, 610 110, 640 110", loop: false },
                      { d: "M 578 182 C 610 182, 610 110, 640 110", loop: false },
                      { d: "M 792 110 C 810 110, 816 110, 826 110", loop: false },
                      { d: "M 716 138 C 716 205, 502 205, 502 108", loop: true },
                    ].map((edge, i) => (
                      <path
                        key={i}
                        d={edge.d}
                        fill="none"
                        stroke={edge.loop ? "#f59e0b" : "#14b8a6"}
                        strokeWidth={1.8}
                        strokeDasharray={edge.loop ? "5 3" : undefined}
                        markerEnd={edge.loop ? "url(#hpdi-loop)" : "url(#hpdi-main)"}
                        opacity={0.85}
                      />
                    ))}
                  </svg>
                  {[
                    { id: "inbox", title: `[H] Inbox (${data.inbox.unread}/${data.inbox.total})`, sub: isVi ? "Tiếp nhận đầu việc" : "Intake", x: 12, y: 84, w: 152, h: 52, section: "inbox", tone: "border-sky-300 bg-sky-50/90 dark:border-sky-800 dark:bg-sky-950/40" },
                    { id: "triage", title: "◆ Điều phối & AI", sub: isVi ? "Rẽ nhánh song song" : "Branch", x: 216, y: 84, w: 150, h: 52, section: undefined, tone: "border-violet-300 bg-violet-50/90 dark:border-violet-800 dark:bg-violet-950/40" },
                    { id: "tasks", title: `[H] Tasks (${data.tasks.done}/${data.tasks.total})`, sub: `${data.tasks.doing} đang làm`, x: 426, y: 12, w: 152, h: 42, section: "tasks", tone: "border-indigo-300 bg-indigo-50/90 dark:border-indigo-800 dark:bg-indigo-950/40" },
                    { id: "projects", title: `[P] Dự án (${data.projects.total})`, sub: "Kanban & Lịch", x: 426, y: 62, w: 152, h: 42, section: "projects", tone: "border-teal-300 bg-teal-50/90 dark:border-teal-800 dark:bg-teal-950/40" },
                    { id: "approvals", title: `[P] HITL (${data.approvals.pending} chờ)`, sub: "Quy tắc 4 mắt", x: 426, y: 112, w: 152, h: 42, section: "approvals", tone: "border-amber-300 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40" },
                    { id: "ocr", title: `[I] OCR (${data.ocr.jobs} jobs)`, sub: `${data.automation.ocrAutoPct}% tự động`, x: 426, y: 162, w: 152, h: 42, section: "ocr", tone: "border-sky-300 bg-sky-50/90 dark:border-sky-800 dark:bg-sky-950/40" },
                    { id: "gate", title: "◆ Nghiệm thu", sub: "↺ Sửa lại nếu chưa đạt", x: 642, y: 84, w: 150, h: 52, section: "approvals", tone: "border-violet-300 bg-violet-50/90 dark:border-violet-800 dark:bg-violet-950/40" },
                    { id: "done", title: `[D] Hoàn tất`, sub: `${data.automation.overallPct}% tự động`, x: 828, y: 84, w: 86, h: 52, section: undefined, tone: "border-emerald-300 bg-emerald-50/90 dark:border-emerald-800 dark:bg-emerald-950/40" },
                  ].map((node) => {
                    const cls = cn(
                      "flex flex-col justify-center rounded-xl border px-2.5 py-1 text-left shadow-2xs transition",
                      node.tone,
                      node.section ? "cursor-pointer hover:ring-2 hover:ring-teal-400" : "",
                    );
                    const style: React.CSSProperties = {
                      position: "absolute",
                      left: node.x,
                      top: node.y,
                      width: node.w,
                      height: node.h,
                    };
                    return node.section ? (
                      <button key={node.id} type="button" style={style} onClick={() => openSection(node.section!)} className={cls}>
                        <span className="truncate text-[11px] font-bold text-dx-fg">{node.title}</span>
                        <span className="truncate text-[9px] text-dx-muted">{node.sub}</span>
                      </button>
                    ) : (
                      <div key={node.id} style={style} className={cls}>
                        <span className="truncate text-[11px] font-bold text-dx-fg">{node.title}</span>
                        <span className="truncate text-[9px] text-dx-muted">{node.sub}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
