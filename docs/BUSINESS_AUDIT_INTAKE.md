# Business audit intake

## Endpoint

`POST /v1/capabilities/audit/events`

Create-only. Requires a product machine credential. No update/delete endpoint
exists. A repeated `eventId` returns `{idempotent:true}` and does not overwrite
the existing record.

## Envelope

`eventId`, `organizationId`, `product`, `entityType`, `entityId`, `action`,
`actor`, `actorType`, `actorAuthority`, `datasetId`, `recordId`,
`recordVersion`, `previousVersion`, `before`, `after`, `reason`, `evidence`,
`approvalRef`, `policyVersion`, `correlationId`, `at`, `outcome`.

The record is stored in the existing Tier-2 audit collection with `tenant`,
`actor`, `action`, `datasetId`, `recordId`, `correlationId` and `details`.
Existing `GET /v1/capabilities/audit` filters can query it.

## Guarantee

This is an append intake, not an atomic Tier-1 mutation+audit transaction. SOS
persists a durable audit obligation in the ticket record CAS and retries a
failed append. Tamper evidence is not implemented.
