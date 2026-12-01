# Organization API keys

SynapseDX manages long-lived machine credentials through Tier-1 IAM. The
console never stores plaintext secrets: Tier-1 returns a key once, and DX keeps
only non-secret governance metadata in its Tier-1-backed workspace collection.

## Create and revoke

1. Sign in as a verified organization administrator.
2. Open **Settings → API keys**.
3. Choose the organization account, a name, purpose and expiry.
4. Copy the key from the one-time dialog and store it in the deployment secret
   manager or process environment.
5. Revoke the key immediately if it is exposed or no longer needed.

Purposes:

| Purpose | Scopes | Use |
| --- | --- | --- |
| Plugin workspace admin only | `synapsedx:workspace:admin` | Layout/plugin management; no dataset data authority |
| Tier-3 service | `read`, `write` | City/SOS services calling Tier-2 datasets, records, files and telemetry |
| City + SOS unified | `*`, `synapsedx:workspace:admin` | One machine key for both product data and plugin administration |
| Custom | Explicit allowlist | Narrow operator-defined integrations |

Workspace-admin keys are account-level, organization-bound keys recorded by
DX. A user-bound key, a wildcard key without the marker, a read-only key, an
unregistered key or the configured process service credential cannot manage
workspace plugins. Machine keys do not create workspace memberships and cannot
submit human form actions.

## Tier-3 environment

```bash
SYNAPSEDX_BASE_URL=https://synapsedx.sbs
SYNAPSEDX_API_KEY=synapseone_...
```

The SynapseCity plugin CLI prefers `SYNAPSEDX_API_KEY` and sends it as
`X-API-Key`. `SYNAPSEDX_TOKEN` remains a legacy bearer-token fallback. The MCP
builder uses the same precedence and sends only one credential.

Do not pass keys as CLI arguments, put them in URLs, commit them, place them in
plugin bundles, or send them through chat/AI transcripts.

## Management API

All routes require a verified human organization-admin bearer session:

- `GET /v1/capabilities/management/api-keys?accountId=...`
- `POST /v1/capabilities/management/api-keys`
- `DELETE /v1/capabilities/management/api-keys/:keyId`

Create body:

```json
{
  "accountId": "<organization-account-id>",
  "name": "City plugin sync",
  "scopes": ["*", "synapsedx:workspace:admin"],
  "expiresInSeconds": 7776000
}
```

The create response contains `key.apiKey` once and is served with
`Cache-Control: no-store`. List/revoke responses contain metadata only.
