// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Minimal MCP (Model Context Protocol) stdio server for the LCDP builder.
 *
 * Speaks newline-delimited JSON-RPC 2.0 over stdio — the transport opencode,
 * Claude Code and Cursor expect from a local MCP server. No third-party MCP
 * dependency: the surface is small (initialize, tools/list, tools/call, ping)
 * and every tool call delegates to the Tier-2 capability API.
 */
import * as readline from "node:readline";
import type { DxClient } from "./dxClient";
import { TOOLS, dispatch, toolErrorText } from "./tools";

export const SERVER_NAME = "synapsedx-mcp-builder";
export const SERVER_VERSION = "0.1.0";

interface RpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

interface PendingClient {
  protocolVersion?: string;
}

function rpcResult(id: unknown, result: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}

function rpcError(
  id: unknown,
  code: number,
  message: string,
  data?: unknown,
): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  });
}

function textResult(value: unknown): Record<string, unknown> {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

/** Protocol-level handler. Pure (no process globals) so tests can drive it. */
export async function handleMessage(
  client: DxClient,
  state: PendingClient,
  raw: unknown,
): Promise<string | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return rpcError(
      (raw as RpcMessage)?.id ?? null,
      -32600,
      "Invalid Request: expected a JSON-RPC object",
    );
  }
  const message = raw as RpcMessage;
  const isNotification =
    message.id === undefined && typeof message.method === "string";
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    if (isNotification) return null;
    return rpcError(message.id ?? null, -32600, "Invalid Request");
  }
  const id = message.id;
  const method = message.method;
  const params = (message.params ?? {}) as Record<string, unknown>;

  // Notifications never receive a response.
  if (id === undefined) return null;

  try {
    switch (method) {
      case "initialize": {
        const requested =
          typeof params.protocolVersion === "string"
            ? params.protocolVersion
            : "2024-11-05";
        state.protocolVersion = requested;
        return rpcResult(id, {
          protocolVersion: requested,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
          instructions:
            "SynapseDX low-code builder. Call builder_guide first, then shape a business description into a declarative workspace plugin (create -> publish -> install -> build).",
        });
      }
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, { tools: TOOLS });
      case "tools/call": {
        const name = params.name;
        if (typeof name !== "string" || !name) {
          return rpcError(id, -32602, "Invalid params: \"name\" is required");
        }
        const args =
          params.arguments === undefined
            ? {}
            : (params.arguments as Record<string, unknown>);
        if (!args || typeof args !== "object" || Array.isArray(args)) {
          return rpcError(
            id,
            -32602,
            "Invalid params: \"arguments\" must be an object",
          );
        }
        try {
          const value = await dispatch(client, name, args);
          return rpcResult(id, textResult(value));
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === "method_not_found") {
            return rpcError(id, -32602, (error as Error).message);
          }
          const failure = toolErrorText(error);
          return rpcResult(id, {
            content: [{ type: "text", text: failure.text }],
            isError: true,
          });
        }
      }
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (error) {
    return rpcError(id, -32603, (error as Error)?.message || "Internal error");
  }
}

export function serve(
  client: DxClient,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stdout,
): void {
  const rl = readline.createInterface({ input, terminal: false });
  const state: PendingClient = {};
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      output.write(`${rpcError(null, -32700, "Parse error")}\n`);
      return;
    }
    void (async () => {
      if (Array.isArray(parsed)) {
        const replies: string[] = [];
        for (const item of parsed) {
          const reply = await handleMessage(client, state, item);
          if (reply !== null) replies.push(reply);
        }
        if (replies.length > 0) {
          output.write(`[${replies.join(",")}]\n`);
        }
        return;
      }
      const reply = await handleMessage(client, state, parsed);
      if (reply !== null) output.write(`${reply}\n`);
    })();
  });
}
