# SOS domain action bridge

## Purpose

Workspace forms must invoke Tier-3 business operations without receiving raw
Tier-2 dataset write authority. This bridge is generic in behavior: a product
resource/action is registered in `product-action-catalog.ts`, DX mints a
short-lived delegation token, and the owning Tier-3 service executes the
operation.

## Endpoint

`POST /v1/capabilities/workspace/products/sos/actions/:resource/:action`

Body: `target_id?`, `input?`, `expected_version?`, `idempotency_key?`.

The endpoint requires a verified human JWT, an SOS workspace membership, and a
registered action. API keys/machine credentials are rejected as actors.

## Delegation token

HS256, `iss=synapsedx`, `aud=synapsecity-sos`, subject, email, organization,
SOS role, one resource/action, `iat/exp/jti`. Lifetime is 30–300 s. The shared
secret is `SYNAPSEDX_SOS_DELEGATION_SECRET`.

The browser bearer and the DX machine credential are not forwarded. SOS
verifies the token and applies its own role/owner/dispatcher/state checks.

## Registration

`src/product-action-catalog.ts` is an explicit reviewed allowlist. Unknown
resources/actions fail closed. The SOS bundle validator maintains the same
allowlist in `scripts/lib/plugin-bundle.mjs`.

## Plugin binding

A form widget may carry:

```json
"productAction": { "resource": "tickets", "action": "accept" }
```

`workspace-plugins.ts` validates the binding; `routes/workspace-plugins.ts`
executes it through `callSosDomainAction`. A form cannot bind both a workflow
artifact and a productAction.

## Limitations

- Shared symmetric secret; no key-id/JWKS rotation yet.
- Catalog is code-reviewed, not self-service dynamic registration.
- No live DX→SOS staging test in this worktree.
