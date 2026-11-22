#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * synapsedx-mcp-builder — local MCP server for the LCDP workspace Studio.
 *
 * stdio transport: configure your AI client (opencode, Claude Code, Cursor)
 * to run this binary and it will expose the Tier-2 builder tools over MCP.
 */
import { loadConfig } from "./config";
import { DxClient } from "./dxClient";
import { serve } from "./server";

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    process.stderr.write(
      `synapsedx-mcp-builder: ${(error as Error).message}\n`,
    );
    process.exit(1);
  }
  // MCP sessions are long-lived; the session token stays in process memory
  // and is only ever sent to the configured Tier-2 base URL.
  serve(new DxClient(config));
}

main();
