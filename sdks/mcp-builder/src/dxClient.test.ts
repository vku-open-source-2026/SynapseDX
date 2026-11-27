// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DxClient, DxError } from "./dxClient";

const realFetch = globalThis.fetch;

function stubFetch(handler: (url: string, init: any) => unknown) {
  (globalThis as any).fetch = async (url: string, init: any) => handler(url, init);
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

function client(): DxClient {
  return new DxClient({
    baseUrl: "https://synapsedx.sbs",
    token: "tok",
    timeoutMs: 5000,
  });
}

describe("DxClient", () => {
  beforeEach(() => {
    stubFetch(async () => json({ ok: true }));
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("sends bearer auth, correlation id and parses JSON", async () => {
    let seen: any = null;
    stubFetch(async (url: string, init: any) => {
      seen = { url, init };
      return json({ items: [] });
    });
    const out = await client().catalog();
    assert.deepEqual(out, { items: [] });
    assert.equal(seen.url, "https://synapsedx.sbs/v1/capabilities/workspaces/catalog");
    const headers = new Headers(seen.init.headers);
    assert.equal(headers.get("authorization"), "Bearer tok");
    assert.match(headers.get("x-correlation-id") || "", /^mcp-/);
    assert.equal(headers.get("accept"), "application/json");
  });

  it("supports API-key auth and custom base URL", async () => {
    let seen: any = null;
    stubFetch(async (_url: string, init: any) => {
      seen = init;
      return json({});
    });
    await new DxClient({
      baseUrl: "https://dx.example",
      apiKey: "k",
      timeoutMs: 5000,
    }).installed();
    const headers = new Headers(seen.headers);
    assert.equal(headers.get("x-api-key"), "k");
    assert.equal(headers.get("authorization"), null);
  });

  it("maps error envelopes to DxError with code and status", async () => {
    stubFetch(async () => json({ error: { code: "plugin_not_published", message: "publish first" } }, 409));
    const error = await client().buildPlugin("x").catch((e) => e);
    assert.ok(error instanceof DxError);
    assert.equal(error.status, 409);
    assert.equal(error.code, "plugin_not_published");
  });

  it("handles non-JSON error bodies", async () => {
    stubFetch(async () => new Response("gateway boom", { status: 502 }));
    const error = await client().catalog().catch((e) => e);
    assert.ok(error instanceof DxError);
    assert.equal(error.status, 502);
    assert.match(error.message, /502/);
  });

  it("wraps network failures", async () => {
    stubFetch(async () => { throw new Error("down"); });
    const error = await client().catalog().catch((e) => e);
    assert.ok(error instanceof DxError);
    assert.match(error.message, /network/);
  });

  it("covers every workspace route", async () => {
    const seen: Array<{ method: string; url: string; body?: string }> = [];
    stubFetch(async (url: string, init: any) => {
      seen.push({ method: init.method || "GET", url, body: init.body });
      return json({ ok: true });
    });
    const c = client();
    await c.listPlugins("city");
    await c.getPlugin("p1");
    await c.createPlugin({ product: "city" });
    await c.updatePlugin("p1", { version: 1 });
    await c.publishPlugin("p1");
    await c.publishPlugin("p1", 3);
    await c.unpublishPlugin("p1");
    await c.installPlugin("p1");
    await c.installPlugin("p1", ["admin"]);
    await c.uninstallPlugin("p1");
    await c.installed();
    await c.exportPlugin("p1");
    await c.exportPlugin("p1", true);
    await c.buildPlugin("p1");
    await c.importPlugin({ format: "synapsedx-plugin" });
    await c.workflowArtifacts();
    await c.deletePlugin("p1", 2);
    await c.duplicatePlugin("p1", { name: "Copy" });
    await c.listRevisions("p1");
    await c.restoreRevision("p1", 1);
    await c.previewWidgetData("p1", "w1", {
      limit: 5,
      offset: 10,
      search: "x",
      status: "open",
      sortBy: "createdAt",
      sortDirection: "desc",
      action: "act-load",
    });
    await c.access();
    await c.importPluginsBulk([{ format: "synapsedx-plugin" }]);
    await c.provisionPlugin("p1");
    await c.listMembers();
    await c.setMemberRoles("user-1", { city: ["technician"] });
    await c.workflowReadiness();
    await c.getWorkflowArtifact("wf-1");
    await c.importWorkflowArtifact({ workflowId: "t1-wf", clone: true });
    await c.updateWorkflowArtifact("wf-1", { version: 1, activate: true });
    await c.reconcileWorkflowArtifact("wf-1", 1);
    await c.exportWorkflowArtifact("wf-1");
    await c.listWorkflowArtifactVersions("wf-1");
    const simplified = seen.map((s) => `${s.method} ${s.url.replace("https://synapsedx.sbs", "")}`);
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins?product=city"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins/p1"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins"));
    assert.ok(simplified.includes("PUT /v1/capabilities/workspaces/plugins/p1"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/publish"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/unpublish"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/install"));
    assert.ok(simplified.includes("DELETE /v1/capabilities/workspaces/plugins/p1/install"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/installed"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins/p1/export"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins/p1/export?draft=1"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins/p1/build"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/import"));
    assert.ok(simplified.includes("GET /v1/capabilities/workflow-artifacts"));
    assert.ok(simplified.includes("DELETE /v1/capabilities/workspaces/plugins/p1"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/duplicate"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/plugins/p1/revisions"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/revisions/1/restore"));
    assert.ok(
      simplified.includes(
        "GET /v1/capabilities/workspaces/plugins/p1/preview/widgets/w1/data?limit=5&offset=10&search=x&status=open&sortBy=createdAt&sortDirection=desc&action=act-load",
      ),
    );
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/access"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/import-bulk"));
    assert.ok(simplified.includes("POST /v1/capabilities/workspaces/plugins/p1/provision"));
    assert.ok(simplified.includes("GET /v1/capabilities/workspaces/members"));
    assert.ok(simplified.includes("PUT /v1/capabilities/workspaces/members/user-1"));
    assert.ok(simplified.includes("GET /v1/capabilities/workflow-artifacts/readiness"));
    assert.ok(simplified.includes("GET /v1/capabilities/workflow-artifacts/wf-1"));
    assert.ok(simplified.includes("POST /v1/capabilities/workflow-artifacts/import"));
    assert.ok(simplified.includes("PUT /v1/capabilities/workflow-artifacts/wf-1"));
    assert.ok(simplified.includes("POST /v1/capabilities/workflow-artifacts/wf-1/reconcile"));
    assert.ok(simplified.includes("GET /v1/capabilities/workflow-artifacts/wf-1/export"));
    assert.ok(simplified.includes("GET /v1/capabilities/workflow-artifacts/wf-1/versions"));
    const publishVersioned = seen.find((s) => (s.body || "").includes('"version":3'));
    assert.equal(publishVersioned?.body, JSON.stringify({ version: 3 }));
    const installRoles = seen.find((s) => s.url.endsWith("/install") && (s.body || "").includes("admin"));
    assert.equal(installRoles?.body, JSON.stringify({ roles: ["admin"] }));
  });
});
