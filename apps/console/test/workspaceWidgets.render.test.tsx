// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { MapWidget } from "../src/components/workspaces/MapWidget";
import { RecordTable } from "../src/components/workspaces/RecordTable";
import type { RuntimeWidget } from "../src/lib/workspaces";

const leaflet = vi.hoisted(() => {
  const map = {
    setView: vi.fn(),
    invalidateSize: vi.fn(),
    remove: vi.fn(),
    fitBounds: vi.fn(),
  };
  map.setView.mockReturnValue(map);
  const group = {
    getBounds: vi.fn(() => ({ isValid: () => false })),
    addTo: vi.fn(),
    remove: vi.fn(),
  };
  return {
    map,
    group,
    mapFactory: vi.fn(() => map),
    featureGroup: vi.fn(() => group),
    zoom: vi.fn(() => ({ addTo: vi.fn() })),
  };
});

vi.mock("leaflet", () => ({
  default: {
    map: leaflet.mapFactory,
    control: { zoom: leaflet.zoom },
    featureGroup: leaflet.featureGroup,
    TileLayer: class {},
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("workspace collection controls", () => {
  it("enables Leaflet wheel zoom while retaining the explicit zoom control", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const widget = {
      id: "map",
      type: "map",
      title: "Locations",
      resource: "assets",
      columns: ["name"],
    } as RuntimeWidget;
    render(
      <MapWidget
        widget={widget}
        data={{ rows: [], total: 0, columns: ["name"] }}
        preview
      />,
    );

    expect(leaflet.mapFactory).toHaveBeenCalledWith(expect.any(HTMLElement), {
      scrollWheelZoom: true,
      zoomControl: false,
    });
    expect(leaflet.zoom).toHaveBeenCalledWith({ position: "bottomright" });
  });

  it("gives record tables an independent vertical scroll area and sticky header", () => {
    const widget = {
      id: "records",
      type: "table",
      title: "Records",
      resource: "assets",
      columns: ["name"],
    } as RuntimeWidget;
    const html = renderToStaticMarkup(
      <RecordTable
        widget={widget}
        data={{
          rows: [{ id: "1", name: "First record" }],
          total: 1,
          columns: ["name"],
        }}
      />,
    );

    expect(html).toContain("max-h-[32rem] overflow-auto");
    expect(html).toContain("sticky top-0");
  });
});
