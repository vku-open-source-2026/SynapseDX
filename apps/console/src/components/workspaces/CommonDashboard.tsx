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
  Inbox,
  RefreshCw,
  Sparkles,
} from "lucide-react";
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
  const client = useQueryClient();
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
          </>
        )}
      </Card>
    </section>
  );
}
