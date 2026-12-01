# synapsedx-mcp-builder

Local MCP (Model Context Protocol) server for the SynapseDX low-code workspace
Studio. It lets an AI coding assistant (opencode, Claude Code, Cursor, …) build
workspace plugins from a business description — the "vibe + low-code" demo:
describe the operation, the AI drafts declarative widgets, and the reviewer
publishes/installs/builds through the normal Tier-2 gates.

## Tier boundary

This package is a **Tier-2 client**, like a Tier-3 product:

- calls only the public Tier-2 API (`https://synapsedx.sbs` by default);
- never imports `@synapseone/sdk`, never calls Tier-1 service ports;
- never touches a database, queue or Tier-3 backend;
- the capability service owns every authorization decision (admin gate,
  roles, workflow pins, installation state). The builder cannot widen them.

## Run

```bash
npm run build
SYNAPSEDX_BASE_URL=https://synapsedx.sbs \
SYNAPSEDX_API_KEY=<workspace-admin-api-key> \
  node dist/index.js
# legacy fallback: SYNAPSEDX_TOKEN=<org-admin-Bearer-JWT>
```

Environment:

| Variable | Default | Notes |
| --- | --- | --- |
| `SYNAPSEDX_BASE_URL` | `https://synapsedx.sbs` | Must be HTTPS. Local URLs need `ALLOW_LOCAL_DEPENDENCIES=true` (tests only). |
| `SYNAPSEDX_API_KEY` | — | Workspace-admin API key from Settings → API keys (preferred). |
| `SYNAPSEDX_TOKEN` | — | Legacy verified org-admin Bearer JWT fallback. |
| `SYNAPSEDX_TIMEOUT_MS` | `20000` | Per-request timeout, 1000–120000. |

## opencode

`opencode.example.json` (copy to `opencode.json`, replace the binary path and
paste a workspace-admin API key — never commit the real file):

```json
{
  "mcp": {
    "synapsedx-builder": {
      "type": "local",
      "command": ["node", "/absolute/path/to/sdks/mcp-builder/dist/index.js"],
      "environment": {
        "SYNAPSEDX_BASE_URL": "https://synapsedx.sbs",
        "SYNAPSEDX_API_KEY": "__PASTE_WORKSPACE_ADMIN_API_KEY__"
      },
      "enabled": true
    }
  }
}
```

Claude Code / Cursor accept the same shape as an MCP stdio server
(`synapsedx-mcp-builder -- SYNAPSEDX_API_KEY=…`).

## Tools (32)

Core & discovery (3): `builder_guide`, `builder_catalog`, `builder_access`.

Plugin authoring & lifecycle (19): `builder_list_plugins`,
`builder_get_plugin`, `builder_create_plugin`, `builder_update_plugin`,
`builder_publish`, `builder_unpublish`, `builder_delete`, `builder_duplicate`,
`builder_revisions`, `builder_restore`, `builder_install`, `builder_uninstall`,
`builder_installed`, `builder_export`, `builder_build`, `builder_import`,
`builder_import_bulk`, `builder_provision`, `builder_preview_data`.

Member role management (2): `builder_list_members`,
`builder_set_member_roles`.

Workflow artifacts & readiness (8): `builder_workflow_artifacts`,
`builder_workflow_readiness`, `builder_get_workflow_artifact`,
`builder_import_workflow_artifact`, `builder_update_workflow_artifact`,
`builder_reconcile_workflow_artifact`, `builder_export_workflow_artifact`,
`builder_workflow_artifact_versions`.

Deliberately out of scope (console/operator-owned): runtime token minting
(secrets must never pass through an AI transcript) and direct form/business
record mutations (human-driven in /workspace).

See `SYSTEM_PROMPT.md` for the business-to-plugin playbook the agent follows.

## Tests

```bash
npm test   # tsc + node --test (25 tests, no network)
```
