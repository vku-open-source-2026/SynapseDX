// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Registered Tier-3 domain actions that the DX workspace may invoke through the
 * signed product-action bridge. This is an explicit allowlist: a widget or
 * caller cannot choose a URL, product dataset, or arbitrary operation.
 */

export const SOS_ACTIONS: Record<string, readonly string[]> = {
  tickets: [
    "create",
    "get",
    "history",
    "children_list",
    "children_create",
    "dependencies_add",
    "relationships_list",
    "relationships_add",
    "transfer_request",
    "transfer_accept",
    "transfer_decline",
    "comment",
    "comments_list",
    "triage",
    "assign",
    "acknowledge",
    "accept",
    "decline",
    "start",
    "block",
    "unblock",
    "progress",
    "resolve",
    "verify",
    "close",
    "reopen",
    "cancel",
    "escalate",
  ],
  damage: ["create", "list", "summary", "get", "history", "verify", "dispute", "correct"],
  readiness: ["create", "list", "get", "summary", "verify", "waive", "corrective_ticket"],
  recovery: ["create", "list", "get", "approve", "activate", "block", "resume", "complete", "cancel", "create_ticket"],
  needs: ["create", "list", "get", "verify"],
  communications: ["group_create", "group_list", "group_get", "member_add", "member_remove", "message_post", "message_list", "message_ack", "message_to_ticket"],
  periods: ["create", "list", "get", "handover"],
  alerts: ["create", "list", "get", "reclassify", "classify"],
  incidents: ["fuse"],
  resources: ["reserve", "allocate", "assign", "release", "compensate", "demobilize"],
  sources: ["create", "list", "get", "health_report", "observation_ingest"],
  observations: ["list", "get"],
  scenarios: ["create", "list", "get", "review"],
  "corrective-actions": ["create", "list", "get", "transition"],
  events: ["replay", "analytics"],
};

export const SOS_ROLE_PRIORITY = ["admin", "manager", "operator", "responder", "volunteer"] as const;

export function pickSosRole(roles: readonly string[]): string {
  for (const role of SOS_ROLE_PRIORITY) {
    if (roles.includes(role)) return role;
  }
  throw new Error("no SOS workspace role");
}

export function sosActionAllowed(resource: string, action: string): boolean {
  return Boolean(SOS_ACTIONS[resource]?.includes(action));
}
