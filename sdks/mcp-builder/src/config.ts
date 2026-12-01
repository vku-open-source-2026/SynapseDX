// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Environment configuration for the local MCP builder.
 *
 * The builder is a Tier-2 *client*: it calls the public Tier-2 capability API
 * over HTTPS (never a Tier-1 service port, never a Tier-2 database). Production
 * configuration must use `https://` and fails fast on local/private URLs
 * unless an explicit test override is set.
 */

export interface BuilderConfig {
  baseUrl: string;
  token?: string;
  apiKey?: string;
  timeoutMs: number;
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): BuilderConfig {
  const raw = (env.SYNAPSEDX_BASE_URL || "https://synapsedx.sbs").replace(
    /\/+$/,
    "",
  );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`SYNAPSEDX_BASE_URL must be an absolute URL: ${raw}`);
  }
  const local = /^(localhost|127\.0\.0\.1|::1)$/i.test(url.hostname);
  if (local && env.ALLOW_LOCAL_DEPENDENCIES !== "true") {
    throw new Error(
      "Refusing local SYNAPSEDX_BASE_URL outside an explicit test override (ALLOW_LOCAL_DEPENDENCIES=true)",
    );
  }
  if (url.protocol !== "https:" && !local) {
    throw new Error("SYNAPSEDX_BASE_URL must use HTTPS");
  }
  const token = env.SYNAPSEDX_TOKEN?.trim();
  const apiKey = env.SYNAPSEDX_API_KEY?.trim();
  if (!token && !apiKey) {
    throw new Error(
      "Set SYNAPSEDX_API_KEY (workspace-admin key) or SYNAPSEDX_TOKEN (legacy org-admin JWT)",
    );
  }
  const timeoutMs = Number(env.SYNAPSEDX_TIMEOUT_MS || 20000);
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new Error("SYNAPSEDX_TIMEOUT_MS must be between 1000 and 120000");
  }
  return {
    baseUrl: raw,
    // A long-lived workspace-admin key is preferred. Never send ambiguous
    // dual credentials because the server's bearer-first parsing would win.
    ...(apiKey ? { apiKey } : { token }),
    timeoutMs,
  };
}
