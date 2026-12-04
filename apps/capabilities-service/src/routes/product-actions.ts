// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Signed Tier-2 to Tier-3 domain action bridge.
 *
 * The bridge never writes product records and never forwards a browser
 * credential to Tier 3. It verifies the workspace member, selects the member's
 * SOS role, mints a short-lived actor/resource/action-scoped token, and calls
 * the registered SOS domain-action endpoint. SOS still performs its own
 * authorization and domain validation.
 */
import { Express, Request } from "express";
import { ServiceConfig } from "../config";
import { apiError } from "../errors";
import { handler } from "../http";
import { callSosDomainAction } from "../sos-actions";
import { workspaceAccess } from "../workspace-access";
import { authenticatedReadContext } from "./shared";

function stringValue(value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw apiError(400, "invalid_request", `${name} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) throw apiError(400, "invalid_request", `${name} exceeds ${max} characters`);
  return trimmed;
}

function boundedInput(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw apiError(400, "invalid_request", "input must be an object");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 80) throw apiError(400, "invalid_request", "input has too many fields");
  return Object.fromEntries(entries);
}

export function registerProductActionRoutes(app: Express, config: ServiceConfig): void {
  app.post(
    "/v1/capabilities/workspace/products/:product/actions/:resource/:action",
    handler(async (req: Request, res) => {
      if (req.params.product !== "sos") {
        throw apiError(400, "unsupported_product", "Only the SOS product action bridge is registered.");
      }
      const context = await authenticatedReadContext(req, config);
      const principal = context.principal;
      if (principal.type !== "jwt" || (principal.kind && principal.kind !== "user")) {
        throw apiError(403, "human_actor_required", "A verified human workspace session is required.");
      }
      const org = String(principal.org || "").trim();
      if (!org) throw apiError(403, "organization_context_required", "The caller has no verified organization.");
      const grants = await workspaceAccess(context.client, org, {
        ...principal,
        subject: principal.userId || principal.subject,
      });
      const roles = grants.sos || [];
      if (!roles.length) {
        throw apiError(403, "workspace_membership_required", "The caller is not a member of the SOS workspace.");
      }
      const body = (req.body || {}) as Record<string, unknown>;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw apiError(400, "invalid_request", "The action body must be a JSON object.");
      }
      const unexpected = Object.keys(body).filter(
        (key) => !["target_id", "input", "expected_version", "idempotency_key"].includes(key),
      );
      if (unexpected.length) {
        throw apiError(400, "invalid_request", "The action body contains undeclared fields.", {
          fields: unexpected.slice(0, 10),
        });
      }
      const targetId = stringValue(body.target_id, "target_id", 200);
      const idempotencyKey = stringValue(body.idempotency_key, "idempotency_key", 200);
      let expectedVersion: number | undefined;
      if (body.expected_version !== undefined) {
        if (!Number.isInteger(body.expected_version) || Number(body.expected_version) < 1) {
          throw apiError(400, "invalid_request", "expected_version must be a positive integer.");
        }
        expectedVersion = Number(body.expected_version);
      }
      const result = await callSosDomainAction(
        config,
        principal,
        roles,
        String(req.params.resource),
        String(req.params.action),
        {
          ...(targetId ? { target_id: targetId } : {}),
          ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
          ...(expectedVersion !== undefined ? { expected_version: expectedVersion } : {}),
          input: boundedInput(body.input),
        },
      );
      res.json({
        completed: true,
        product: "sos",
        resource: String(req.params.resource),
        action: String(req.params.action),
        result,
      });
    }),
  );
}
