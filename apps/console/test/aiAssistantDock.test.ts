// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import {
  buildDeclaredAssistantValues,
  buildLivePageContextAnswer,
  buildParaCatalogSummary,
  paraCatalogSummaryLanguage,
  parseAssistantReceipt,
} from "../src/components/workspaces/AiAssistantDock";
import { buildQueryParamsForAction } from "../src/lib/studioActionRuntime";
import type { RuntimeWidget } from "../src/lib/workspaces";

describe("AiAssistantDock & Studio action payload filtering", () => {
  it("strips undeclared context fields like page/record/resource when assistant action only declares question", () => {
    const form: RuntimeWidget = {
      id: "assistant-query",
      type: "form",
      title: "Hỏi trợ lý AI",
      width: "full",
      action: "execute",
      resource: "commonAssistant",
      canSubmit: true,
      onSubmit: "act-assistant-query-submit",
      fields: [
        { name: "question", type: "textarea", label: "Câu hỏi", required: true },
      ],
    };
    const action: RuntimeWidget = {
      id: "act-assistant-query-submit",
      type: "action",
      title: "Submit Hỏi trợ lý AI",
      width: "full",
      operation: {
        kind: "execute",
        target: "assistant-query",
        inputs: [],
        actions: [],
        javascript: "",
        mappings: [
          {
            field: "question",
            source: "event",
            value: "values.question",
            required: true,
          },
        ],
      },
    };

    const values = buildDeclaredAssistantValues(form, action, {
      question: "hello",
      page: "city-asset-registry",
      record: "rec-1",
      resource: "assets",
      role: "Admin",
    });

    expect(values).toEqual({ question: "hello" });
  });

  it("keeps optional context fields when both the form and action declare them", () => {
    const form: RuntimeWidget = {
      id: "assistant-query",
      type: "form",
      title: "Ask",
      width: "full",
      action: "execute",
      resource: "commonAssistant",
      canSubmit: true,
      fields: [
        { name: "question", type: "textarea", label: "Question", required: true },
        { name: "page", type: "text", label: "Page" },
      ],
    };
    const action: RuntimeWidget = {
      id: "act-assistant",
      type: "action",
      title: "Submit",
      width: "full",
      operation: {
        kind: "execute",
        target: "assistant-query",
        inputs: [],
        actions: [],
        javascript: "",
        mappings: [
          { field: "question", source: "event", value: "values.question", required: true },
          { field: "page", source: "event", value: "values.page" },
        ],
      },
    };

    const values = buildDeclaredAssistantValues(form, action, {
      question: "Tóm tắt",
      page: "city-asset-registry",
      record: "rec-9",
    });

    expect(values).toEqual({
      question: "Tóm tắt",
      page: "city-asset-registry",
    });
  });

  it("parses commonAssistant RAG receipts including citation token and sourceId", () => {
    const parsed = parseAssistantReceipt({
      completed: true,
      result: {
        answer: "Sự cố ở đường Hùng Vương [1].",
        citations: [
          {
            citation: "ocr:job-42#0",
            index: 1,
            title: "[OCR] Sụt lún Hùng Vương",
            sourceId: "job-42",
          },
        ],
      },
    });

    expect(parsed.text).toBe("Sự cố ở đường Hùng Vương [1].");
    expect(parsed.citations).toEqual([
      {
        dataset: "ocr",
        resource: "ocr",
        id: "job-42",
        title: "[OCR] Sụt lún Hùng Vương",
      },
    ]);
  });

  it("filters programmatic query params and preserves literal mappings", () => {
    const widgets: RuntimeWidget[] = [
      {
        id: "act-load",
        type: "action",
        title: "Load",
        width: "full",
        operation: {
          kind: "query",
          target: "tbl",
          source: "events",
          inputs: [],
          actions: [],
          javascript: "",
          mappings: [
            { field: "limit", source: "literal", value: "10" },
            { field: "search", source: "event", value: "search" },
          ],
        },
      },
    ];

    expect(
      buildQueryParamsForAction(widgets, "act-load", {
        limit: 60,
        offset: 0,
        search: "bao",
      }),
    ).toEqual({
      limit: 10,
      search: "bao",
    });
  });

  it("summarizes loaded page widgets and next actions without calling RAG, and returns null for domain questions", () => {
    const pageWidgets: RuntimeWidget[] = [
      {
        id: "eop-create",
        type: "form",
        title: "Create an EOP plan",
        width: "full",
        action: "create",
        resource: "eops",
        canSubmit: true,
      },
      {
        id: "assistant-query",
        type: "form",
        title: "Ask",
        width: "full",
        action: "execute",
        resource: "commonAssistant",
        canSubmit: true,
      },
    ];
    const summary = buildLivePageContextAnswer("Summarize this page", {
      lang: "en",
      pageSlug: "sos-eop-console",
      pageTitle: "Emergency EOP console",
      role: "Admin",
      activeSosEvent: { id: "ev-1", label: "Storm Response Hue" },
      widgets: pageWidgets,
      widgetSnapshots: [
        {
          widgetId: "eops-table",
          title: "EOP plans",
          type: "table",
          resource: "eops",
          total: 2,
          rows: [
            { id: "eop-1", title: "Kịch bản ứng trực số 1", status: "draft" },
            { id: "eop-2", title: "Kịch bản sơ tán bờ sông", status: "approved" },
          ],
        },
      ],
    });
    expect(summary).not.toBeNull();
    expect(summary!.text).toContain("Emergency EOP console (sos-eop-console)");
    expect(summary!.text).toContain("Storm Response Hue");
    expect(summary!.text).toContain("EOP plans (table): 2 total");
    expect(summary!.text).toContain("draft: 1, approved: 1");
    expect(summary!.text).toContain("Create an EOP plan");
    expect(summary!.citations?.[0]?.id).toBe("eop-1");

    const next = buildLivePageContextAnswer("What should I do next?", {
      lang: "en",
      pageSlug: "sos-eop-console",
      role: "Admin",
      widgets: pageWidgets,
      widgetSnapshots: [
        {
          widgetId: "eops-table",
          title: "EOP plans",
          type: "table",
          resource: "eops",
          total: 2,
          rows: [{ id: "eop-1", title: "Kịch bản ứng trực", status: "draft" }],
        },
      ],
    });
    expect(next?.text).toContain("1/1 loaded record(s) require attention");
    expect(next?.text).toContain("Create an EOP plan");

    expect(
      buildLivePageContextAnswer("summary this page", {
        lang: "en",
        pageSlug: "sos-eop-console",
        pageTitle: "Emergency EOP console",
        role: "Admin",
        widgets: pageWidgets,
        widgetSnapshots: [],
      })?.text,
    ).toContain("Emergency EOP console (sos-eop-console)");

    expect(
      buildLivePageContextAnswer("Latest KTTV hazard warnings?", {
        lang: "en",
        pageSlug: "sos-eop-console",
        widgets: pageWidgets,
        widgetSnapshots: [],
      }),
    ).toBeNull();
  });
});

describe("PARA catalog questions in the workspace assistant", () => {
  it("recognizes catalog overviews in the language of the question", () => {
    expect(paraCatalogSummaryLanguage("tóm tắt kho tài liệu para")).toBe("vi");
    expect(paraCatalogSummaryLanguage("TOM TAT KHO TAI LIEU P.A.R.A.!")).toBe("vi");
    expect(paraCatalogSummaryLanguage("Summarize the PARA document library")).toBe("en");
    expect(paraCatalogSummaryLanguage("Tóm tắt tài liệu diễn tập trong kho PARA")).toBeNull();
    expect(paraCatalogSummaryLanguage("Summarize this page")).toBeNull();
  });

  it("uses the full visible count and links the sampled documents to SOS PARA", () => {
    const summary = buildParaCatalogSummary({
      total: 23,
      byKind: { file: 15, wiki: 8 },
      items: [{ id: "doc-1", kind: "wiki", title: "Quy trình cứu trợ", paraNodeId: "res:library" }],
    }, "sos", "vi");
    expect(summary.text).toContain("23 mục");
    expect(summary.text).toContain("15 tệp, 8 trang wiki");
    expect(summary.citations).toEqual([{
      title: "Quy trình cứu trợ",
      href: "/workspace?product=sos&section=drive&folder=res%3Alibrary&asset=wiki%3Adoc-1",
    }]);
    const empty = buildParaCatalogSummary({ total: 0, byKind: {}, items: [] }, "sos", "en");
    expect(empty.text).toContain("no items you can access");
    expect(empty.citations?.[0]?.href).toBe("/workspace?product=sos&section=drive");
  });
});
