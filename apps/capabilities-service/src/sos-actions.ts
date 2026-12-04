// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Signed Tier-2 to Tier-3 SOS domain-action client.
 *
 * The caller must already be a verified workspace member. This module only
 * mints a short-lived actor/resource/action-scoped token and calls the
 * registered SOS endpoint. SOS remains the authorization and domain authority.
 */
import { createHmac, randomUUID } from "node:crypto";
import { CallerPrincipal } from "./auth";
import { ServiceConfig } from "./config";
import { apiError, type ErrorCode } from "./errors";
import { SOS_ROLE_PRIORITY, sosActionAllowed } from "./product-action-catalog";

export interface SosDelegationInput {
  sub: string;
  username: string;
  email?: string;
  org: string;
  role: string;
  resource: string;
  action: string;
  ttlSeconds?: number;
}

function base64url(value: Buffer | string): string {
  return Buffer.from(value)
    .toString("base64")
    .replace(/=+$/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function pickSosRole(roles: readonly string[]): string {
  for (const role of SOS_ROLE_PRIORITY) {
    if (roles.includes(role)) return role;
  }
  throw apiError(403, "workspace_role_required", "This account has no SOS workspace role.");
}

export function mintSosDelegation(secret: string, input: SosDelegationInput): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      iss: "synapsedx",
      aud: "synapsecity-sos",
      sub: input.sub,
      username: input.username,
      ...(input.email ? { email: input.email } : {}),
      org: input.org,
      role: input.role,
      resource: input.resource,
      action: input.action,
      iat: now,
      exp: now + Math.min(Math.max(input.ttlSeconds ?? 90, 30), 300),
      jti: randomUUID(),
    }),
  );
  const signature = base64url(
    createHmac("sha256", secret).update(`${header}.${payload}`).digest(),
  );
  return `${header}.${payload}.${signature}`;
}

export async function callSosDomainAction(
  config: ServiceConfig,
  principal: CallerPrincipal,
  roles: readonly string[],
  resource: string,
  action: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  const bridge = config.sosActions;
  if (!bridge) {
    throw apiError(
      503,
      "sos_actions_disabled",
      "The SOS domain-action bridge is not configured on this deployment.",
    );
  }
  if (!sosActionAllowed(resource, action)) {
    throw apiError(
      400,
      "unsupported_product_action",
      `Unsupported SOS action ${resource}.${action}.`,
    );
  }
  const org = String(principal.org || "").trim();
  if (!org) throw apiError(403, "organization_context_required", "The caller has no verified organization.");
  const role = pickSosRole(roles);
  const subject = String(principal.userId || principal.subject || "").trim();
  if (!subject) throw apiError(403, "actor_required", "The caller has no verified subject.");
  const token = mintSosDelegation(bridge.secret, {
    sub: subject,
    username: principal.email || subject,
    ...(principal.email ? { email: principal.email } : {}),
    org,
    role,
    resource,
    action,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), bridge.timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${bridge.baseUrl}/v1/domain/actions`, {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-sos-delegation": token,
      },
      body: JSON.stringify({
        resource,
        action,
        ...(body.target_id ? { target_id: body.target_id } : {}),
        ...(body.input ? { input: body.input } : {}),
        ...(body.expected_version !== undefined ? { expected_version: body.expected_version } : {}),
        ...(body.idempotency_key ? { idempotency_key: body.idempotency_key } : {}),
      }),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw apiError(504, "sos_action_timeout", "The SOS domain action timed out.");
    }
    throw apiError(502, "sos_action_unavailable", "The SOS domain action endpoint is unavailable.");
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > 1_048_576) {
    throw apiError(502, "sos_action_response_too_large", "The SOS response exceeded the bridge limit.");
  }
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw apiError(502, "sos_action_invalid_response", "The SOS response was not JSON.");
    }
  }
  if (!response.ok) {
    const code = (typeof parsed.error === "string" ? parsed.error : "sos_action_failed") as ErrorCode;
    const message = typeof parsed.message === "string" ? parsed.message : "The SOS domain action failed.";
    throw apiError(response.status, code, message, parsed.details);
  }
  return parsed;
}
