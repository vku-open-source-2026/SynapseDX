// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { useContext } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  WorkspaceActionProvider,
  WorkspaceActions,
} from "../src/components/workspaces/WorkspaceActions";
import type { RuntimeWidget } from "../src/lib/workspaces";

const api = vi.hoisted(() => ({
  fetchWidgetData: vi.fn(async () => ({ rows: [], total: 0, columns: [] })),
  fetchReferenceOptions: vi.fn(),
  uploadWidgetFile: vi.fn(),
  downloadWidgetFile: vi.fn(),
  executeFormWidget: vi.fn(),
}));

vi.mock("../src/lib/workspacesApi", () => api);

function QueryButton() {
  const actions = useContext(WorkspaceActions);
  return (
    <button
      type="button"
      onClick={() =>
        void actions?.run(
          "read-map",
          {
            limit: 50,
            offset: 0,
            bbox: "108,16,109,17",
            mine: 1,
            category: "private",
          },
          { silent: true },
        )
      }
    >
      Run map query
    </button>
  );
}

const widgets: RuntimeWidget[] = [
  {
    id: "map",
    type: "map",
    title: "Locations",
    resource: "assets",
    columns: ["name"],
    onLoad: "read-map",
  },
  {
    id: "read-map",
    type: "action",
    title: "Read locations",
    operation: {
      kind: "query",
      target: "map",
      source: "assets",
      mappings: [
        { field: "limit", source: "event", value: "limit" },
        { field: "offset", source: "event", value: "offset" },
        { field: "search", source: "event", value: "search" },
      ],
      javascript: "",
      inputs: [],
      actions: [],
    },
  },
] as RuntimeWidget[];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("workspace query transport", () => {
  it("passes bbox separately without forwarding undeclared custom filters", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <WorkspaceActionProvider
          installedId="plugin-1"
          widgets={widgets}
          cacheScope="test"
          product="city"
          openForm={() => {}}
        >
          <QueryButton />
        </WorkspaceActionProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Run map query" }));
    await waitFor(() =>
      expect(api.fetchWidgetData).toHaveBeenCalledWith(
        "plugin-1",
        widgets[0],
        { limit: 50, offset: 0, bbox: "108,16,109,17" },
        "read-map",
      ),
    );
    client.clear();
  });
});
