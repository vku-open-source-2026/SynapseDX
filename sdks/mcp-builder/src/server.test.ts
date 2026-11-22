// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleMessage } from "./server";
import { TOOLS } from "./tools";
import { DxClient } from "./dxClient";

function testClient(): DxClient {
  return new DxClient({
    baseUrl: "https://synapsedx.sbs",
    token: "test-token",
    timeoutMs: 5000,
  });
}

function parse(reply: string | null): any {
  assert.ok(reply, "expected a JSON-RPC reply");
  return JSON.parse(reply);
}

describe("mcp server protocol", () => {
  it("answers initialize with tool capability", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      }),
    );
    assert.equal(reply.result.protocolVersion, "2024-11-05");
    assert.deepEqual(reply.result.capabilities, { tools: {} });
    assert.equal(reply.result.serverInfo.name, "synapsedx-mcp-builder");
  });

  it("lists the builder tools with JSON schemas", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    );
    const names = reply.result.tools.map((tool: any) => tool.name);
    for (const expected of [
      "builder_guide",
      "builder_catalog",
      "builder_list_plugins",
      "builder_get_plugin",
      "builder_create_plugin",
      "builder_update_plugin",
      "builder_publish",
      "builder_install",
      "builder_export",
      "builder_build",
      "builder_import",
      "builder_workflow_artifacts",
    ]) {
      assert.ok(names.includes(expected), `missing tool ${expected}`);
    }
    assert.equal(names.length, TOOLS.length);
  });

  it("answers builder_guide without network", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "builder_guide", arguments: {} },
      }),
    );
    const text = reply.result.content[0].text as string;
    assert.match(text, /builder_create_plugin/);
    assert.match(text, /builder_publish/);
    assert.match(text, /builder_install/);
    assert.match(text, /builder_build/);
  });

  it("rejects unknown tools at the protocol level", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "builder_nonexistent", arguments: {} },
      }),
    );
    assert.equal(reply.error.code, -32602);
  });

  it("reports invalid arguments as a tool error (not a crash)", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "builder_create_plugin", arguments: { product: "city" } },
      }),
    );
    assert.equal(reply.result.isError, true);
    assert.match(reply.result.content[0].text, /"name" is required/);
  });

  it("returns null for notifications", async () => {
    const reply = await handleMessage(testClient(), {}, {
      jsonrpc: "2.0",
      method: "notifications/initialized",
    } as any);
    assert.equal(reply, null);
  });

  it("rejects unknown methods", async () => {
    const reply = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 6,
        method: "resources/list",
        params: {},
      }),
    );
    assert.equal(reply.error.code, -32601);
  });
});
