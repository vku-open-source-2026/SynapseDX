# Changelog

All notable changes to SynapseDX are documented here. Entries follow the
Keep a Changelog format and version tags use Semantic Versioning.

## [Unreleased]

### Added
- **Dataset schema editor.** Open a dataset’s schema from the catalog and save
  a new contract version with its JSON Schema, keys, and protected columns.
  The editor preserves existing contract metadata and detects stale saves.
- **Platform as Code manifest.** Manage the default Base collections, Queue,
  and Stream topic in `infra/platform/synapsedx.json`. Download the manifest
  from the Admin Console or preview and apply it with SynapseOne CLI 0.14.0.
- **RFC 3161 timestamp display for evidence.** Signature records expose
  `timestampStatus`/`timestampGenTime`; the Drive signature panel shows TSA
  time and verification explains whether trusted time is present. A valid
  timestamp before revocation keeps historical evidence trusted; a late or
  missing token remains untrusted.
- **Evidence signatures on Tier-1 keys.** Files, legal dataset snapshots,
  reports, approvals and inline payloads can be signed through
  `POST /v1/capabilities/signatures`; verification re-reads the current object,
  reports `resource_changed` after tampering, and keeps a revocation trail.
  DSS period close signs both CSV and PDF artifacts idempotently, and the Drive
  file panel exposes sign/verify/revoke with the signer, timestamp and key.
  Private keys remain in SynapseOne IAM; Tier-2 stores only public envelopes.
- **Personalised workspace icons.** The SynapseDX Common workspace sidebar now
  gives every page, module and section tab a semantic icon, with distinct City
  and SOS defaults (Building versus Siren, company mailbox versus dispatch
  radio). Members can change a sidebar icon from its pencil action using a
  searchable, curated icon picker; choices are stored per member and app in
  browser storage, synchronised across tabs and never alter published plugins.
- **MCP builder for Workspace Studio.** `sdks/mcp-builder` is a local
  stdio MCP server (`synapsedx-mcp-builder`, zero runtime dependencies)
  exposing 20 `builder_*` tools (guide, catalog, plugin CRUD incl.
  delete/duplicate/revisions/restore, publish/unpublish, install/uninstall,
  installed preview, draft data preview, export, Tier-3 build, import,
  workflow artifacts) so an AI coding assistant (opencode, Claude Code,
  Cursor) can draft declarative workspace plugins from a business
  description. It is a Tier-2 client over public HTTPS only; every
  authorization decision stays server-owned. `/admin/workspaces` shows an
  "AI builder via MCP" card with a copyable `opencode.json` snippet and the
  `docs/MCP_BUILDER.md` demo guide.
- **Full setup guide.** `docs/SETUP.md` walks Tier 2 from zero to running:
  prerequisites, env, install/build/test, Compose run, Tier-1 dependency,
  verification, first login/admin, console tour, SDKs, MCP builder, Tier-3
  wiring, workflows, production deploy-from-source, troubleshooting.
- **Spatial record queries.** Datasets can bind `geo.field`; Tier-2 maintains a
  per-dataset SynapseBase PostGIS index and serves `near`, `bbox` and `within`
  with record-visibility re-checks, reindex/status and best-effort index sync.
  Map widgets expose **Search this area** using the same server-side index.
- **Live capability events (SSE).** `GET /v1/capabilities/events/stream`
  relays the Tier-1 stream with `Last-Event-ID`/`since`, real-tail start,
  heartbeats and bounded concurrency. The Rust gateway streams the body and the
  nginx layers are unbuffered.
- **Assignment optimization.** `POST /v1/capabilities/optimization/assign`
  provides deterministic capacity/skill/distance/cost matching with explicit
  unassigned reasons.
- **Plan orchestration.** `/v1/capabilities/plans` provides phased plans, CAS
  lifecycle, dependency-aware task status, grounded briefs and validated AI
  drafts with deterministic fallback.
- City/SOS now consume the Tier-2 spatial capability; SOS hazard streaming is
  woken by the Tier-2 SSE feed with a polling fallback.

### Fixed
- **Installed workspace workflow metadata.** The console now accepts the
  portable `workflowRef` that published snapshots may carry alongside a form's
  `workflowArtifactId`, ignores server-owned portable checksum pins and
  normalizes a legacy `sha256:` checksum prefix. This fixes the member
  workspace error `"workflowRef" is not allowed on a form widget` while
  retaining workflow names for ticket recommendations.
- Health probes keep their timeout timer referenced so Node 20 does not cancel
  an awaited probe before the timeout resolves.
- Spatial index headers are exposed through gateway CORS.
- A saved console session is verified before `/login` renders, then continues to
  the role-appropriate page (`/admin` for management roles, `/workspace` for
  members/volunteers). Public header/home links and the root route resolve the
  same destination instead of sending an authenticated member back to the
  login form or into the admin shell.
- The admin shell now refuses a verified member without a management role and
  shows a recoverable error boundary instead of a blank page. Wildcard member
  tokens are no longer projected as a management `viewer`; only verified
  organization administration or an explicit management scope opens the
  control plane.
- Organization-admin verification and IAM profile enrichment use a bounded
  short-TTL projection cache. Several console requests on one page no longer
  trigger repeated `/v1/auth/me` calls that hit the Tier-1 rate limit and made
  an administrator intermittently look unauthenticated.
- Workspace widget reads no longer list every installed plugin and snapshot per
  widget. Requested-install lookup, member roles, plugin/snapshot metadata and
  dataset metadata are read through short TTL caches invalidated by the
  corresponding mutations, preventing edge `503`/rate-limit failures on pages
  with many widgets.
- Portable plugin export/build now uses the workflow artifact's
  `portableChecksum` (credential-id independent) for `workflowRef.checksum`,
  while execution pins continue to use the deployed graph checksum. A bundle
  synced between DX deployments no longer carries an environment-specific
  checksum.

### Changed
- The public gateway is now a Rust/Axum service (`apps/gateway/src/main.rs`);
  it keeps the existing proxy, CORS, correlation-ID, timeout and header
  contract while the Docker image builds a release binary instead of Node.js.
- The workspace catalog now exposes the full City and SOS operational resource
  sets (`iotReadings`, `budgetTransactions`, `users`, `geofences`, `ingest`,
  `files`, `notifications`; `hazards`, `hazardIngest`, `mutualAid`) so the
  admin/member page catalog can bind every product-owned dataset.

### Added
- The low-code workspace builder can build a published plugin into a
  repository-tracked Tier-3 artifact (`GET /plugins/:id/build`): immutable
  published snapshot, canonical City/SOS provenance, pinned workflow reference
  checksum, deterministic bundle checksum, target metadata headers and audit.
  Export now defaults to the published snapshot; `?draft=1` is explicit.
  The console exposes **Build for Tier 3** and the JS SDK exposes
  `workspaces.buildPlugin()`.
- Warehouse capability now exposes dataset detail/delete, job detail/resume/delete,
  report edit/delete (blocked while a dashboard references the report), and
  dashboard detail/edit/delete. The manager studio can create/delete datasets,
  run/pause/resume/delete ETL jobs, and create/delete dashboards.
- OCR jobs now read the stored Tier-2 image and run Tesseract 5 (`vie+eng`)
  when no pre-extracted text is sent. Fields keep per-line bbox and
  confidence; Vietnamese labels are recognised. The engine runs one job at a
  time with one thread, a bounded queue (`429 ocr_busy`) and a timeout, so it
  costs no memory while idle. PDFs are refused (`415`); render pages first.
- The console OCR lane can upload an image and start a job; the assistant
  shows whether an answer was written by the LLM or quoted, and how sources
  were retrieved.
- Console public pages follow the SynapseOne/SynapseCity look: Vietnamese and
  English copy (Vietnamese by default), light/dark/system theme applied before
  first paint, Be Vietnam Pro type, a multi-column footer and a new About page
  (H-P-D-I groups, tier stack, releases, team and partners).
- The console shell (sidebar, top bar, footer, shared components) is
  translated and has a dark theme; inner pages get a dark fallback.

### Changed
- RAG retrieval uses Tier-1 embeddings when InferenceService reports a real
  model (`mock_mode: false`) and keeps the local hash otherwise; chunks record
  the `embeddingModel` they were indexed with and are only compared within it.
  Keyword matching is Unicode-aware (Vietnamese diacritics) and token-based.
- RAG answers are written by the Tier-1 LLM from the retrieved sources and are
  accepted only when every `[n]` citation points at a retrieved source;
  otherwise the extractive answer is returned. `generate: false` skips the
  LLM. Responses add `generator`, `retrieval` and `model`.
- OCR redaction also covers the per-line text kept for provenance.

## [0.6.1] - 2026-11-10

### Added
- Public GHCR images for `capabilities`, `gateway` and `console` with
  `vX.Y.Z`, `latest` and `sha-<commit>` tags, plus a self-host guide covering
  `docker compose pull` and building from source.

### Security
- Proxied identity responses (`register`, `login`, `refresh`, `auth/me`, OIDC
  callback) are passed through `redactCredentialFields()` so a `password_hash`
  from Tier-1 can never reach a browser, even against an older IAM build.

### Added
- **Public release files**: `POST /v1/capabilities/files` accepts
  `public: true` for credentials carrying `files:publish` (or platform admin),
  and `GET /v1/capabilities/public/files/:id[/content]` serves that object
  anonymously. Release artifacts still live in Tier-1 SynapseOCS through the
  Tier-2 files capability; clients never receive S3 credentials.
- `@synapsedx/capabilities@0.6.0` exposes `files.publicGet` and
  `files.publicDownload`, plus `public` metadata on file records.
- **LLM situation brief**: `POST /v1/capabilities/hazards/brief` summarises the
  live NCHMF/VNDMS feed with `[H1]` citations and a deterministic fallback when
  the provider is rate-limited. `@synapsedx/capabilities@0.5.1` exposes
  `hazards.brief`.
- `knowledge.query` accepts a trusted `context` block (current alerts) that is
  injected as system context, and returns source URLs/publication dates in
  citations. The SDK adds the optional `context` field.
- Tier-2 **KTTV capability**: NCHMF today-warning crawler and VNDMS public PDF
  ingestion, normalised hazards persisted in SynapseBase, a 30-minute scheduler
  and an admin-triggered run endpoint. Crawler state exposes last success,
  counts and source health; stale hazards are retired after a successful crawl.
- **Knowledge base** on Tier-1 SynapseBase: documents/chunks with hybrid
  pgvector search, graph entity expansion and grounded answers with citations.
  Historical VNDMS PDFs are indexed as first-class documents.
- `@synapsedx/capabilities@0.4.0` adds `knowledge` and `hazards` namespaces and
  is published to npm for Tier-3 consumers.

### Security
- PDF ingestion is restricted to an explicit NCHMF/KTTV/VNDMS host allowlist
  (`KNOWLEDGE_PDF_HOSTS`) with private-address DNS checks.
- The gateway host port is bound to 127.0.0.1 (`GATEWAY_HOST_PORT`), so the
  plaintext API is no longer reachable from the Internet; the public edge is
  the TLS nginx only.

### Changed
- Console rebuilt as a React SPA (Vite + TanStack Router + Tailwind v4, the
  City/SOS design system) replacing the static shell. Public catalog landing,
  split sign-in screen, `/admin` console routes (overview, datasets, records,
  moderation, approvals, modules, team, events, audit, settings), permission-
  driven sidebar, accessible modals, Playwright role-matrix E2E (9 tests) and
  Vitest unit tests. The Docker image builds the SPA with Vite and serves it
  via nginx with the same strict CSP.
- Tier-2 file bytes now use the SynapseOCS bucket SDK (`@synapseone/sdk@^0.8.0`)
  instead of the legacy default-bucket storage API; legacy objects are copied
  into OCS lazily on first read.
- The Tier-1 SDK is installed from the public npm registry; the temporary
  vendored tarball is removed.

### Added
- H/P/D/I capability modules: collaboration inbox/mentions/preferences and
  versioned PARA workspaces/wiki; people, KPIs, HITL timesheets; forms and
  versioned process definitions; projects with dependency-cycle rejection and
  HITL stage gates; permission-checked reports, dashboards and scheduled
  exports; dataset contracts, quality gates and lineage; OCR correction queue;
  governed agent registry with redacted traces and kill switch; grounded RAG
  assistant with citations and prompt-injection guardrails.
- Console "Modules" lane with inbox/preferences, workspace, people, projects,
  forms/process preview, reports/dashboards, quality, OCR, agents and assistant.

### Added
- Generic human-in-the-loop approvals (`/v1/capabilities/approvals`): tenant-scoped
  requests, approver roles, quorum, self-approval denial, cancellation and audit.
- Light, card-based management console aligned with the City/SOS visual language,
  plus account selection and role creation on Team.

### Security

- Tier-2 callers are authenticated by verifying their Tier-1 bearer/API key
  with IAM. The process service key is no longer a fallback for anonymous
  requests; private dataset metadata/records are tenant-scoped and writes need
  a write-capable scope (issue #1).
- Dataset revoke/unpublish now restricts every exported LDS attribute, deletes
  the datasource and clears `ldsDatasourceId`, so the direct Tier-1 public
  entity route can no longer read revoked data (issue #2).
- `records.create/update` honour the per-record `publish` tri-state, so a
  withheld record (e.g. citizen PII) is never projected, promoted later or
  re-projected by a republish (issue #25).

### Added

- Tier-2 management console (`cloud.synapsedx.sbs`) for administrators,
  operators, moderators and managers: login through the Tier-1 identity
  capability, dataset create/edit/publish/revoke/delete, record CRUD and bulk
  import, review queue, event feed, audit/usage and session settings.
- Management capability endpoints under `/v1/capabilities/management/*` with
  server-derived roles (`admin`, `operator`, `moderator`, `manager`, `viewer`)
  and an additive dataset review lane (`submit-review`, `approve`, `reject`,
  review audit). Publication remains a separate operator action.
- CI hardening: CodeQL (JS/TS), dependency review on pull requests, actionlint,
  CycloneDX SBOM artifacts, npm audit gate, Dependabot, PR template and
  concurrency/timeout controls.
- Per-dependency health/readiness (`/v1/capabilities/health|ready`) with status,
  latency and error codes; typed SDK `health()`/`ready()` (#30).
- Non-destructive capability event feed with cursor plus dataset outbox and
  `x-event-status: pending` on queue outages (#7, #6).
- Full identity/session capability over Tier-1 IAM: register, password
  login/change/forgot/reset, email verification, rotating refresh/logout,
  sessions, OIDC and delegated `/auth/exchange`, with organization and audience
  binding (#8).
- File capability over Tier-1 object storage: binary upload/download, metadata,
  SHA-256 checksums, tenant quotas, MIME/size limits, presigned URLs and upload
  completion (#9).
- Notification capability over Tier-1 notifications: reusable templates,
  send/status/cancel, per-tenant preferences/unsubscribe, idempotent fan-out
  and delivery receipts (#10).
- AI capability (chat/embeddings/decision/route/status) over Tier-1 inference
  (#11).
- Scheduled jobs with two executors: Tier-1 cron workflows and a Tier-3 runner
  lease contract (`lease`/heartbeat/complete), built-in `vndms.ingest`,
  `hazard.expire` and `report.generate` kinds, run-now, retry and dead-letter
  semantics (#26).
- Mutation audit and usage/audit projections (#18).
- Provider-neutral search/geocoding adapter with VietMap and generic REST
  presets, server-side key, normalized results and typed errors (#17).
- Typed SDK namespaces for auth/files/notifications/jobs-runner/geo plus binary
  upload/download (#8, #9, #10, #17, #26).
- Record delete/bulk/query, dataset delete, `retentionDays` and
  `purge-expired` (#29, #13).
- Idempotency keys and client-visible version preconditions (#6, #27).
- SDK delete/bulk/query/pagination/iterate/tenant/correlation/idempotency
  support and complete response/error types (#13).
- Contract tests for the capabilities service, gateway and SDK, plus CI
  workflow (#22).

### Changed

- Record IDs are preserved exactly and validated against the Tier-1 document-id
  grammar instead of being slugified (#3).
- Dataset lifecycle is an explicit state machine with idempotent publishes
  (#4).
- Dataset/record pagination uses Tier-1 Base queries with true totals,
  server-side filtering and no 500-document global scan (#5).
- Public entity responses propagate `Link rel="license"`, `X-LDS-License`,
  `X-LDS-Datasource`, `X-LDS-Total`, `X-LDS-Context`, `Cache-Control` and
  `X-Total-Count` (#12).
- Dataset license/schemaVersion/entityType are validated against the Tier-1 LDS
  catalog and semver rules (#23).
- CORS is a shared allow-list for City, SOS and the console origins with
  `Vary: Origin`, DELETE/PUT and idempotency/conditional headers (#16).
- Gateway streams raw bodies, forwards conditional/idempotency headers, applies
  an upstream timeout and uses the repository (not workspace parent) as the
  Docker build context (#21).
- Console nginx uses `#` comments, proxies `/health` and `/v1/capabilities` to
  the gateway, and escapes dataset metadata (XSS) (#15).
- Errors use a stable `{error:{code,message,requestId,details?}}` envelope;
  upstream paths are no longer exposed and unknown routes/methods return JSON
  (#19).

### Fixed

- Documentation now matches the implementation: dependency inventory, release
  status, ports, API reference and PATCH/publication semantics (#20).
- `@synapseone/sdk` temporarily resolves to the vendored Apache-2.0
  `0.8.0-dev.0` build because the registry `0.7.0` release predates the storage,
  notifications and typed identity/health APIs; replacement steps are in
  `docs/RELEASE.md` (#9, #10, #8).

## [0.1.0] - 2026-11-01

- Tagged the initial Tier-2 API surface and SDK source. The API was deployable
  as a source checkout; `@synapsedx/capabilities` was **not** published to npm
  and had no GitHub release. This entry is corrected from the earlier claim
  that the SDK was published.
- Added Apache-2.0 licensing and VKU.VIC attribution.

[Unreleased]: https://github.com/vku-open-source-2026/SynapseDX/compare/v0.1.0...HEAD
