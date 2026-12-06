// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RuntimeWidgetCard } from "../src/components/workspaces/RuntimeWidgetCard";
import { WorkspaceActions } from "../src/components/workspaces/WorkspaceActions";
import { I18nContext } from "../src/lib/i18n-context";
import { en } from "../src/locales/en";
import { vi as viMessages } from "../src/locales/vi";
import type { RuntimeWidget, WidgetData } from "../src/lib/workspaces";

vi.mock("../src/components/workspaces/SafeWidget", () => ({
  SafeWidget: ({ data, dataError }: { data?: WidgetData; dataError?: string | null }) => (
    <div data-testid="safe-widget">
      {dataError ?? `${data?.rows.length ?? 0} loaded rows`}
    </div>
  ),
}));

vi.mock("../src/components/workspaces/TaskDecisionDesk", () => ({
  TaskDecisionDesk: ({ initialTaskIds, onChanged }: { initialTaskIds?: string[]; onChanged?: () => void }) => (
    <>
      <output>{JSON.stringify(initialTaskIds)}</output>
      <button onClick={onChanged}>Confirm task change</button>
    </>
  ),
}));

const clients: QueryClient[] = [];

function pageWidget(
  type: "table" | "list" | "map" | "kanban" | "timeline" | "chart" = "table",
  resource = "assets",
): RuntimeWidget {
  return {
    id: "records",
    type,
    title: "Records",
    resource,
    columns: ["name"],
    onLoad: "read-records",
  } as RuntimeWidget;
}

function queryAction(widget: RuntimeWidget, includeOffset = true): RuntimeWidget {
  return {
    id: "read-records",
    type: "action",
    title: "Read records",
    operation: {
      kind: "query",
      target: widget.id,
      source: widget.resource,
      mappings: [
        { field: "limit", source: "event", value: "limit" },
        ...(includeOffset
          ? [{ field: "offset" as const, source: "event" as const, value: "offset" }]
          : []),
        { field: "search", source: "event", value: "search" },
      ],
      javascript: "",
      inputs: [],
      actions: [],
    },
  } as RuntimeWidget;
}

function renderCard(
  widget: RuntimeWidget,
  run: (id: string, event?: Record<string, unknown>) => Promise<WidgetData>,
  includeOffset = true,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  render(
    <I18nContext.Provider
      value={{
        lang: "en",
        m: en,
        dicts: { vi: viMessages, en },
        setLang: () => {},
        toggle: () => {},
      }}
    >
    <QueryClientProvider client={client}>
      <WorkspaceActions.Provider
        value={{
          queryKey: () => "records",
          capture: vi.fn(),
          captureData: vi.fn(),
          registerForm: () => () => {},
          run,
        }}
      >
        <RuntimeWidgetCard
          installedId="plugin-1"
          product="city"
          widget={widget}
          widgets={[widget, queryAction(widget, includeOffset)]}
          cacheScope="test"
        />
      </WorkspaceActions.Provider>
    </QueryClientProvider>
    </I18nContext.Provider>,
  );
  return client;
}

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.clearAllMocks();
});

describe("coordination from a published Kanban", () => {
  it("opens the canonical task desk on demand and invalidates the installed page after a change", async () => {
    const run = vi.fn(async () => ({
      rows: [{ id: "task-1" }, { id: "task-1" }, { id: "../foreign" }, { _id: "alias" }],
      total: 4,
      columns: ["name"],
    }));
    const client = renderCard(pageWidget("kanban", "commonTasks"), run);
    const invalidated = vi.spyOn(client, "invalidateQueries");
    await screen.findByText("4 loaded rows");
    const toggle = screen.getByRole("button", { name: "Coordinate tasks" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Confirm task change" })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText('["task-1"]').tagName).toBe("OUTPUT");
    fireEvent.click(screen.getByRole("button", { name: "Confirm task change" }));
    expect(invalidated).toHaveBeenCalledWith({ queryKey: ["workspace-widget", "test", "plugin-1"] });
    expect(invalidated).toHaveBeenCalledWith({ queryKey: ["workspace-record", "test", "plugin-1"] });
    expect(invalidated).toHaveBeenCalledWith({ queryKey: ["workspace-reference", "plugin-1"] });
    expect(invalidated).toHaveBeenCalledWith({ queryKey: ["common-overview", "city"] });
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Confirm task change" })).toBeNull();
  });

  it("keeps coordination hidden on other resources, tables, and boards that opt out", () => {
    const run = vi.fn(async () => ({ rows: [], total: 0, columns: ["name"] }));
    for (const widget of [
      pageWidget("kanban", "assets"),
      pageWidget("table", "commonTasks"),
      { ...pageWidget("kanban", "commonTasks"), taskDecisionEnabled: false },
    ]) {
      renderCard(widget, run);
      expect(screen.queryByRole("button", { name: "Coordinate tasks" })).toBeNull();
      cleanup();
    }
  });
});

describe("RuntimeWidgetCard pagination", () => {
  it("uses returned limit/offset, keeps history and resets after a search", async () => {
    const run = vi.fn(async (_id: string, event: Record<string, unknown> = {}) => {
      const offset = Number(event.offset ?? 0);
      const rows = Array.from(
        { length: offset === 0 ? 10 : 25 },
        (_, index) => ({ id: `${offset + index}`, name: `Record ${offset + index}` }),
      );
      return {
        rows,
        total: 120,
        columns: ["name"],
        limit: 25,
        offset,
      };
    });
    renderCard(pageWidget(), run);

    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    expect(screen.getByText("1–10 of 120")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next", exact: true }));
    expect(await screen.findByText("Page 2 of 5")).toBeTruthy();
    expect(run.mock.calls.at(-1)?.[1]?.offset).toBe(25);

    fireEvent.click(screen.getByRole("button", { name: "Previous", exact: true }));
    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next", exact: true }));
    expect(await screen.findByText("Page 2 of 5")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search Records"), {
      target: { value: "road" },
    });
    await waitFor(
      () => expect(run.mock.calls.at(-1)?.[1]).toMatchObject({ offset: 0, search: "road" }),
      { timeout: 1500 },
    );
    expect(await screen.findByText("Page 1 of 5")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous", exact: true })).toHaveProperty("disabled", true);
  });

  it("keeps disabled controls and a reason visible when offset is not mapped", async () => {
    const run = vi.fn(async () => ({
      rows: [],
      total: 0,
      columns: ["name"],
      limit: 50,
      offset: 0,
    }));
    renderCard(pageWidget("list"), run, false);

    expect(await screen.findByRole("navigation", { name: "Records pagination" })).toBeTruthy();
    expect(screen.getByText("Page 1 of 1")).toBeTruthy();
    expect(screen.getByText("0–0 of 0")).toBeTruthy();
    expect(
      screen.getByText("Pagination unavailable: the bound query does not accept an offset."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous", exact: true })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Next", exact: true })).toHaveProperty("disabled", true);
  });

  it("retains pagination for maps and sends the server-side mine filter for task tables", async () => {
    const run = vi.fn(async () => ({
      rows: [],
      total: 0,
      columns: ["name"],
      limit: 50,
      offset: 0,
    }));
    renderCard(pageWidget("table", "commonTasks"), run);

    fireEvent.click(await screen.findByRole("button", { name: "My tasks" }));
    expect(screen.getByRole("navigation", { name: "Records pagination" })).toBeTruthy();
    await waitFor(() =>
      expect(run.mock.calls.at(-1)?.[1]).toMatchObject({ mine: "1", offset: 0 }),
    );

    cleanup();
    renderCard(pageWidget("map"), run);
    expect(await screen.findByRole("navigation", { name: "Records pagination" })).toBeTruthy();
  });
});
