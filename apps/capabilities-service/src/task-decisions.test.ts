// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { COLLECTIONS } from "./platform";
import { api, startHarness, type Harness } from "./testing/harness";

const projectInput = { name: "Project inspection", startDate: "2026-12-01", endDate: "2026-12-31" };
const contextPath = "/v1/capabilities/project-tasks/decision-context";
type App = "city" | "sos";

function appHeaders(app?: App) {
  return app ? { "X-Workspace-App": app } : undefined;
}

async function grant(h: Harness, subject: string, productRoles: Record<string, string[]>, token = "admin-token") {
  const response = await api(h, `/v1/capabilities/workspaces/members/${subject}`, {
    method: "PUT", token, body: { productRoles },
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
}

async function createProject(h: Harness, app?: App, token = "admin-token") {
  const response = await api(h, "/v1/capabilities/projects", {
    method: "POST", token, headers: appHeaders(app), body: projectInput,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.project.id as string;
}

test("DSS intake is a canonical project task with durable, concurrent-safe idempotency", async () => {
  const h = await startHarness();
  try {
    const projectId = await createProject(h);
    const secondProjectId = await createProject(h);
    const path = `/v1/capabilities/projects/${projectId}/tasks`;
    const decision = { kind: "llm-intake", intentId: randomUUID(), priority: 5, quote: "Inspect bridge supports today." };
    const intake = { title: "Inspect bridge", decision };

    const responses = await Promise.all([
      api(h, path, { method: "POST", token: "user-token", body: intake }),
      api(h, path, { method: "POST", token: "user-token", body: intake }),
    ]);
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
    const { task, version } = responses[0].body;
    assert.equal(version, 1);
    assert.equal(responses[1].body.task.id, task.id);
    assert.equal(task.status, "todo");
    assert.equal(task.priority, 5);
    assert.equal(task.intake.quote, decision.quote);
    assert.equal(task.history[0].note, "llm-intake");
    assert.equal(h.fake.collections.get(COLLECTIONS.projectTasks)?.size, 1);
    const intakeAudits = [...(h.fake.collections.get(COLLECTIONS.audit)?.values() || [])]
      .filter(({ data }) => (data.details as Record<string, unknown> | undefined)?.intentId === decision.intentId);
    assert.equal(intakeAudits.length, 1);
    assert.equal(intakeAudits[0].data.actor, "user-1");
    assert.ok(!JSON.stringify(intakeAudits[0].data).includes(decision.quote));

    // Existing canonical task rows can carry structured constraints from imports.
    const storedTask = h.fake.collections.get(COLLECTIONS.projectTasks)?.get(task.id);
    assert.ok(storedTask);
    storedTask.data.requiredSkills = [" inspection ", "", "inspection", 4, "x".repeat(65)];
    const context = await api(h, `${contextPath}?projectId=${projectId}`, { token: "user-token" });
    assert.equal(context.status, 200);
    assert.deepEqual(context.body.items, [{
      id: task.id, title: intake.title, projectId, status: "todo", priority: 5, requiredSkills: ["inspection"], version,
    }]);
    const listed = await api(h, "/v1/capabilities/project-tasks", { token: "user-token" });
    assert.equal(listed.body.items[0].id, task.id);

    const changed = await api(h, path, { method: "POST", token: "user-token", body: { ...intake, title: "Different task" } });
    assert.equal(changed.status, 409);
    assert.equal(changed.body.error.code, "idempotency_key_reuse");
    const moved = await api(h, `/v1/capabilities/projects/${secondProjectId}/tasks`, { method: "POST", token: "user-token", body: intake });
    assert.equal(moved.status, 409);
    assert.equal((await api(h, path, { method: "POST", token: "read-token", body: intake })).status, 403);
    assert.equal((await api(h, path, { method: "POST", token: "other-token", body: intake })).status, 404);
    assert.equal((await api(h, path, { method: "POST", token: "user-token", body: {
      ...intake, decision: { ...decision, quote: "x".repeat(601) },
    } })).status, 400);

    const old = await api(h, `/v1/capabilities/project-tasks/${task.id}`, {
      method: "PATCH", token: "user-token", body: { status: "done" },
    });
    assert.equal(old.status, 200);
    assert.equal((await api(h, contextPath, { token: "user-token" })).body.total, 0);
    const archived = await api(h, `/v1/capabilities/projects/${secondProjectId}/archive`, {
      method: "POST", token: "admin-token",
    });
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.equal((await api(h, `${contextPath}?projectId=${secondProjectId}`, { token: "user-token" })).status, 404);
    assert.equal((await api(h, `/v1/capabilities/projects/${secondProjectId}/tasks`, {
      method: "POST", token: "user-token", body: { ...intake, decision: { ...decision, intentId: randomUUID() } },
    })).status, 409);
  } finally {
    await h.close();
  }
});

test("DSS workspace assignment enforces grants and versions and records one plan event", async () => {
  const h = await startHarness();
  try {
    await grant(h, "member-1", { city: ["manager"], sos: ["manager"] });
    await grant(h, "moderator-1", { city: ["technician"] });
    await grant(h, "user-1", { sos: ["responder"] });
    await grant(h, "user-b", { city: ["operator"] }, "other-admin-token");
    const city = appHeaders("city");
    const sos = appHeaders("sos");
    const projectId = await createProject(h, "city");
    const created = await api(h, `/v1/capabilities/projects/${projectId}/tasks`, {
      method: "POST", token: "member-token", headers: city, body: { title: "Assign crew" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const taskId = created.body.task.id;
    const path = `/v1/capabilities/project-tasks/${taskId}`;

    const cityContext = await api(h, contextPath, { token: "member-token", headers: city });
    assert.equal(cityContext.status, 200);
    assert.deepEqual(cityContext.body.resources, [{ id: "moderator-1", name: "moderator-1", activeCount: 0 }]);
    assert.equal(cityContext.body.items[0].id, taskId);
    const sosContext = await api(h, contextPath, { token: "member-token", headers: sos });
    assert.deepEqual(sosContext.body.resources, [{ id: "user-1", name: "user-1", activeCount: 0 }]);
    assert.deepEqual(sosContext.body.items, []);
    assert.equal((await api(h, contextPath, { token: "user-token", headers: city })).status, 403);
    const otherContext = await api(h, contextPath, { token: "other-admin-token", headers: city });
    assert.deepEqual(otherContext.body.resources, [{ id: "user-b", name: "user-b", activeCount: 0 }]);
    assert.deepEqual(otherContext.body.items, []);

    const version = cityContext.body.items[0].version;
    const assignment = { kind: "grasp-assignment", planId: randomUUID() };
    const request = (body: Record<string, unknown>, headers = city, token = "member-token") =>
      api(h, path, { method: "PATCH", token, headers, body });
    const approve = { assignee: "moderator-1", ifVersion: version, decision: assignment };
    assert.equal((await request({ ...approve, assignee: "user-1" })).status, 400);
    assert.equal((await request({ ...approve, assignee: "user-b" })).status, 400);
    assert.equal((await request(approve, sos)).status, 404);
    assert.equal((await request(approve, city, "other-admin-token")).status, 404);
    assert.equal((await request({ assignee: "moderator-1", decision: assignment })).status, 400);
    assert.equal((await request({ ...approve, status: "done" })).status, 400);

    const normalChange = await request({ status: "doing" });
    assert.equal(normalChange.status, 200);
    assert.equal((await request(approve)).status, 409);
    const fresh = await api(h, path, { token: "member-token", headers: city });
    assert.equal(fresh.body.version, version + 1);
    const approved = { ...approve, ifVersion: fresh.body.version };
    const results = await Promise.all([request(approved), request(approved)]);
    assert.ok(results.every(({ status }) => status === 200), JSON.stringify(results.map(({ status, body }) => ({ status, body }))));
    assert.ok(results.every(({ body }) => body.version === fresh.body.version + 1));
    const recorded = results[0].body.task;
    assert.equal(recorded.assignee, "moderator-1");
    assert.equal(recorded.status, "doing");
    const events = recorded.history.filter((entry: any) => entry.decision?.planId === assignment.planId);
    assert.equal(events.length, 1);
    assert.equal(events[0].by, "member-1");
    assert.equal(events[0].decision.expectedVersion, fresh.body.version);
    const audit = [...(h.fake.collections.get(COLLECTIONS.audit)?.values() || [])]
      .filter(({ data }) => (data.details as Record<string, unknown> | undefined)?.planId === assignment.planId);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].data.tenant, "org-a:common:city");

    const assigned = await api(h, contextPath, { token: "member-token", headers: city });
    assert.deepEqual(assigned.body.resources, [{ id: "moderator-1", name: "moderator-1", activeCount: 1 }]);
    assert.equal((await request({ ...approved, ifVersion: fresh.body.version + 1 })).body.error.code, "idempotency_key_reuse");
    const done = await request({ status: "done" });
    assert.equal(done.status, 200);
    const closed = await api(h, path, { token: "member-token", headers: city });
    assert.equal((await request({ ...approve, ifVersion: closed.body.version, decision: { ...assignment, planId: randomUUID() } })).status, 409);
    await grant(h, "moderator-1", { city: ["volunteer"] });
    const revoked = await api(h, contextPath, { token: "member-token", headers: city });
    assert.deepEqual(revoked.body.resources, []);
  } finally {
    await h.close();
  }
});
