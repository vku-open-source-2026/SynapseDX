// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Signed SOS domain-action bridge tests.
 *
 * These are local component tests: the DX service is real, the SOS endpoint is
 * a controlled HTTP double. They prove credential separation, actor/role
 * scoping and error propagation, not a live cross-tier integration.
 */
import test, { afterEach, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { api, Harness, startHarness } from "./testing/harness";
import { materializeActions } from "./studio-actions";

const SECRET = "sos-bridge-test-secret-at-least-32-bytes";

function decodePart(value: string): any {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

function verifyToken(token: string, secret: string): any {
  const [header, payload, signature] = token.split(".");
  assert.ok(header && payload && signature);
  const expected = createHmac("sha256", secret)
    .update(`${header}.${payload}`)
    .digest("base64url");
  assert.equal(signature, expected);
  return decodePart(payload);
}

describe("SOS product action bridge", () => {
  let harness: Harness;
  let sos: Server;
  let sosUrl = "";
  let calls: Array<{ url?: string; headers: Record<string, string>; body: any }> = [];
  let sosStatus = 200;
  let sosBody: unknown = { status: "accepted", id: "ticket-1" };

  beforeEach(async () => {
    calls = [];
    sosStatus = 200;
    sosBody = { status: "accepted", id: "ticket-1" };
    sos = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        calls.push({
          url: req.url,
          headers: req.headers as Record<string, string>,
          body: raw ? JSON.parse(raw) : null,
        });
        res.writeHead(sosStatus, { "content-type": "application/json" });
        res.end(JSON.stringify(sosBody));
      });
    });
    await new Promise<void>((resolve) => sos.listen(0, "127.0.0.1", resolve));
    const address = sos.address();
    if (!address || typeof address === "string") throw new Error("no sos address");
    sosUrl = `http://127.0.0.1:${address.port}`;
    harness = await startHarness({
      SYNAPSEDX_SOS_ACTIONS_URL: sosUrl,
      SYNAPSEDX_SOS_DELEGATION_SECRET: SECRET,
    });
    const granted = await api(harness, "/v1/capabilities/workspaces/members/member-1", {
      method: "PUT",
      token: "admin-token",
      body: { productRoles: { sos: ["responder"] } },
    });
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
  });

  afterEach(async () => {
    await harness.close();
    await new Promise<void>((resolve) => sos.close(() => resolve()));
  });

  test("a verified workspace member runs an SOS domain action with a scoped delegation token", async () => {
    const response = await api(
      harness,
      "/v1/capabilities/workspace/products/sos/actions/tickets/accept",
      {
        method: "POST",
        token: "member-token",
        body: {
          target_id: "ticket-1",
          expected_version: 2,
          idempotency_key: "action-1",
          input: { note: "taking this" },
        },
      },
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.completed, true);
    assert.equal(response.body.result.status, "accepted");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/v1/domain/actions");
    assert.equal(calls[0].headers.authorization, undefined);
    const token = calls[0].headers["x-sos-delegation"];
    assert.ok(token);
    const payload = verifyToken(token, SECRET);
    assert.equal(payload.iss, "synapsedx");
    assert.equal(payload.aud, "synapsecity-sos");
    assert.equal(payload.org, "org-a");
    assert.equal(payload.role, "responder");
    assert.equal(payload.resource, "tickets");
    assert.equal(payload.action, "accept");
    assert.equal(payload.sub, "member-1");
    assert.ok(payload.exp > payload.iat);
    assert.deepEqual(calls[0].body, {
      resource: "tickets",
      action: "accept",
      target_id: "ticket-1",
      input: { note: "taking this" },
      expected_version: 2,
      idempotency_key: "action-1",
    });
  });

  test("unknown actions fail closed without calling SOS", async () => {
    const response = await api(
      harness,
      "/v1/capabilities/workspace/products/sos/actions/tickets/delete-everything",
      { method: "POST", token: "member-token", body: { target_id: "ticket-1" } },
    );
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "unsupported_product_action");
    assert.equal(calls.length, 0);
  });

  test("a member without an SOS role cannot invoke the bridge", async () => {
    const response = await api(
      harness,
      "/v1/capabilities/workspace/products/sos/actions/tickets/accept",
      {
        method: "POST",
        token: "user-token",
        body: { target_id: "ticket-1", expected_version: 1, input: {} },
      },
    );
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, "workspace_membership_required");
    assert.equal(calls.length, 0);
  });

  test("machine credentials cannot act as a human workspace actor", async () => {
    const response = await api(
      harness,
      "/v1/capabilities/workspace/products/sos/actions/tickets/accept",
      {
        method: "POST",
        apiKey: "service-key",
        body: { target_id: "ticket-1", expected_version: 1, input: {} },
      },
    );
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, "human_actor_required");
    assert.equal(calls.length, 0);
  });

  test("a published productAction form executes through the signed bridge", async () => {
    const widgets = materializeActions([
      {
        id: "ticket-accept",
        type: "form",
        title: "Accept ticket",
        action: "execute",
        resource: "tickets",
        productAction: { resource: "tickets", action: "accept" },
        fields: [
          { name: "target_id", type: "text", label: "Ticket id", required: true },
          { name: "expected_version", type: "number", label: "Version", required: true },
          { name: "note", type: "textarea", label: "Note" },
        ],
      },
    ] as any);
    const created = await api(harness, "/v1/capabilities/workspaces/plugins", {
      method: "POST",
      token: "admin-token",
      body: {
        product: "sos",
        name: "Ticket actions",
        slug: "ticket-actions-test",
        audience: "member",
        roles: ["responder"],
        widgets,
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const published = await api(
      harness,
      `/v1/capabilities/workspaces/plugins/${created.body.id}/publish`,
      { method: "POST", token: "admin-token" },
    );
    assert.equal(published.status, 200, JSON.stringify(published.body));
    const installed = await api(
      harness,
      `/v1/capabilities/workspaces/plugins/${created.body.id}/install`,
      { method: "POST", token: "admin-token", body: { roles: ["responder"] } },
    );
    assert.equal(installed.status, 201, JSON.stringify(installed.body));
    const executed = await api(
      harness,
      `/v1/capabilities/workspaces/installed/${created.body.id}/widgets/ticket-accept/execute?action=act-ticket-accept-submit`,
      {
        method: "POST",
        token: "member-token",
        body: {
          values: {
            target_id: "ticket-1",
            expected_version: 2,
            note: "accepting",
          },
        },
      },
    );
    assert.equal(executed.status, 200, JSON.stringify(executed.body));
    assert.equal(executed.body.completed, true);
    assert.equal(executed.body.result.status, "accepted");
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, {
      resource: "tickets",
      action: "accept",
      target_id: "ticket-1",
      input: { note: "accepting" },
      expected_version: 2,
    });
  });

  test("SOS domain errors are propagated without exposing upstream headers", async () => {
    sosStatus = 409;
    sosBody = {
      error: "record_version_conflict",
      message: "record ticket-1 was modified by another request",
      details: { current_version: 3 },
    };
    const response = await api(
      harness,
      "/v1/capabilities/workspace/products/sos/actions/tickets/accept",
      {
        method: "POST",
        token: "member-token",
        body: { target_id: "ticket-1", expected_version: 2, input: {} },
      },
    );
    assert.equal(response.status, 409);
    assert.equal(response.body.error.code, "record_version_conflict");
    assert.equal(response.body.error.details.current_version, 3);
  });
});
