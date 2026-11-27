// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DxClient } from "./dxClient";
import { dispatch } from "./tools";

/** Recording stand-in: no network, asserts wiring + arg validation. */
class FakeClient extends DxClient {
  calls: Array<{ method: string; args: unknown[] }> = [];
  result: unknown = { ok: true };
  constructor() {
    super({ baseUrl: "https://synapsedx.sbs", token: "t", timeoutMs: 1000 });
  }
  private rec(method: string, args: unknown[]): unknown {
    this.calls.push({ method, args });
    return this.result;
  }
  override catalog() { return this.rec("catalog", []) as Promise<unknown>; }
  override listPlugins(p: string) { return this.rec("listPlugins", [p]) as Promise<unknown>; }
  override getPlugin(id: string) { return this.rec("getPlugin", [id]) as Promise<unknown>; }
  override createPlugin(i: Record<string, unknown>) { return this.rec("createPlugin", [i]) as Promise<unknown>; }
  override updatePlugin(id: string, i: Record<string, unknown>) { return this.rec("updatePlugin", [id, i]) as Promise<unknown>; }
  override publishPlugin(id: string, v?: number) { return this.rec("publishPlugin", [id, v]) as Promise<unknown>; }
  override unpublishPlugin(id: string, v?: number) { return this.rec("unpublishPlugin", [id, v]) as Promise<unknown>; }
  override installPlugin(id: string, r?: string[]) { return this.rec("installPlugin", [id, r]) as Promise<unknown>; }
  override uninstallPlugin(id: string) { return this.rec("uninstallPlugin", [id]) as Promise<unknown>; }
  override installed() { return this.rec("installed", []) as Promise<unknown>; }
  override exportPlugin(id: string, d?: boolean) { return this.rec("exportPlugin", [id, d]) as Promise<unknown>; }
  override buildPlugin(id: string) { return this.rec("buildPlugin", [id]) as Promise<unknown>; }
  override importPlugin(b: unknown) { return this.rec("importPlugin", [b]) as Promise<unknown>; }
  override workflowArtifacts() { return this.rec("workflowArtifacts", []) as Promise<unknown>; }
  override deletePlugin(id: string, v: number) { return this.rec("deletePlugin", [id, v]) as Promise<unknown>; }
  override duplicatePlugin(id: string, o?: { name?: string; slug?: string }) { return this.rec("duplicatePlugin", [id, o]) as Promise<unknown>; }
  override listRevisions(id: string) { return this.rec("listRevisions", [id]) as Promise<unknown>; }
  override restoreRevision(id: string, v: number) { return this.rec("restoreRevision", [id, v]) as Promise<unknown>; }
  override previewWidgetData(id: string, w: string, q?: Record<string, unknown>) { return this.rec("previewWidgetData", [id, w, q]) as Promise<unknown>; }
  override access() { return this.rec("access", []) as Promise<unknown>; }
  override importPluginsBulk(bundles: unknown[]) { return this.rec("importPluginsBulk", [bundles]) as Promise<unknown>; }
  override provisionPlugin(id: string) { return this.rec("provisionPlugin", [id]) as Promise<unknown>; }
  override listMembers() { return this.rec("listMembers", []) as Promise<unknown>; }
  override setMemberRoles(subject: string, productRoles: Record<string, string[]>) {
    return this.rec("setMemberRoles", [subject, productRoles]) as Promise<unknown>;
  }
  override workflowReadiness() { return this.rec("workflowReadiness", []) as Promise<unknown>; }
  override getWorkflowArtifact(id: string) { return this.rec("getWorkflowArtifact", [id]) as Promise<unknown>; }
  override importWorkflowArtifact(input: Record<string, unknown>) {
    return this.rec("importWorkflowArtifact", [input]) as Promise<unknown>;
  }
  override updateWorkflowArtifact(id: string, input: Record<string, unknown>) {
    return this.rec("updateWorkflowArtifact", [id, input]) as Promise<unknown>;
  }
  override reconcileWorkflowArtifact(id: string, version?: number) {
    return this.rec("reconcileWorkflowArtifact", [id, version]) as Promise<unknown>;
  }
  override exportWorkflowArtifact(id: string) { return this.rec("exportWorkflowArtifact", [id]) as Promise<unknown>; }
  override listWorkflowArtifactVersions(id: string) {
    return this.rec("listWorkflowArtifactVersions", [id]) as Promise<unknown>;
  }
}

describe("dispatch wiring", () => {
  it("routes every read tool", async () => {
    const c = new FakeClient();
    await dispatch(c, "builder_guide", {});
    await dispatch(c, "builder_catalog", {});
    await dispatch(c, "builder_access", {});
    await dispatch(c, "builder_list_plugins", { product: "sos" });
    await dispatch(c, "builder_get_plugin", { id: "p1" });
    await dispatch(c, "builder_installed", {});
    await dispatch(c, "builder_list_members", {});
    await dispatch(c, "builder_workflow_artifacts", {});
    await dispatch(c, "builder_workflow_readiness", {});
    await dispatch(c, "builder_get_workflow_artifact", { id: "wf-1" });
    await dispatch(c, "builder_export_workflow_artifact", { id: "wf-1" });
    await dispatch(c, "builder_workflow_artifact_versions", { id: "wf-1" });
    const names = c.calls.map((call) => call.method);
    // builder_guide answers locally, no client call.
    assert.deepEqual(names, [
      "catalog",
      "access",
      "listPlugins",
      "getPlugin",
      "installed",
      "listMembers",
      "workflowArtifacts",
      "workflowReadiness",
      "getWorkflowArtifact",
      "exportWorkflowArtifact",
      "listWorkflowArtifactVersions",
    ]);
    assert.deepEqual(c.calls[2], { method: "listPlugins", args: ["sos"] });
  });

  it("passes write payloads through", async () => {
    const c = new FakeClient();
    await dispatch(c, "builder_create_plugin", {
      product: "city", name: "N", audience: "member", roles: ["admin"], widgets: [],
    });
    await dispatch(c, "builder_update_plugin", { id: "p1", version: 2, name: "N2" });
    await dispatch(c, "builder_publish", { id: "p1", version: 2 });
    await dispatch(c, "builder_unpublish", { id: "p1" });
    await dispatch(c, "builder_install", { id: "p1", roles: ["admin"] });
    await dispatch(c, "builder_uninstall", { id: "p1" });
    await dispatch(c, "builder_export", { id: "p1", draft: true });
    await dispatch(c, "builder_build", { id: "p1" });
    await dispatch(c, "builder_import", { bundle: { format: "synapsedx-plugin" } });
    await dispatch(c, "builder_delete", { id: "p1", version: 3 });
    await dispatch(c, "builder_duplicate", { id: "p1", name: "Copy" });
    await dispatch(c, "builder_revisions", { id: "p1" });
    await dispatch(c, "builder_restore", { id: "p1", version: 1 });
    await dispatch(c, "builder_preview_data", {
      id: "p1",
      widgetId: "w1",
      limit: 10,
      offset: 20,
      status: "open",
      sortBy: "updatedAt",
      sortDirection: "asc",
      action: "act-q",
    });
    await dispatch(c, "builder_import_bulk", { bundles: [{ format: "synapsedx-plugin" }] });
    await dispatch(c, "builder_provision", { id: "p1" });
    await dispatch(c, "builder_set_member_roles", {
      subject: "user-1",
      productRoles: { city: ["technician"] },
    });
    await dispatch(c, "builder_import_workflow_artifact", {
      bundle: { format: "synapsedx-workflow-artifact" },
    });
    await dispatch(c, "builder_update_workflow_artifact", {
      id: "wf-1",
      version: 2,
      activate: true,
    });
    await dispatch(c, "builder_reconcile_workflow_artifact", { id: "wf-1", version: 3 });
    assert.deepEqual(c.calls[0], {
      method: "createPlugin",
      args: [{ product: "city", name: "N", audience: "member", roles: ["admin"], widgets: [] }],
    });
    assert.deepEqual(c.calls[1], { method: "updatePlugin", args: ["p1", { version: 2, name: "N2" }] });
    assert.deepEqual(c.calls[2], { method: "publishPlugin", args: ["p1", 2] });
    assert.deepEqual(c.calls[3], { method: "unpublishPlugin", args: ["p1", undefined] });
    assert.deepEqual(c.calls[4], { method: "installPlugin", args: ["p1", ["admin"]] });
    assert.deepEqual(c.calls[6], { method: "exportPlugin", args: ["p1", true] });
    assert.deepEqual(c.calls[8], { method: "importPlugin", args: [{ format: "synapsedx-plugin" }] });
    assert.deepEqual(c.calls[9], { method: "deletePlugin", args: ["p1", 3] });
    assert.deepEqual(c.calls[10], { method: "duplicatePlugin", args: ["p1", { name: "Copy" }] });
    assert.deepEqual(c.calls[11], { method: "listRevisions", args: ["p1"] });
    assert.deepEqual(c.calls[12], { method: "restoreRevision", args: ["p1", 1] });
    assert.deepEqual(c.calls[13], {
      method: "previewWidgetData",
      args: ["p1", "w1", { limit: 10, offset: 20, status: "open", sortBy: "updatedAt", sortDirection: "asc", action: "act-q" }],
    });
    assert.deepEqual(c.calls[14], { method: "importPluginsBulk", args: [[{ format: "synapsedx-plugin" }]] });
    assert.deepEqual(c.calls[15], { method: "provisionPlugin", args: ["p1"] });
    assert.deepEqual(c.calls[16], { method: "setMemberRoles", args: ["user-1", { city: ["technician"] }] });
    assert.deepEqual(c.calls[17], { method: "importWorkflowArtifact", args: [{ format: "synapsedx-workflow-artifact" }] });
    assert.deepEqual(c.calls[18], { method: "updateWorkflowArtifact", args: ["wf-1", { version: 2, activate: true }] });
    assert.deepEqual(c.calls[19], { method: "reconcileWorkflowArtifact", args: ["wf-1", 3] });
  });

  it("rejects bad arguments before any network", async () => {
    const c = new FakeClient();
    await assert.rejects(dispatch(c, "builder_list_plugins", {}), /product/);
    await assert.rejects(dispatch(c, "builder_get_plugin", { id: "" }), /id/);
    await assert.rejects(dispatch(c, "builder_create_plugin", { product: "city" }), /name/);
    await assert.rejects(dispatch(c, "builder_create_plugin", {
      product: "city", name: "N", audience: "member", roles: "admin", widgets: [],
    }), /arrays/);
    await assert.rejects(dispatch(c, "builder_update_plugin", { id: "p1" }), /version/);
    await assert.rejects(dispatch(c, "builder_publish", {}), /id/);
    await assert.rejects(dispatch(c, "builder_import", {}), /bundle/);
    await assert.rejects(dispatch(c, "builder_delete", { id: "p1" }), /version/);
    await assert.rejects(dispatch(c, "builder_duplicate", {}), /id/);
    await assert.rejects(dispatch(c, "builder_restore", { id: "p1" }), /version/);
    await assert.rejects(dispatch(c, "builder_preview_data", { id: "p1" }), /widgetId/);
    await assert.rejects(dispatch(c, "builder_import_bulk", { bundles: [] }), /non-empty array/);
    await assert.rejects(dispatch(c, "builder_provision", {}), /id/);
    await assert.rejects(dispatch(c, "builder_set_member_roles", { subject: "u1" }), /productRoles/);
    await assert.rejects(dispatch(c, "builder_import_workflow_artifact", {}), /bundle/);
    await assert.rejects(dispatch(c, "builder_update_workflow_artifact", {}), /id/);
    await assert.rejects(dispatch(c, "builder_reconcile_workflow_artifact", {}), /id/);
    await assert.rejects(dispatch(c, "builder_nonexistent", {}), /Unknown tool/);
    assert.equal(c.calls.length, 0);
  });
});
