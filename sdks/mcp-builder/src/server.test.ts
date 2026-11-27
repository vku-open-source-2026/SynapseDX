// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { handleMessage, serve } from "./server";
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
      "builder_access",
      "builder_import_bulk",
      "builder_provision",
      "builder_list_members",
      "builder_set_member_roles",
      "builder_workflow_readiness",
      "builder_get_workflow_artifact",
      "builder_import_workflow_artifact",
      "builder_update_workflow_artifact",
      "builder_reconcile_workflow_artifact",
      "builder_export_workflow_artifact",
      "builder_workflow_artifact_versions",
    ]) {
      assert.ok(names.includes(expected), `missing tool ${expected}`);
    }
    assert.equal(names.length, TOOLS.length);
    assert.equal(names.length, 32);
    const createTool = reply.result.tools.find((tool: any) => tool.name === "builder_create_plugin");
    const updateTool = reply.result.tools.find((tool: any) => tool.name === "builder_update_plugin");
    assert.equal(createTool.inputSchema.properties.widgets.maxItems, 192);
    assert.equal(updateTool.inputSchema.properties.widgets.maxItems, 192);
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

  it("answers ping and defaults the protocol version", async () => {
    const pong = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 7,
        method: "ping",
        params: {},
      }),
    );
    assert.deepEqual(pong.result, {});
    const init = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 8,
        method: "initialize",
        params: {},
      }),
    );
    assert.equal(init.result.protocolVersion, "2024-11-05");
  });

  it("rejects malformed requests and non-object arguments", async () => {
    const bad = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "1.0",
        id: 9,
        method: "tools/list",
      }),
    );
    assert.equal(bad.error.code, -32600);
    const badArgs = parse(
      await handleMessage(testClient(), {}, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "builder_guide", arguments: [1, 2] },
      }),
    );
    assert.equal(badArgs.error.code, -32602);
  });

  it("serves batches, parse errors and single lines over streams", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let text = "";
    output.on("data", (d) => { text += d; });
    serve(testClient(), input as any, output as any);
    input.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    input.write('[{"jsonrpc":"2.0","id":11,"method":"ping","params":{}},{"jsonrpc":"2.0","id":12,"method":"nope","params":{}}]\n');
    input.write('not json\n');
    input.write('{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{"name":"builder_guide","arguments":{}}}\n');
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Responses are correlated by id, not by order: concurrent line handlers
    // resolve independently.
    const lines = text.trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(lines.length, 3);
    const batch = lines.find((line) => Array.isArray(line));
    assert.ok(batch, "expected one batch reply");
    assert.equal(batch.length, 2);
    assert.deepEqual(batch[0].result, {});
    assert.equal(batch[1].error.code, -32601);
    const parseError = lines.find((line) => line?.error?.code === -32700);
    assert.ok(parseError, "expected one parse-error reply");
    const guide = lines.find((line) => line?.id === 13);
    assert.ok(guide.result.content[0].text.includes("builder_publish"));
  });
});
