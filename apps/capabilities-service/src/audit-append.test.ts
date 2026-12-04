// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Business audit append intake tests. The endpoint creates only; it has no
 * update or delete lane. These are component tests against the in-memory fake
 * Tier-1, not a live deployment test.
 */
import test, { afterEach, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { api, Harness, startHarness } from "./testing/harness";

const EVENT = {
  eventId: "audit-ticket-1-v2-accept",
  organizationId: "org-a",
  product: "sos",
  entityType: "ticket",
  entityId: "ticket-1",
  action: "ticket.accept",
  actor: "rescue-1",
  actorType: "human",
  actorAuthority: "responder",
  datasetId: "sos-operational-tickets",
  recordId: "ticket-1",
  recordVersion: 2,
  previousVersion: 1,
  before: { status: "assigned", owner: "rescue-1" },
  after: { status: "accepted", owner: "rescue-1" },
  reason: "accepted assignment",
  evidence: [{ type: "radio", id: "radio-1" }],
  correlationId: "corr-1",
  at: "2026-12-03T20:00:00.000Z",
  outcome: "committed",
};

describe("business audit append", () => {
  let harness: Harness;
  beforeEach(async () => {
    harness = await startHarness();
  });
  afterEach(async () => {
    await harness.close();
  });

  test("a product service appends an immutable business audit event", async () => {
    const appended = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      apiKey: "service-key",
      body: EVENT,
    });
    assert.equal(appended.status, 201, JSON.stringify(appended.body));
    assert.equal(appended.body.id, EVENT.eventId);

    const read = await api(
      harness,
      "/v1/capabilities/audit?recordId=ticket-1",
      { token: "admin-token" },
    );
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const item = read.body.items.find((entry: any) => entry.id === EVENT.eventId);
    assert.ok(item, JSON.stringify(read.body));
    assert.equal(item.actor, "rescue-1");
    assert.equal(item.details.before.status, "assigned");
    assert.equal(item.details.after.status, "accepted");
    assert.equal(item.details.reason, "accepted assignment");
  });

  test("a duplicate event id is idempotent and does not overwrite", async () => {
    const first = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      apiKey: "service-key",
      body: EVENT,
    });
    assert.equal(first.status, 201);
    const duplicate = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      apiKey: "service-key",
      body: { ...EVENT, reason: "different reason" },
    });
    assert.equal(duplicate.status, 200, JSON.stringify(duplicate.body));
    assert.equal(duplicate.body.idempotent, true);
    const read = await api(
      harness,
      "/v1/capabilities/audit?recordId=ticket-1",
      { token: "admin-token" },
    );
    const item = read.body.items.find((entry: any) => entry.id === EVENT.eventId);
    assert.equal(item.details.reason, "accepted assignment");
  });

  test("a human/member token cannot append audit events", async () => {
    const response = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      token: "member-token",
      body: EVENT,
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, "machine_credential_required");
  });

  test("an org-bound service credential cannot assert another organization", async () => {
    const response = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      apiKey: "workflow-org-key",
      body: { ...EVENT, organizationId: "org-b" },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, "organization_mismatch");
  });

  test("unknown audit fields are rejected", async () => {
    const response = await api(harness, "/v1/capabilities/audit/events", {
      method: "POST",
      apiKey: "service-key",
      body: { ...EVENT, secret: "should-not-be-here" },
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "invalid_request");
  });
});
