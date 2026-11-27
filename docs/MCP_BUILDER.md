# MCP builder for Workspace Studio (Tier 2)

Local MCP server that plugs an AI coding assistant (opencode, Claude Code,
Cursor, …) into the LCDP workspace builder — the same idea as a Figma MCP:
the designer describes the business, the AI drafts the declarative page, and
the organization admin reviews, publishes, installs and builds through the
normal Tier-2 gates.

## Where it lives

- Server: `sdks/mcp-builder` (`synapsedx-mcp-builder`, stdio, zero runtime
  dependencies, Node 20+).
- Agent playbook: `sdks/mcp-builder/SYSTEM_PROMPT.md` (also served live by the
  `builder_guide` tool).
- opencode wiring: `sdks/mcp-builder/opencode.example.json`.
- Console entry: `/admin/workspaces` → "AI builder via MCP" card (copyable
  config, token guidance).

## Tier boundary

The MCP server is a **Tier-2 client** (same standing as a Tier-3 product):

- calls only the public Tier-2 API, default `https://synapsedx.sbs`;
- never imports `@synapseone/sdk`, never touches Tier-1 ports or databases;
- never calls Tier-3 backends; `builder_build` returns a repository artifact
  for the Tier-3 sync CLI, not a runtime call.

Authorization stays server-owned: org-admin gate, roles, workflow pins and
installation state are verified by the capability service on every call. The
builder cannot widen them.

## Prerequisites

1. A SynapseDX organization and a verified organization admin account.
2. A credential for the MCP process: an **org-admin user JWT**
   (`SYNAPSEDX_TOKEN`, obtained from a console login session). Runtime tokens
   from the Tokens tab do NOT work here — they are read-only layout tokens,
   and the builder surface requires a verified user bearer token
   (`user_token_required` otherwise). Never commit the credential.
3. `npm run build` inside `sdks/mcp-builder`.

## Configure the client

Copy `opencode.example.json` to `opencode.json`, fix the absolute `dist/index.js`
path, paste the credential, and restart the AI client. Claude Code / Cursor
accept the same stdio command as a local MCP server.

## Tool surface (32 MCP tools)

- Core & discovery (3): `builder_guide`, `builder_catalog`, `builder_access`
  (accessible products, per-product roles, modules, org-admin status).
- Plugin authoring & lifecycle (19): `builder_list_plugins`,
  `builder_get_plugin`, `builder_create_plugin`, `builder_update_plugin`,
  `builder_publish`, `builder_unpublish`, `builder_delete`,
  `builder_duplicate`, `builder_revisions`, `builder_restore`,
  `builder_install`, `builder_uninstall`, `builder_installed`,
  `builder_export`, `builder_build`, `builder_import`,
  `builder_import_bulk` (up to 30 bundles per call), `builder_provision`
  (dataset/resource readiness before publish), `builder_preview_data`
  (`limit`/`offset`/`search`/`status`/`sortBy`/`sortDirection`/`action`).
  `builder_create_plugin` / `builder_update_plugin` accept up to 192
  widget+action entries (64 visual widgets + 128 Studio action widgets).
- Member role management (2): `builder_list_members`,
  `builder_set_member_roles`.
- Workflow artifacts & readiness (8): `builder_workflow_artifacts`,
  `builder_workflow_readiness`, `builder_get_workflow_artifact`,
  `builder_import_workflow_artifact`, `builder_update_workflow_artifact`,
  `builder_reconcile_workflow_artifact`, `builder_export_workflow_artifact`,
  `builder_workflow_artifact_versions`.

Deliberately out of scope: runtime token minting (secrets must never pass
through an AI transcript) and direct form/business record mutations
(human-driven in /workspace).

## Demo script (5 minutes, presentation-ready)

1. Operator (Vietnamese, plain business language): "Đội kỹ thuật cần một trang
   trực: số sự cố đang mở, bảng sự cố theo trạng thái, và form tạo yêu cầu
   bảo trì cho tổ kỹ thuật."
2. Agent: `builder_guide` → `builder_access` → `builder_catalog` → asks
   product/audience/roles → `builder_create_plugin` (metric + table + unbound
   form draft). For bulk restores use `builder_import_bulk`; check backing
   datasets with `builder_provision` and member roles with
   `builder_list_members` / `builder_set_member_roles`.
3. Reviewer opens the draft in `/admin/workspaces`, binds the form to the
   protected workflow artifact (inspected/authored via
   `builder_workflow_artifacts` / `builder_get_workflow_artifact` /
   `builder_import_workflow_artifact` / `builder_update_workflow_artifact`,
   drift healed with `builder_reconcile_workflow_artifact`, gates checked with
   `builder_workflow_readiness`), `Publish` → `Install`.
4. Agent verifies with `builder_installed`, then `builder_build`: the immutable
   `plugins/<slug>.plugin.json` + checksum the Tier-3 CLI validates.
5. Close: "Mô tả nghiệp vụ → AI draft → low-code gates → Tier-3 artifact.
   Ship nhanh mà vẫn giữ kiểm soát: server xác thực mọi bước."

If a gate is closed (unbound form, SDK/org-readiness, artifact drift), the
tool says so with the exact requirement — demo that too: governance is the
feature.

## Security notes

- The token lives in the local MCP process environment, never in bundles,
  URLs or git. `builder_export`/`builder_build` strip tenant/token/server
  metadata by construction.
- Production requires HTTPS; local URLs are refused unless
  `ALLOW_LOCAL_DEPENDENCIES=true` (tests only).
- Token plaintext is shown once at mint; revoke it after the demo session.
