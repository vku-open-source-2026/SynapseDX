# SynapseDX setup guide — from zero to running Tier 2

This is the complete setup path for SynapseDX (Tier-2 reusable capabilities):
local development, Docker Compose self-hosting, first admin, verification,
SDKs, MCP builder, Tier-3 wiring and production deploy-from-source. It
assumes no prior state. For release mechanics see `docs/RELEASE.md`; for the
API surface see `docs/API.md`.

> Tier model: Tier 3 (City/SOS) → Tier 2 (this repo) → Tier 1 (SynapseOne).
> SynapseDX has no database, queue or identity store of its own — it needs a
> reachable Tier-1 gateway plus a scoped service credential.

## 0. What you will run

| Process | Source | Listens |
| --- | --- | --- |
| `gateway` (Rust/Axum) | `apps/gateway` | container `:8080`, host `127.0.0.1:8082` |
| `capabilities-service` (Node/Express) | `apps/capabilities-service` | container `:8082` (not published) |
| `console` (React/Vite, nginx) | `apps/console` | container `:80` (edge routes it) |

```text
browser/CLI/SDK ──HTTPS──▶ gateway:8080 ──▶ capabilities:8082 ──@synapseone/sdk──▶ Tier-1
```

## 1. Prerequisites

- Node.js 20+ and npm 10+ (services, SDKs, console, MCP builder).
- Rust 1.82+ with cargo (only to build/test `apps/gateway`; skip if you run
  the published image).
- Docker 24+ with Compose v2 (self-host / production).
- A reachable Tier-1 gateway: public `https://api.synapseone.space`, or a
  local SynapseOne stack. Production refuses `localhost`/private Tier-1 URLs.
- A Tier-1 **service credential** (API key or token with data-plane scopes
  such as `base:*`, `queue:*`, `lds:*`, `workflow:*`) — Tier-2's own Base /
  Queue / LDS / IAM access. Never a user password.
- An existing Tier-1 organization slug (all Tier-2 auth binds to it).

## 2. Clone and configure

```bash
git clone https://github.com/vku-open-source-2026/SynapseDX.git
cd SynapseDX
cp .env.example .env
```

Minimum `.env` for a working stack (see `.env.example` for the full list):

```env
SYNAPSEONE_BASE_URL=https://api.synapseone.space
SYNAPSEONE_API_KEY=<tier-1-service-api-key>
SYNAPSEDX_AUTH_ORG_SLUG=<your-tier-1-org-slug>   # required in production
SYNAPSEDX_AUTH_MODE=required
CORS_ORIGINS=https://synapsedx.sbs
```

Key rules (fail-fast, by design):

- `SYNAPSEONE_BASE_URL` must be public HTTPS. Local/test URLs start only
  with `ALLOW_LOCAL_DEPENDENCIES=true`, which is forbidden in production.
- `SYNAPSEDX_AUTH_ORG_SLUG` is required when `NODE_ENV=production`; there is
  no `"acme"` fallback.
- `SYNAPSEONE_API_KEY`/`SYNAPSEONE_TOKEN` is Tier-2's platform credential,
  never a fallback for anonymous callers. Keep `.env` mode `600`, never
  commit it (`.gitignore` covers `.env`, `.notes/`, `dist/`).

## 3. Install, build, test

```bash
npm install
npm run build            # all workspaces (service, console types, SDKs, MCP builder)
npm test                 # all workspace test suites
npm run workflows:validate   # validate git-managed workflow JSON (incl. MCP trigger)

# targeted:
npm run build:sdk && npm run test --workspace=@synapsedx/capabilities
npm run build --workspace=@synapsedx/mcp-builder
(cd apps/gateway && cargo test)   # Rust gateway, needs a toolchain
```

Expected: TypeScript compiles clean, all unit suites green, workflow JSON
valid. The MCP builder additionally runs a 24-step lifecycle E2E against a
throwaway fake Tier-2 (see `sdks/mcp-builder/README.md`) — no network needed.

## 4. Run with Compose

```bash
docker compose up -d --build        # gateway + capabilities + console
docker compose ps                   # all healthy
curl -fsS http://127.0.0.1:8082/health   # gateway health (loopback only)
curl -fsS http://127.0.0.1:8082/ready
```

Public exposure is an edge/reverse-proxy concern (TLS, DNS, rate limits),
exactly like the reference deployment where only the edge terminates
`:80`/`:443` and this gateway stays on loopback. Point your edge at:

- `/v1/*`, `/health`, `/ready` → `gateway:8080`
- `/` (console SPA) → `console:80`

Required secrets live in `.env` / your secret manager: service API
key/token, TLS material, and (optionally) `SYNAPSEDX_ADMIN_SUBJECTS`,
`SYNAPSEDX_TURNSTILE_SECRET_KEY`, `SYNAPSEDX_GEOCODER_API_KEY`.

## 5. Verify the stack

```bash
BASE=http://127.0.0.1:8082
curl -fsS $BASE/health
curl -fsS $BASE/v1/capabilities/health        # tier, version, dependency list
curl -fsS $BASE/v1/capabilities/warehouse/use-cases
```

All Tier-1-backed dependencies (`base`, `lds`, `queue`, `iam`, …) must report
`ok`. A `down` dependency means the Tier-1 URL or service credential is wrong —
fix `.env` and recreate `capabilities`, never patch code to skip the check.

## 6. First login and first admin

1. Register the operator account (console `/register`, or directly):
   `POST /v1/capabilities/auth/login` accepts `{email, password, orgSlug}`.
2. Make it an organization admin **one** of two ways:
   - grant org-admin in Tier-1 IAM (verified per request), or
   - list its Tier-1 user subject in `SYNAPSEDX_ADMIN_SUBJECTS`
     (comma-separated, operator bootstrap; never grants cross-tenant reads).
3. Log in at the console. Admin lanes (`/admin/*`, Workspace Studio) require a
   verified org admin; members/volunteers use `/workspace`.

Password changes use the session-authenticated
`/v1/capabilities/auth/password/change`; resets go through the Tier-1 reset
flow and revoke that user's sessions only.

## 7. Console tour (what lives where)

- `/admin/workspaces` — Workspace Studio: low-code page builder per product
  (`city`/`sos`/`dx`), organization install, members & roles, runtime tokens,
  plus the **AI builder via MCP** card (copyable `opencode.json`).
- `/admin/workflows` — Workflow Studio: review/version workflow artifacts that
  form widgets bind to (revision-pinned at publish).
- `/workspace` — member/volunteer runtime (role-filtered, server-side).
- `/admin/warehouse`, `/admin/modules` — OLAP datasets/reports and the H-D-P-I
  capability catalog.

## 8. SDKs

- **TypeScript** `@synapsedx/capabilities` (`sdks/capabilities-js`): the Tier-2
  client Tier-3 products consume. Default base `https://synapsedx.sbs`.
  Release runbook: `docs/RELEASE.md`.
- **Rust** `synapsedx` (`sdks/capabilities-rust`): async client for
  services/collectors.
- Rules: Tier-3 uses this SDK over public HTTPS only — never `@synapseone/sdk`,
  never a Tier-2 database, never a localhost/service-port URL.

## 9. MCP builder (AI + low-code)

`sdks/mcp-builder` is a local stdio MCP server with 20 `builder_*` tools
(guide, catalog, plugin CRUD, publish/unpublish/delete, duplicate,
revisions/restore, install/uninstall, member-view preview, export, Tier-3
build, import, draft data preview, workflow-artifact list). Full guide:
`docs/MCP_BUILDER.md`.

```bash
cd sdks/mcp-builder && npm run build
SYNAPSEDX_BASE_URL=https://synapsedx.sbs \
SYNAPSEDX_API_KEY=<workspace-admin-api-key> \
  node dist/index.js
```

Wire it into `opencode.json` (see `opencode.example.json`), restart the AI
client, and start with `builder_guide`. Deliberately out of scope: token
minting (secrets must not cross an AI transcript), member management, form
execution, workflow artifact authoring, dataset provisioning — those stay in
the console / operator hands.

## 10. Wire Tier-3 products

SynapseCity / SynapseCitySOS configure the **public** Tier-2 URL
(`https://synapsedx.sbs`) and call only the capabilities API/SDK. No shared
database, queue, user table or cross-product import between Tier-3 products.
Plugin bundles the Studio builds (`GET …/plugins/:id/build`) sync into each
product repo under `plugins/**/*.plugin.json` via its `scripts/plugin-bundle`
CLI (`check --require-checksum`, `sync`).

## 11. Workflows

Git-managed workflows live in `workflows/` (e.g. `mcp-docs-reader.json`,
exposing the `read_synapsedx_docs` MCP tool). Provision them through the
capabilities service with the Tier-1 SDK — never by calling SynapseOne from
Tier-3 code — then activate; the active `mcpTrigger` is served at Tier-1
`POST /mcp`. Validate before deploy: `npm run workflows:validate`.

## 12. Production deploy from source

Never deploy from registry images; build local source and recreate only the
affected service(s):

```bash
docker build -f apps/console/Dockerfile -t synapsedx-console:<tag> .
docker build -f apps/capabilities-service/Dockerfile -t synapsedx-capabilities:<tag> .
# gateway only with a Rust toolchain image context; see apps/gateway/Dockerfile

# pin the tags in your server-local override compose file, then:
docker compose -p synapsedx -f docker-compose.yml -f <override>.yml \
  up -d --no-deps --force-recreate console
```

Before recreating: tag the running image as `rollback-<date>`. After:
check container health, `GET /ready`, `GET /v1/capabilities/health`, and that
the served console bundle matches the local build. Roll back by restoring the
tag and recreating again. Data rollback is never needed for console/gateway;
capability data lives in Tier-1 and is untouched by image swaps — never
`compose down -v`, never delete volumes.

## 13. Troubleshooting

| Symptom | Cause → fix |
| --- | --- |
| Service refuses to boot (`SYNAPSEDX_AUTH_ORG_SLUG …`) | Org slug unset in production → set it, recreate `capabilities`. |
| `invalid_credential` / 503 `authentication_unavailable` | Tier-1 URL or service credential wrong → fix `.env`, recreate. |
| `user_token_required` / `workspace_api_key_required` on `/workspaces/*` | Use a verified org-admin user JWT or a workspace-admin API key created in Settings → API keys. Runtime/read-only/user-bound keys do not qualify. |
| `plugin_not_published` on build/sync | Draft edited after publish → republish; check revision pins. |
| `workflow_technical_identity_missing` / `canSubmit:false` | Per-org workflow identity or SDK gate closed → bind a protected artifact, verify readiness in Studio. |
| Console shows stale UI after deploy | Edge/proxy cached the old bundle → hard-reload; confirm the served asset hash changed. |
| `invalid_bundle` on import | Hand-edited JSON → re-export from Studio; imports are strict and always land as drafts. |

## 14. Security notes

- Production is fail-closed: HTTPS-only dependencies, required service
  credential, required org binding, scoped API keys (a key can never widen the
  caller's scopes).
- Gateway is the only public API; internal service ports stay unpublic.
- Secrets (service keys, tokens, geocoder/Turnstile keys) live in `.env` /
  secret manager with mode `600`. Never log, print, or commit them.
- The console never receives dataset ids, product URLs or SQL — only catalog
  keys. Bundles strip tenant/token/membership/server metadata by construction.
