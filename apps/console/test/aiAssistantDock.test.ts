// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import {
  buildDeclaredAssistantValues,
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
});
