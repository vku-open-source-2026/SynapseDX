// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import {
  getFilterTabsForResource,
  incidentQueueRank,
  inferResourceFromDatasetId,
  isReviewFormWidget,
  matchesFilterTab,
  resolveTicketFlow,
} from "../src/components/workspaces/TicketWorkflowTracker";
import {
  buildCommentSubmitValues,
  formatHistoryFieldName,
  formatHistoryFieldValue,
} from "../src/components/workspaces/TicketActivityTimeline";
import { parseWorkflowBlock } from "../src/components/workspaces/CollectionViews";
import { getProcessTopology } from "../src/components/workspaces/WorkflowProcessGraph";

describe("TicketWorkflowTracker", () => {
  it("classifies newly reported unverified incidents at stage 1/6 with AI triage", () => {
    const flow = resolveTicketFlow("incidents", {
      id: "inc-1",
      status: "reported",
      ai_verification_status: "suggested_reject",
      ai_suggested_action: "reject",
      ai_confidence_score: 0.91,
      ai_verification_reason: "Spam links",
      reported_at: "2026-11-29T01:00:00Z",
    });
    expect(flow.supported).toBe(true);
    expect(flow.isUnverified).toBe(true);
    expect(flow.isRejected).toBe(false);
    expect(flow.currentIndex).toBe(0);
    expect(flow.currentStep?.key).toBe("unverified");
    expect(flow.aiTriage?.suggestedAction).toBe("reject");
    expect(flow.recommendedFormKeywords[0]).toBe("reject");
  });

  it("advances verified/acknowledged incidents to stage 2/6 and rejected to terminal branch", () => {
    const ack = resolveTicketFlow("incidents", {
      id: "inc-2",
      status: "reported",
      ai_verification_status: "verified",
    });
    expect(ack.isUnverified).toBe(false);
    expect(ack.currentIndex).toBe(1);
    expect(ack.currentStep?.key).toBe("acknowledged");

    const rejected = resolveTicketFlow("incidents", {
      id: "inc-3",
      status: "rejected",
      resolution_type: "not_an_issue",
    });
    expect(rejected.isRejected).toBe(true);
    expect(rejected.isTerminal).toBe(true);
  });

  it("supports maintenance, commonTasks, and commonApprovals stage resolution", () => {
    const maint = resolveTicketFlow("maintenance", {
      id: "m-1",
      status: "in_progress",
      assigned_to: "tech-1",
    });
    expect(maint.currentStep?.key).toBe("in_progress");
    expect(maint.currentIndex).toBe(2);

    const task = resolveTicketFlow("commonTasks", {
      id: "t-1",
      status: "doing",
    });
    expect(task.totalSteps).toBe(3);
    expect(task.currentIndex).toBe(1);

    const approval = resolveTicketFlow("commonApprovals", {
      id: "a-1",
      status: "pending",
    });
    expect(approval.totalSteps).toBe(4);
    expect(approval.currentStep?.key).toBe("pending");
  });

  it("filters incident rows accurately across unverified and AI suggestion lanes", () => {
    const tabs = getFilterTabsForResource("incidents");
    expect(tabs[0]?.key).toBe("unverified");
    expect(tabs.some((tab) => tab.key === "ai_reject")).toBe(true);

    const spamCandidate = {
      id: "inc-spam",
      status: "reported",
      ai_verification_status: "suggested_reject",
      ai_suggested_action: "reject",
    };
    expect(matchesFilterTab("incidents", spamCandidate, "unverified")).toBe(true);
    expect(matchesFilterTab("incidents", spamCandidate, "ai_reject")).toBe(true);
    expect(matchesFilterTab("incidents", spamCandidate, "ai_approve")).toBe(false);

    const rank = (row: Record<string, unknown>) => incidentQueueRank(row);
    expect(
      rank({ id: "new", status: "reported", ai_verification_status: "pending" }),
    ).toBeLessThan(rank({ id: "ack", status: "acknowledged" }));
    expect(rank({ id: "ack", status: "acknowledged" })).toBeLessThan(
      rank({ id: "work", status: "investigating" }),
    );
    expect(rank({ id: "work", status: "investigating" })).toBeLessThan(
      rank({ id: "done", status: "resolved" }),
    );
    expect(rank({ id: "done", status: "resolved" })).toBeLessThan(
      rank({ id: "spam", status: "rejected" }),
    );
  });

  it("identifies review/decision form widgets for Decision Model pre-review", () => {
    expect(
      isReviewFormWidget({
        id: "incident-verify",
        title: "Verify a resolution",
        workflowRef: { name: "city-incident-verify" },
      }),
    ).toBe(true);
    expect(
      isReviewFormWidget({
        id: "budget-decision",
        title: "Decide a budget",
      }),
    ).toBe(true);
    expect(
      isReviewFormWidget({
        id: "incident-create",
        title: "Report an incident",
      }),
    ).toBe(false);
  });

  it("supports alerts, budgets, dispatch, events, and generic status fallback", () => {
    const alertFlow = resolveTicketFlow("alerts", { id: "a-1", status: "investigating" });
    expect(alertFlow.supported).toBe(true);
    expect(alertFlow.currentIndex).toBe(2);

    const budgetFlow = resolveTicketFlow("budgets", { id: "b-1", status: "disbursed" });
    expect(budgetFlow.supported).toBe(true);
    expect(budgetFlow.currentIndex).toBe(3);

    const dispatchFlow = resolveTicketFlow("dispatch", { id: "d-1", status: "en_route" });
    expect(dispatchFlow.supported).toBe(true);
    expect(dispatchFlow.currentIndex).toBe(2);

    const eventFlow = resolveTicketFlow("events", { id: "e-1", status: "contained" });
    expect(eventFlow.supported).toBe(true);
    expect(eventFlow.currentIndex).toBe(2);

    const genericFlow = resolveTicketFlow("custom_tickets", { id: "x-1", status: "in_progress" });
    expect(genericFlow.supported).toBe(true);
    expect(genericFlow.currentIndex).toBe(1);
    expect(genericFlow.totalSteps).toBe(3);

    expect(inferResourceFromDatasetId("city-incidents")).toBe("incidents");
    expect(inferResourceFromDatasetId("city-maintenance-orders")).toBe("maintenance");
    expect(inferResourceFromDatasetId("sos-dispatch-orders")).toBe("dispatch");
    expect(inferResourceFromDatasetId("sos-emergency-events")).toBe("events");
  });

  it("parses visual wiki workflow diagram blocks cleanly", () => {
    const parsed = parseWorkflowBlock(`
title: Quy trình Sự cố Đô thị
subtitle: 6 bước chuẩn + Decision Engine
steps:
- Chưa kiểm tra | amber | Tiếp nhận báo cáo ban đầu
- Decision Engine | violet | Chấm điểm spam tự động
- Đã đóng | emerald | Hoàn tất hồ sơ
branch: Đã từ chối | rose | Tin spam hoặc không hợp lệ
`);
    expect(parsed.title).toBe("Quy trình Sự cố Đô thị");
    expect(parsed.subtitle).toBe("6 bước chuẩn + Decision Engine");
    expect(parsed.steps).toHaveLength(3);
    expect(parsed.steps[1]).toEqual({
      label: "Decision Engine",
      color: "violet",
      description: "Chấm điểm spam tự động",
    });
    expect(parsed.branch?.color).toBe("rose");
    expect(parsed.branch?.label).toBe("Đã từ chối");
  });

  it("resolves commonPages (Wiki) lifecycle stages and non-linear topology", () => {
    const draft = resolveTicketFlow("commonPages", { id: "p-1", title: "SOP" });
    expect(draft.supported).toBe(true);
    expect(draft.currentStep?.key).toBe("draft");

    const rev = resolveTicketFlow("commonPages", {
      id: "p-2",
      status: "needs_revision",
    });
    expect(rev.isRejected).toBe(true);
    expect(rev.currentStep?.key).toBe("in_review");

    const pub = resolveTicketFlow("commonPages", {
      id: "p-3",
      tags: ["sop", "published"],
    });
    expect(pub.currentStep?.key).toBe("published");

    const arch = resolveTicketFlow("commonPages", {
      id: "p-4",
      folder: "archive",
    });
    expect(arch.currentStep?.key).toBe("archived");
    expect(arch.isTerminal).toBe(true);

    const topo = getProcessTopology("commonPages");
    expect(topo?.nodes.some((n) => n.id === "rag_indexed")).toBe(true);
    expect(topo?.edges.some((e) => e.kind === "loop")).toBe(true);

    const nonlinear = parseWorkflowBlock(`
title: SOP Ứng phó Bão
steps:
- Khởi tạo | amber | Nhập cảnh báo
- Thẩm định | violet | Kiểm tra 4 mắt
- Ban hành | emerald | Công bố toàn hệ thống
branch: Từ chối | rose | Tin chưa xác thực
parallel: Điều phối đội | indigo | Kích hoạt đội ứng trực
loop: Thẩm định -> Khởi tạo | Chỉnh sửa ↺
`);
    expect(nonlinear.parallels).toHaveLength(1);
    expect(nonlinear.loops).toEqual([
      { from: "Thẩm định", to: "Khởi tạo", label: "Chỉnh sửa ↺" },
    ]);
  });

  it("keeps tickets flexible with edit/re-assign keywords and formats immutable history diffs", () => {
    const resolvedFlow = resolveTicketFlow("incidents", { id: "inc-res", status: "resolved" });
    expect(resolvedFlow.currentIndex).toBe(4);
    expect(resolvedFlow.recommendedFormKeywords).toEqual(["verify", "close", "assign", "edit"]);

    const closedFlow = resolveTicketFlow("incidents", { id: "inc-cls", status: "closed" });
    expect(closedFlow.currentIndex).toBe(5);
    expect(closedFlow.recommendedFormKeywords).toContain("edit");

    const maintAssigned = resolveTicketFlow("maintenance", { id: "m-2", status: "assigned", assigned_to: "tech-1" });
    expect(maintAssigned.recommendedFormKeywords).toEqual(["start", "assign", "complete", "edit", "note"]);

    expect(formatHistoryFieldName("assigned_to")).toBe("Người phụ trách");
    expect(formatHistoryFieldValue("status", "investigating")).toBe("Đang xử lý");
    expect(formatHistoryFieldValue("severity", "critical")).toBe("Khẩn cấp");
    expect(formatHistoryFieldValue("assigned_to", "")).toBe("Trống");

    expect(
      buildCommentSubmitValues(
        [
          { name: "work_order_id", type: "text" },
          { name: "comment", type: "textarea" },
          { name: "is_internal", type: "select" },
        ],
        "wo-1",
        "  Kiểm tra trạm  ",
        false,
      ),
    ).toEqual({
      work_order_id: "wo-1",
      comment: "Kiểm tra trạm",
      is_internal: "false",
    });

    expect(
      buildCommentSubmitValues(
        [
          { name: "incident_id", type: "text" },
          { name: "comment", type: "textarea" },
          { name: "is_internal", type: "checkbox" },
        ],
        "inc-1",
        "Đã kiểm tra",
        true,
      ),
    ).toEqual({
      incident_id: "inc-1",
      comment: "Đã kiểm tra",
      is_internal: true,
    });
  });
});
