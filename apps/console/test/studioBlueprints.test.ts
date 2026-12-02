// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from "vitest";
import { actionGovernanceErrors } from "../src/lib/studioActions";
import { validatePluginDraft, type WorkspacePlugin } from "../src/lib/workspaces";
import {
  STUDIO_BLUEPRINTS,
  instantiateBlueprint,
} from "../src/pages/admin/workspaces/StudioBlueprints";

describe("StudioBlueprints", () => {
  it("instantiates every business blueprint with valid widgets and zero action governance errors", () => {
    const sampleResources = [
      "incidents",
      "assets",
      "maintenance",
      "events",
      "dispatch",
      "resources",
      "eop",
      "sitrep",
      "hazards",
      "commonTasks",
      "commonApprovals",
      "commonWorkspaces",
      "commonPages",
      "commonOcr",
      "commonAssistant",
    ];
    const sampleArtifacts = [
      {
        id: "city-wf-0001",
        name: "city-workspace-actions",
        slug: "city-workspace-actions",
        workflowId: "wf-city",
        active: true,
        syncState: "ready",
      },
      {
        id: "sos-wf-0001",
        name: "sos-workspace-actions",
        slug: "sos-workspace-actions",
        workflowId: "wf-sos",
        active: true,
        syncState: "ready",
      },
    ];

    for (const bp of STUDIO_BLUEPRINTS) {
      const product = bp.products[0] || "city";
      const result = instantiateBlueprint(
        bp.id,
        [],
        product,
        sampleResources,
        sampleArtifacts as never,
      );
      expect(result, `blueprint ${bp.id} should instantiate`).not.toBeNull();
      expect(result!.insertedIds.length).toBeGreaterThan(0);

      const plugin: WorkspacePlugin = {
        id: "",
        product,
        name: bp.name,
        slug: `test-${bp.id}`,
        audience: "member",
        roles: product === "sos" ? ["coordinator"] : ["admin"],
        widgets: result!.widgets,
        status: "draft",
        version: 1,
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
        installed: false,
      };
      expect(validatePluginDraft(plugin), `validation for ${bp.id}`).toEqual([]);
      expect(
        actionGovernanceErrors(result!.widgets),
        `governance for ${bp.id}`,
      ).toEqual([]);
    }
  });

  it("avoids ID collisions when appending blueprints onto an existing canvas", () => {
    const first = instantiateBlueprint("gis-map-assets", [], "city", ["assets"], []);
    expect(first).not.toBeNull();
    const second = instantiateBlueprint(
      "gis-map-assets",
      first!.widgets,
      "city",
      ["assets"],
      [],
    );
    expect(second).not.toBeNull();
    const ids = second!.widgets.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
