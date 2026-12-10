// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

const SESSION_KEY = 'synapsedx.console.session.v1';
const ALL = [
  'summary:read', 'datasets:read', 'records:read', 'datasets:write', 'datasets:delete',
  'records:write', 'events:read', 'events:flush', 'audit:read', 'moderation:read',
  'moderation:write', 'usage:read', 'settings:read', 'users:read', 'settings:write',
  'approvals:read', 'approvals:write',
];

const contexts = {
  admin: { isOrganizationAdmin: true, user: { id: 'admin-1', email: 'admin@example.com' }, tenant: 'org:demo', roles: ['admin'], permissions: ALL, auth: { kind: 'jwt', scopes: ['*'] } },
  operator: {
    user: { id: 'op-1', email: 'operator@example.com' }, tenant: 'org:demo', roles: ['operator', 'manager'],
    permissions: ['summary:read', 'datasets:read', 'records:read', 'datasets:write', 'datasets:delete', 'records:write', 'events:read', 'events:flush', 'audit:read', 'approvals:read', 'approvals:write'],
    auth: { kind: 'jwt', scopes: ['write'] },
  },
  moderator: {
    user: { id: 'mod-1', email: 'moderator@example.com' }, tenant: 'org:demo', roles: ['moderator', 'manager'],
    permissions: ['summary:read', 'datasets:read', 'records:read', 'moderation:read', 'moderation:write', 'events:read', 'audit:read', 'usage:read', 'settings:read', 'approvals:read', 'approvals:write'],
    auth: { kind: 'jwt', scopes: ['synapsedx:moderator', 'read'] },
  },
  manager: {
    user: { id: 'mgr-1', email: 'manager@example.com' }, tenant: 'org:demo', roles: ['manager'],
    permissions: ['summary:read', 'datasets:read', 'records:read', 'events:read', 'audit:read', 'usage:read', 'settings:read', 'approvals:read', 'approvals:write'],
    auth: { kind: 'jwt', scopes: ['read'] },
  },
};

const datasets = [
  { id: 'city-assets', name: 'City assets', slug: 'city-assets', entityType: 'CityAsset', license: 'PDDL-1.0', status: 'draft', public: true, reviewStatus: 'pending', updatedAt: '2026-11-04T10:00:00Z' },
  { id: 'city-incidents', name: 'City incidents', slug: 'city-incidents', entityType: 'CityIncident', license: 'PDDL-1.0', status: 'published', public: true, reviewStatus: 'approved', updatedAt: '2026-11-04T11:00:00Z' },
  { id: 'sos-events', name: 'SOS events', slug: 'sos-events', entityType: 'EmergencyEvent', license: 'CC-BY-4.0', status: 'revoked', public: false, reviewStatus: 'none', updatedAt: '2026-11-04T12:00:00Z' },
];

async function mockApi(page, context) {
  await page.route('**/health', (route) => route.fulfill({ json: { status: 'ok', dependencies: [] } }));
  await page.route('**/v1/capabilities/management/context', (route) => route.fulfill({ json: context }));
  await page.route('**/v1/capabilities/chat/rooms', (route) => route.fulfill({ json: { items: [], total: 0, totalUnread: 0 } }));
  let requireReview = false;
  await page.route('**/v1/capabilities/approvals**', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({ status: 201, json: { approval: { id: 'approval-1', status: 'pending' } } });
    }
    return route.fulfill({
      json: {
        items: [{ id: 'approval-1', title: 'Approve dispatch', module: 'sos.dispatch', action: 'dispatch.assign', requester: 'operator@example.com', requiredApprovals: 1, status: 'pending', decisions: [], createdAt: '2026-11-04T11:00:00Z', dueAt: '2026-11-05T11:00:00Z' }],
        total: 1,
      },
    });
  });
  await page.route('**/v1/capabilities/management/team**', (route) => {
    if (route.request().method() === 'POST') return route.fulfill({ json: { ok: true } });
    return route.fulfill({
      json: {
        org: 'org-a', account: 'acct-a',
        accounts: [{ id: 'acct-a', slug: 'prod', displayName: 'Prod' }],
        members: [
          { id: 'user-1', email: 'admin@example.com', displayName: 'Admin', roles: [{ id: 'role-admin', slug: 'admin' }] },
          { id: 'user-2', email: 'operator@example.com', displayName: 'Operator', roles: [] },
        ],
        roles: [{ id: 'role-admin', slug: 'admin' }, { id: 'role-operator', slug: 'operator' }],
        policies: [{ id: 'policy-1', name: 'read-only' }],
      },
    });
  });
  await page.route('**/v1/capabilities/management/settings', (route) => {
    if (route.request().method() === 'PATCH') requireReview = true;
    return route.fulfill({ json: { settings: { requireReview } } });
  });
  await page.route('**/v1/capabilities/management/summary', (route) => route.fulfill({
    json: {
      generatedAt: '2026-11-04T12:00:00Z',
      datasets: { total: 3, draft: 1, published: 1, revoked: 1, pendingReview: 1 },
      pendingEvents: 2,
      recentAudit: [{ id: 'a1', at: '2026-11-04T11:00:00Z', actor: 'operator@example.com', action: 'dataset.review.submit', datasetId: 'city-assets' }],
      roles: context.roles,
      permissions: context.permissions,
    },
  }));
  await page.route('**/v1/capabilities/management/review-queue**', (route) => route.fulfill({
    json: { items: datasets.filter((dataset) => dataset.reviewStatus === 'pending'), total: 1 },
  }));
  await page.route('**/v1/capabilities/datasets**', (route) => {
    const method = route.request().method();
    if (method === 'GET' && route.request().url().includes('limit=6')) {
      return route.fulfill({ json: datasets.filter((dataset) => dataset.status === 'published') });
    }
    if (method === 'GET') return route.fulfill({ json: datasets });
    return route.fulfill({ status: 201, json: { id: 'new-dataset' } });
  });
  await page.route('**/v1/capabilities/datasets/*/records**', (route) => route.fulfill({
    json: { items: [{ id: 'r1', data: { name: 'Asset A' }, version: 1, published: true, updatedAt: '2026-11-04T11:00:00Z' }], total: 1 },
  }));
  await page.route('**/v1/capabilities/events?**', (route) => route.fulfill({
    json: { items: [{ id: 'e1', event: { type: 'dataset.published', datasetId: 'city-incidents', at: '2026-11-04T11:00:00Z', correlationId: 'c1' } }], nextCursor: 'c1' },
  }));
  await page.route('**/v1/capabilities/audit?**', (route) => route.fulfill({
    json: { items: [{ id: 'a1', at: '2026-11-04T11:00:00Z', actor: 'operator@example.com', action: 'dataset.review.submit', datasetId: 'city-assets' }], total: 1 },
  }));
  await page.route('**/v1/capabilities/usage', (route) => route.fulfill({ json: { totals: { requests: 10, errors: 1 }, window: '24h' } }));
  await page.route('**/v1/capabilities/inbox', (route) => route.fulfill({ json: { items: [], total: 0, unread: 0 } }));
  await page.route('**/v1/capabilities/notification-preferences', (route) => route.fulfill({
    json: { preferences: { subject: 'admin-1', channels: ['inbox'], muted: false, digest: 'instant' } },
  }));
  await page.route('**/v1/capabilities/workspaces', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/workspaces/*/pages', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/capabilities/people', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/kpis', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/projects', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/project-capacity', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/v1/capabilities/forms', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/processes', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/process-instances', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/reports', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/dashboards', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/datasets?limit=1', (route) => route.fulfill({ json: datasets.slice(0, 1) }));
  await page.route('**/v1/capabilities/ocr/jobs', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/agents', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/agent-runs', (route) => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/v1/capabilities/rag/usage', (route) => route.fulfill({ json: { queries: 0, tokens: 0, costUsd: 0, noAnswer: 0 } }));
}

async function openAs(page, role, path = '/admin') {
  await page.addInitScript(({ key, value }) => {
    localStorage.setItem(key, JSON.stringify({ accessToken: 'playwright-token', refreshToken: '', obtainedAt: new Date().toISOString() }));
    void value;
  }, { key: SESSION_KEY, value: role });
  await mockApi(page, contexts[role]);
  await page.goto(path);
  await expect(page.locator('#page-title')).toBeVisible();
}

test('public visitor sees the catalog but no management navigation', async ({ page }) => {
  await mockApi(page, { roles: [], permissions: [], user: { id: 'anon' }, tenant: 'public', auth: { kind: 'none', scopes: [] } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'One contract for every domain product.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await expect(page.locator('[data-nav]')).toHaveCount(0);
});

test('dataset schema editor opens the selected contract and preserves its metadata', async ({ page }) => {
  await openAs(page, 'admin', '/admin/datasets');
  const initialSchema = {
    type: 'object',
    properties: { id: { type: 'string' }, asset_id: { type: 'string' } },
    required: ['id'],
    additionalProperties: false,
  };
  const metadata = {
    compatibility: 'backward',
    license: 'PDDL-1.0',
    semanticTypes: { id: 'identifier' },
    owner: 'City operations',
    sla: '24h',
    retentionDays: 120,
    primaryKey: 'id',
    foreignKeys: [{ field: 'asset_id', targetDatasetId: 'city-assets', targetField: 'id' }],
    protectedColumns: ['id'],
  };
  let current = { version: 3, schema: initialSchema, enforceOnWrite: false, ...metadata };
  const writes = [];
  await page.route('**/v1/capabilities/datasets/city-incidents/contract', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { contract: current } });
    const body = route.request().postDataJSON();
    writes.push(body);
    if (!body.schema.properties.id) {
      return route.fulfill({ status: 409, json: { error: {
        code: 'incompatible_schema',
        message: 'The required field id was removed.',
      } } });
    }
    current = { ...body, version: 4 };
    return route.fulfill({ status: 201, json: { contract: current } });
  });
  await page.route('**/v1/capabilities/datasets/city-incidents/quality', route =>
    route.fulfill({ json: { rules: null, latest: null } }));

  await page.getByRole('row', { name: /City incidents/ }).getByRole('link', { name: 'Schema', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Select dataset for quality check' })).toHaveValue('city-incidents');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Edit schema' }).click();
  const schema = page.getByRole('textbox', { name: 'JSON Schema' });
  const save = page.getByRole('button', { name: 'Save schema' });
  await expect(schema).toHaveValue(JSON.stringify(initialSchema, null, 2));
  const foreignKeys = page.getByRole('textbox', { name: 'Foreign keys (field:dataset:targetField per line)' });
  await expect(foreignKeys).toHaveValue('asset_id:city-assets:id');
  await expect(page.getByRole('checkbox', { name: 'Enforce schema and constraints on write' })).not.toBeChecked();

  await schema.fill('{invalid');
  await save.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter valid JSON.' })).toBeVisible();
  await expect(schema).toBeFocused();
  expect(writes).toEqual([]);

  const incompatible = JSON.stringify({ type: 'object', properties: { asset_id: { type: 'string' } } });
  await schema.fill(incompatible);
  await save.click();
  await expect(page.getByRole('alert').filter({ hasText: 'The required field id was removed.' })).toBeVisible();
  await expect(schema).toHaveValue(incompatible);
  await foreignKeys.fill('asset_id:city-assets:asset_code');
  const updatedSchema = { ...initialSchema, properties: { ...initialSchema.properties, note: { type: 'string' } } };
  await schema.fill(JSON.stringify(updatedSchema));
  await save.click();
  await expect(page.getByRole('heading', { name: 'v4 · backward' })).toBeVisible();
  await expect(schema).toHaveCount(0);
  expect(writes[1]).toEqual({
    ...metadata,
    ifVersion: 3,
    schema: updatedSchema,
    enforceOnWrite: false,
    foreignKeys: [{ field: 'asset_id', targetDatasetId: 'city-assets', targetField: 'asset_code' }],
  });
});

test('dataset schema editor can create the first contract', async ({ page }) => {
  await openAs(page, 'admin', '/admin/datasets');
  const schema = { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] };
  await page.route('**/v1/capabilities/datasets/city-assets/contract', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { contract: null } });
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ ifVersion: 0, schema, enforceOnWrite: true });
    return route.fulfill({ status: 201, json: { contract: { ...body, version: 1, compatibility: 'backward' } } });
  });
  await page.route('**/v1/capabilities/datasets/city-assets/quality', route =>
    route.fulfill({ json: { rules: null, latest: null } }));
  await page.getByRole('row', { name: /City assets/ }).getByRole('link', { name: 'Schema', exact: true }).click();
  await page.getByRole('button', { name: 'Create schema' }).click();
  const editor = page.getByRole('textbox', { name: 'JSON Schema' });
  await expect(editor).toHaveValue(JSON.stringify({ type: 'object', properties: {} }, null, 2));
  await editor.fill(JSON.stringify(schema));
  await page.getByRole('button', { name: 'Save schema' }).click();
  await expect(page.getByRole('heading', { name: 'v1 · backward' })).toBeVisible();
});

test('the schema editor flags affected records in red and retains a blocked migration draft', async ({ page }) => {
  await openAs(page, 'admin', '/admin/datasets');
  await page.setViewportSize({ width: 390, height: 844 });
  const apiPath = '**/v1/capabilities/datasets/city-assets/contract';
  const schema = { type: 'object', properties: { score: { type: 'integer' } }, required: ['score'] };
  const report = {
    checked: 2, invalid: 1, truncated: false,
    issues: [{ recordId: 'asset-001', messages: ['/score must be integer'] }],
  };
  let corrected = false;
  let saves = 0;
  await page.route(apiPath, route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { contract: { version: 1, compatibility: 'backward', schema: { type: 'object', properties: { score: { type: 'string' } } } } } });
    }
    saves++;
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ schema, ifVersion: 1, migration: true });
    return corrected
      ? route.fulfill({ status: 201, json: { contract: { ...body, version: 2 } } })
      : route.fulfill({ status: 409, json: { error: { code: 'contract_migration_blocked', details: report } } });
  });
  await page.route(`${apiPath}/preview`, route => {
    expect(route.request().postDataJSON()).toMatchObject({ schema, ifVersion: 1 });
    return route.fulfill({ json: { compatibility: { compatible: false, reason: 'The stored type changed.' }, report: corrected ? { ...report, invalid: 0, issues: [] } : report } });
  });
  await page.route('**/v1/capabilities/datasets/city-assets/quality', route => route.fulfill({ json: { rules: null, latest: null } }));
  await page.getByRole('row', { name: /City assets/ }).getByRole('link', { name: 'Schema', exact: true }).click();
  await page.getByRole('button', { name: 'Edit schema' }).click();
  const editor = page.getByRole('textbox', { name: 'JSON Schema' });
  const check = page.getByRole('button', { name: 'Check existing records' });
  const save = page.getByRole('button', { name: 'Save schema' });
  await editor.fill(JSON.stringify(schema));
  await check.click();
  const summary = page.getByRole('alert').filter({ hasText: 'Existing record check' });
  await expect(summary).toHaveClass(/text-red-800/);
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('asset-001');
  await expect(summary).toContainText('/score must be integer');
  await expect(summary.getByRole('link', { name: 'Open dataset records' })).toHaveAttribute('href', /dataset=city-assets/);
  expect(saves).toBe(0);
  await page.getByRole('checkbox', { name: 'Allow an incompatible schema migration' }).check();
  await save.click();
  await expect(summary).toContainText('asset-001');
  await expect(editor).toHaveValue(JSON.stringify(schema));
  await expect(page.getByRole('heading', { name: 'v1 · backward' })).toBeVisible();
  corrected = true;
  await check.click();
  await expect(summary).toContainText('Records with errors 0');
  await save.click();
  await expect(page.getByRole('heading', { name: 'v2 · backward' })).toBeVisible();
});

test('City workspace opens the SynapseCity sign-in and keeps its destination', async ({ page }) => {
  const destination = '/workspace?product=city&page=city-iot-network';
  const cityAdmin = { ...contexts.operator, roles: ['viewer'], isOrganizationAdmin: false };
  await page.addInitScript(() => localStorage.setItem('synapsedx.lang', 'en'));
  await mockApi(page, cityAdmin);
  await page.route('**/v1/capabilities/auth/login', route => route.fulfill({ json: { accessToken: 'city-admin-session' } }));
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({
    json: { products: ['city'], productRoles: { city: ['admin'] }, modules: [], isOrganizationAdmin: false },
  }));
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [] } }));

  await page.goto(destination);
  await expect(page.getByRole('heading', { name: 'Sign in to SynapseCity' })).toBeVisible();
  await page.locator('input[name="email"]').fill('city-admin@example.com');
  await page.locator('input[name="password"]').fill('test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const isDestination = url => url.pathname === '/workspace' &&
    url.searchParams.get('product') === 'city' && url.searchParams.get('page') === 'city-iot-network';
  await expect(page).toHaveURL(isDestination);

  await page.goto(`/login?${new URLSearchParams({ redirect: destination })}`);
  await expect(page).toHaveURL(isDestination);

  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to SynapseCity' })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === destination);
});

test('Authentik callback opens the City workspace', async ({ page }) => {
  const cityPath = '/workspace?product=city';
  const issuer = 'https://auth.synapseone.space';
  const cityAdmin = { ...contexts.operator, roles: ['viewer'], isOrganizationAdmin: false };
  await page.addInitScript(() => localStorage.setItem('synapsedx.lang', 'en'));
  await mockApi(page, cityAdmin);
  await page.route('**/v1/capabilities/auth/oidc/config', route => route.fulfill({
    json: { issuer, provider: 'authentik', synapseDxSsoAvailable: true },
  }));
  await page.route('**/v1/capabilities/auth/oidc/start?client=synapsedx', route => route.fulfill({
    json: { authorizeUrl: `${issuer}/authorize?state=mock-state`, state: 'mock-state' },
  }));
  await page.route(`${issuer}/authorize?state=mock-state`, route => route.fulfill({
    status: 302, headers: { location: new URL('/oidc/callback?code=mock-code&state=mock-state', page.url()).href },
  }));
  await page.route('**/v1/capabilities/auth/oidc/callback', route => {
    expect(route.request().postDataJSON()).toEqual({ client: 'synapsedx', code: 'mock-code', state: 'mock-state' });
    return route.fulfill({ json: { accessToken: 'city-sso-session' } });
  });
  await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({
    json: { products: ['city'], productRoles: { city: ['admin'] }, modules: [], isOrganizationAdmin: false },
  }));
  await page.route('**/v1/capabilities/workspaces/installed', route => route.fulfill({ json: { items: [] } }));

  await page.goto(cityPath);
  await page.getByRole('button', { name: 'Continue with Authentik' }).click();
  await expect(page).toHaveURL(url => url.pathname === '/workspace' && url.searchParams.get('product') === 'city');
});

for (const role of ['manager', 'operator', 'moderator']) {
  test(`${role} cannot navigate to organization administration`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('synapsedx.console.session.v1', JSON.stringify({accessToken:'test',refreshToken:'',obtainedAt:new Date().toISOString()})));
    await mockApi(page, contexts[role]);
    await page.route('**/v1/capabilities/workspaces/access', route => route.fulfill({ json:{products:[],productRoles:{},modules:[],isOrganizationAdmin:false} }));
    await page.goto('/admin/workspaces');
    await expect(page).toHaveURL(/\/workspace/);
    await expect(page.getByRole('heading', {name:'Home',exact:true})).toBeVisible();
    await expect(page.getByRole('heading', {name:'Workspace Studio'})).toHaveCount(0);
    await expect(page.getByRole('link', {name:'Administration'})).toHaveCount(0);
  });
}

test('administrator sees every management lane and action', async ({ page }) => {
  await openAs(page, 'admin');
  await expect(page.locator('.role-badge')).toHaveText('Administrator');
  for (const view of ['datasets', 'records', 'moderation', 'approvals', 'modules', 'team', 'events', 'audit', 'settings']) {
    await expect(page.locator(`[data-nav="${view}"]`)).toBeVisible();
  }
  await page.click('[data-nav="datasets"]');
  await expect(page.locator('[data-action="new-dataset"]')).toBeVisible();
  await expect(page.locator('[data-action="publish-dataset"]')).toHaveCount(2);
  await expect(page.locator('[data-action="revoke-dataset"]')).toHaveCount(1);
  await page.click('[data-nav="approvals"]');
  await expect(page.locator('[data-action="approval-approve"]')).toHaveCount(1);
  await page.click('[data-nav="team"]');
  await expect(page.locator('[data-action="assign-role"]')).toHaveCount(2);
  await expect(page.getByText('read-only')).toBeVisible();
});

test('mobile approvals keep actions visible and show decisions already recorded', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify({
    accessToken: 'test', refreshToken: '', obtainedAt: new Date().toISOString(),
  })), SESSION_KEY);
  await mockApi(page, contexts.admin);
  const pending = {
    module: 'city.operations', action: 'incident.authorize', requester: 'reporter@example.invalid',
    requiredApprovals: 2, status: 'pending', createdAt: '2026-11-04T11:00:00Z',
  };
  await page.route('**/v1/capabilities/approvals**', route => route.fulfill({ json: {
    items: [
      { ...pending, id: 'approval-voted', title: 'Street lighting approval', decisions: [{ actor: 'admin-1', decision: 'approve' }] },
      { ...pending, id: 'approval-new', title: 'Lighting schedule', decisions: [] },
    ], total: 2,
  } }));
  await page.route('**/v1/capabilities/ai/route', route => route.fulfill({ json: {} }));
  await page.goto('/admin/approvals');

  const voted = page.getByRole('listitem').filter({ hasText: 'Street lighting approval' });
  const fresh = page.getByRole('listitem').filter({ hasText: 'Lighting schedule' });
  await expect(voted.getByText('Your decision is recorded · 1 approval remaining')).toBeVisible();
  await expect(voted.locator('[data-action="approval-approve"]')).toHaveCount(0);
  await expect(voted.locator('[data-action="approval-reject"]')).toHaveCount(0);
  const approve = fresh.locator('[data-action="approval-approve"]');
  await expect(approve).toBeVisible();
  const box = await approve.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);

  await voted.getByRole('button', { name: 'Inspect' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Your decision is recorded · 1 approval remaining')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Approve request|Reject request/ })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();

  await approve.click();
  await expect(dialog.getByText('Chưa có kết quả duyệt trước từ Synapse Decision Engine.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Apply AI suggestion/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Approve request' })).toBeEnabled();
});

test('administrator can change the publication review policy', async ({ page }) => {
  await openAs(page, 'admin', '/admin/settings');
  const toggle = page.locator('#require-review');
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await page.click('[data-action="save-settings"]');
  await expect(page.getByText('Publication policy saved.')).toBeVisible();
  await expect(page.getByText('Review required')).toBeVisible();
});

test('administrator can download the managed SynapseDX platform manifest', async ({ page }) => {
  await openAs(page, 'admin', '/admin/settings');
  await expect(page.getByText('Platform as Code', { exact: true })).toBeVisible();
  const consoleLink = page.getByRole('link', { name: 'Open SynapseOne Console' });
  await expect(consoleLink).toHaveAttribute('href', /\/platform-as-code$/);
  const pending = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download SynapseDX manifest' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('synapsedx.json');
  const saved = await readFile(await download.path(), 'utf8');
  const managed = await readFile(new URL('../../../../infra/platform/synapsedx.json', import.meta.url), 'utf8');
  expect(JSON.parse(saved)).toEqual(JSON.parse(managed));
});

test('login form exchanges credentials and opens the administrator overview', async ({ page }) => {
  await page.route('**/v1/capabilities/auth/login', (route) => route.fulfill({
    status: 200,
    json: { accessToken: 'playwright-token', refreshToken: 'refresh' },
  }));
  await mockApi(page, contexts.admin);
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.fill('input[name="email"]', 'admin@example.com');
  await page.fill('input[name="password"]', 'secret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('.role-badge')).toHaveText('Administrator');
  await expect(page.getByRole('heading', { name: 'Govern the capability layer with evidence.' })).toBeVisible();
});

test('business modules expose every H/P/D/I lane with empty states', async ({ page }) => {
  await openAs(page, 'admin', '/admin/modules');
  const lanes = ['chat', 'inbox', 'workspace', 'drive', 'tasks', 'people', 'projects', 'forms', 'reports', 'quality', 'ocr', 'agents', 'assistant'];
  await expect(page.locator('[data-action="module-tab"]')).toHaveCount(lanes.length);
  for (const lane of lanes) {
    await expect(page.locator(`[data-action="module-tab"][data-id="${lane}"]`)).toBeVisible();
  }
  await page.click('[data-action="module-tab"][data-id="inbox"]');
  await expect(page.getByText('No inbox items yet')).toBeVisible();
  await page.click('[data-action="module-tab"][data-id="assistant"]');
  await expect(page.locator('#rag-form')).toBeVisible();
  await page.click('[data-action="module-tab"][data-id="reports"]');
  await expect(page.getByText('No reports yet')).toBeVisible();
});

test('mobile layout keeps navigation and the catalog usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAs(page, 'admin');
  const menu = page.getByRole('button', { name: 'Toggle navigation' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog');
  const close = drawer.getByRole('button', { name: 'Close navigation' });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(drawer.getByRole('button', { name: 'Sign out' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await drawer.getByRole('link', { name: 'Datasets', exact: true }).click();
  await expect(page.locator('#dataset-search')).toBeVisible();
});

test('wide credential tables scroll inside settings on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/v1/capabilities/management/api-keys**', route => route.fulfill({ json: {
    account: 'account-1', accounts: [{ id: 'account-1', displayName: 'Organization account' }],
    keys: [{ id: 'key-1', name: 'Integration key', prefix: 'fixture', scopes: ['workspace:review'], revokedAt: null }],
  } }));
  await openAs(page, 'admin', '/admin/settings');
  const table = page.getByRole('region', { name: 'Scrollable data table' });
  await expect(table.getByRole('cell', { name: 'Integration key' })).toBeVisible();
  await table.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.locator('#admin-main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('OCR lane uploads an image, runs the engine and lists the job', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('synapsedx.lang', 'en'));
  await openAs(page, 'admin', '/admin/modules');
  const calls = [];
  const job = {
    id: 'job-1', fileId: 'file-1', status: 'needs_correction', source: 'engine',
    engine: { name: 'tesseract', languages: 'vie+eng', durationMs: 407 },
    fields: [
      { name: 'Họ và tên', value: 'Nguyễn Thị Bình', confidence: 0.97, status: 'auto' },
      { name: 'Số tiền', value: '1.25O.000', confidence: 0.4, status: 'pending' },
    ],
  };
  let created = false;
  await page.route('**/v1/capabilities/files', (route) => {
    calls.push(`POST files ${route.request().postDataJSON().contentType}`);
    return route.fulfill({ status: 201, json: { id: 'file-1', upload: { method: 'PUT', url: '/v1/capabilities/files/file-1/content' } } });
  });
  await page.route('**/v1/capabilities/files/file-1/content', (route) => {
    calls.push(`${route.request().method()} content ${route.request().headers()['content-type']}`);
    return route.fulfill({ json: { id: 'file-1', size: 4 } });
  });
  await page.route('**/v1/capabilities/ocr/jobs', (route) => {
    if (route.request().method() === 'POST') {
      calls.push(`POST ocr ${route.request().postDataJSON().fileId}`);
      created = true;
      return route.fulfill({ status: 201, json: { job } });
    }
    return route.fulfill({ json: { items: created ? [job] : [], total: created ? 1 : 0 } });
  });
  await page.click('[data-action="module-tab"][data-id="ocr"]');
  await page.getByRole('tab', { name: /Tải ảnh quét/ }).click();
  await expect(page.getByText('No matching OCR records')).toBeVisible();
  await page.setInputFiles('#ocr-file', { name: 'phieu.png', mimeType: 'image/png', buffer: Buffer.from('fake') });
  await page.getByRole('button', { name: 'Read image' }).click();
  await expect(page.getByText('OCR read 2 fields; 1 need review.')).toBeVisible();
  await expect(page.getByText('tesseract vie+eng · 407 ms')).toBeVisible();
  await expect(page.getByText('Nguyễn Thị Bình').first()).toBeVisible();
  expect(calls).toEqual(['POST files image/png', 'PUT content image/png', 'POST ocr file-1']);
});

test('assistant shows whether the answer was written by the LLM and how it was retrieved', async ({ page }) => {
  await openAs(page, 'admin', '/admin/modules');
  await page.route('**/v1/capabilities/rag/query', (route) => route.fulfill({
    json: {
      answer: 'Rào chắn được dựng khi nước sông vượt 4,2 mét [1].', noAnswer: false, confidence: 0.8,
      citations: [{ index: 1, title: 'Quy trình ứng phó' }], generator: 'llm', retrieval: 'local/hash-48', model: 'liquid/lfm-2.5-2.6b:free',
    },
  }));
  await page.click('[data-action="module-tab"][data-id="assistant"]');
  await page.fill('#rag-question', 'Khi nào dựng rào chắn lũ?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByTestId('rag-provenance')).toHaveText('Written by liquid/lfm-2.5-2.6b:free from the cited sources · retrieval: keyword + hash');
  await expect(page.getByText('[1] Quy trình ứng phó')).toBeVisible();
});
