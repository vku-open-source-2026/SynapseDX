<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/console/public/brand/logo-lockup-dark.png">
    <img src="apps/console/public/brand/logo-lockup-light.png" width="380" alt="SynapseDX">
  </picture>
</p>

<h3 align="center">Shared Tier-2 H-P-D-I capability contract and operator workspace</h3>

<p align="center">
  <a href="https://github.com/vku-open-source-2026/SynapseDX/actions/workflows/ci.yml"><img src="https://github.com/vku-open-source-2026/SynapseDX/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/vku-open-source-2026/SynapseDX/actions/workflows/release-images.yml"><img src="https://github.com/vku-open-source-2026/SynapseDX/actions/workflows/release-images.yml/badge.svg" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License"></a>
  <a href="https://www.npmjs.com/package/@synapsedx/capabilities"><img src="https://img.shields.io/npm/v/@synapsedx/capabilities" alt="npm SDK"></a>
</p>

<p align="center">
  <a href="https://synapsedx.sbs">Live Catalog</a> ·
  <a href="https://synapsedx.sbs/workspace">Operator Workspace</a> ·
  <a href="https://synapsedx.sbs/docs">Interactive API Docs</a> ·
  <a href="docs/API.md">API Specification</a>
</p>

---

**SynapseDX** is the open-source Tier-2 capability layer connecting **SynapseOne** (Tier-1 PaaS) with Tier-3 domain applications (**SynapseCity**, **SynapseCitySOS**, and custom vertical apps). It packages **H-P-D-I** (`Human → Process → Data → Intelligence`) capabilities—PARA Drive & knowledge collaboration, Poka-Yoke forms & human-in-the-loop approvals, validated PK/FK datasets, NGSI-LD open-data publication, PostGIS spatial queries, hash-chained cold audit, OCR/RAG/agent intelligence, and an isolated Tier-3 workspace runtime—while delegating all persistence and IAM to SynapseOne via `@synapseone/sdk`.

## Preview

| Live Capability Catalog (`synapsedx.sbs`) | Tier-2 API Documentation (`synapsedx.sbs/docs`) |
| :---: | :---: |
| ![SynapseDX Catalog](docs/screenshots/catalog-light.png) | ![SynapseDX Docs](docs/screenshots/docs-light.png) |

### Demo

![SynapseDX H-P-D-I capability hub, OCR pipeline, workflow DAG, LCDP Studio, and AI workspace demo](docs/demos/synapsedx.gif)

End-to-end screen recording (33.5s, 1280×720, English captions) with real interactions against `synapsedx.sbs`:
1. **Shared H-P-D-I Capability Hub (`/admin/modules`):** Traverse the 4-stage `H → P → D → I` capability flow and switch the target app selector between `SynapseCity` and `SynapseCity SOS`.
2. **Data Layer — OCR Business Pipeline (`/admin/modules#ocr`):** Inspect a Vietnamese directive template (`Công điện 06/CĐ-PCTT`), filter the extraction queue (`Công điện → Tasks`), and review `94% auto` field extraction, `Redact PII`, and `Duyệt nhanh` controls.
3. **Process Layer — Non-Linear Workflow DAG (`/admin/workflows`):** Open `city-incident-resolve` and inspect its conditional branching DAG (`Private sidecar exists?` → `Đúng` / `Sai` paths).
4. **Visual LCDP Studio → Live Workspace & Grounded AI (`/admin/workspaces` → `/workspace`):** Switch to `City incident desk`, inspect widget `Dữ liệu` / `Sự kiện` / `Bố cục` tabs, toggle `Preview`, then open the live **City Operations Command Center** and run **`Summarize this page`** in the grounded **AI Assistant** dock.

Full-quality video: [synapsedx.mp4](docs/demos/synapsedx.mp4) · Poster: [synapsedx-poster.png](docs/demos/synapsedx-poster.png). Recorded 2026-12-02 against `synapsedx.sbs`.

To try DSS with simulated work, switch **Nguồn** to **Dữ liệu demo** in the
City or SOS workspace. The scenario supplies a brief, a resource roster for
GRASP, and a sample HPDI radar. Live DSS displays the assessment shared to
that workspace.

To populate a PARA exercise folder, export `DX_DEMO_BASE_URL` and
`DX_DEMO_TOKEN` for the exercise organization, then run
`node scripts/seed-para-demo.mjs city` or `node scripts/seed-para-demo.mjs sos`.
Open the printed folder link and select **Hỏi Agent PARA**. The agent reads
Wiki pages, indexed knowledge, and UTF-8 TXT/Markdown files up to 64 KiB that
the caller can access in the selected folder tree. Citations open the source
in PARA.

## Architecture & H-P-D-I Modules

<p align="center">
  <img src="docs/screenshots/architecture-light.png" width="100%" alt="SynapseDX Tier-2 H-P-D-I Capability Architecture">
</p>

> **Zero-Inbound Deployment:** SynapseDX connects outbound to both planes of **SynapseOne (Tier 1)**—consuming backend primitives via `@synapseone/sdk` (`:8080`) and publishing `:8082` publicly over **SynapseDNS & Synapse Tunnel** (`synapseone tunnel run`) so operators and isolated Tier-3 apps reach `synapsedx.sbs` without opening inbound firewall ports.

| Pillar | Capabilities |
| :--- | :--- |
| **Human (`H`)** | Delegated Tier-1 IAM sign-in/OIDC, server-derived RBAC (`admin`, `operator`, `moderator`, `manager`, `viewer`), unified DX-Portal, P.A.R.A Drive & Wiki, Chat, Inbox, and Kanban tasks. |
| **Process (`P`)** | Poka-Yoke intake forms, human-in-the-loop (HITL) 4-eyes approvals, pinned workflow DAGs, projects, KPIs, timesheets, deterministic resource assignment, cron/runner-leased jobs, and outbox events. |
| **Data (`D`)** | Relational Core Datasets with PK/FK & Table Protection (`draft → published → revoked`, `If-Match`), PostGIS spatial queries (`near`/`bbox`/`within`), NGSI-LD publication, DuckDB OLAP & Executive DSS dashboards, data quality & auto-lineage, and cryptographic hash-chain cold vault / WORM snapshots. |
| **Intelligence (`I`)** | Grounded hybrid RAG assistant, bounded AI agents with HITL approval gates, EOP draft orchestration, embeddings/decision routing, and Tesseract document OCR queue. |

```mermaid
erDiagram
    Dataset ||..o{ CapabilityRecord : "datasetId"
    Dataset ||..o{ DatasetContract : "datasetId"
    lds_datasources |o..o{ Dataset : "ldsDatasourceId"
    WorkspacePlugin ||..o{ PluginRevision : "pluginId"
    WorkspacePlugin ||..o{ PublishedSnapshot : "pluginId"
    WorkspacePlugin ||..o{ WorkspaceInstall : "pluginId"
    WorkflowArtifact }o..o{ PublishedSnapshot : "widgets pin artifact revision"
    Dataset {
        string id
        string schemaVersion
        string status
        string reviewSnapshot
        string ldsDatasourceId
    }
    CapabilityRecord {
        string id
        string datasetId
        object data
        boolean published
    }
    DatasetContract {
        string id
        string datasetId
        number version
        object schema
        string primaryKey
        array foreignKeys
        array protectedColumns
        boolean enforceOnWrite
    }
    lds_datasources {
        text id PK
        text entity_type
        text default_visibility
    }
    WorkspacePlugin {
        string id
        string product
        number version
        number publishedVersion
    }
    PluginRevision {
        string id
        string pluginId
        number version
        string checksum
    }
    PublishedSnapshot {
        string id
        string pluginId
        number version
        array widgets "form artifact bindings"
    }
    WorkspaceInstall {
        string id
        string tenant
        string pluginId
    }
    WorkflowArtifact {
        string id
        string workflowId
        number revision
        string portableChecksum "bundle workflowRef"
    }
    ApprovalRequest {
        string id
        string tenant
        string action
        string entityId "scoped target ID"
        array decisions
    }
```

### Data Standards and Schema Constraints

| Standard | What it defines | Role in this repository |
| --- | --- | --- |
| [CAP](https://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html) | OASIS Common Alerting Protocol, a message format for exchanging emergency alerts. | Reference only. The SOS exercise flow reads a warning summary keyed by a `HazardAlert` entity ID. [Summary handling](apps/capabilities-service/src/routes/sos-response.ts#L43) |
| [NGSI-LD](https://www.etsi.org/deliver/etsi_gs/CIM/001_099/009/01.09.01_60/gs_CIM009v010901p.pdf) | ETSI context information model and API for entities, properties, and relationships. | DX publishes `recordId` and `data` as entity properties through SynapseOne’s SynapseLDS and serves the projection through its dataset entities API. [Publication mapping](apps/capabilities-service/src/publication.ts#L66) · [Entity endpoint](apps/capabilities-service/src/routes/datasets.ts#L453) |
| [SOSA](https://www.w3.org/TR/vocab-ssn/) | W3C Sensor, Observation, Sample, and Actuator vocabulary. | Reference only. |
| [GeoJSON](https://www.rfc-editor.org/rfc/rfc7946.html) | RFC 7946 format for geographic geometries and features. Positions put longitude before latitude. | The DX records API validates configured geometry on writes. Its spatial API delegates `near`, `bbox`, and `within` queries to SynapseOne’s SynapseBase and returns a `FeatureCollection`. [Write validation](apps/capabilities-service/src/routes/records.ts#L459) · [Spatial API](apps/capabilities-service/src/routes/spatial.ts#L156) |

A **standard** defines shared interoperability rules. A **schema** defines a record’s fields, types, and required values. A **constraint** is a rule enforced by the system.

In the admin console, use **Data contracts and quality** to edit a dataset's JSON Schema Draft 7 and declare primary keys, foreign keys, and immutable columns. The latest contract applies to record creation, replacement, bulk and CSV import, form submissions, OCR, and native SOS writes. Set `enforceOnWrite` to `false` for an advisory contract. Datasets gain payload constraints when a contract is configured. [Write enforcement](apps/capabilities-service/src/dataset-contracts.ts) · [API tests](apps/capabilities-service/src/data-insights.test.ts)

A primary key requires a nonempty scalar value unique to the dataset. Foreign keys match scalar values in the same tenant, using the target record ID by default. A target update or deletion that would leave a configured reference dangling is rejected. Retention purges skip referenced records. SynapseDX coordinates checks and writes using SynapseOne Faststore locks and stores records in SynapseBase. Contracts apply to subsequent writes. Existing records keep their stored values when a contract is saved.

## Quickstart

### 1. Query the Live Public API (Zero Install)

Published datasets and health endpoints are accessible without credentials:

```bash
curl -s https://synapsedx.sbs/health
curl -s "https://synapsedx.sbs/v1/capabilities/datasets"
```

### 2. Self-Host with Docker Compose (Recommended)

Requires **Docker Engine 24+** and **Docker Compose v2.24+**. Because **SynapseDX** (Tier 2) delegates all persistence, IAM, queues, object storage, and workflow execution to **SynapseOne** (Tier 1), you must provide a **SynapseOne API Key** (`SYNAPSEONE_API_KEY`) and configure `SYNAPSEONE_BASE_URL` in `.env`:

1. **Obtain a SynapseOne API Key:**
   - **Using the public Tier-1 cloud:** Sign in or register at [`cloud.synapseone.space`](https://cloud.synapseone.space), open **Keys**, and create an organization-scoped API key (`synapseone_...`).
   - **Using a self-hosted SynapseOne instance:** Open your local Admin Console (e.g., `http://localhost:3000`) and create an API key under **Keys**.

2. **Configure `.env` (`SYNAPSEONE_API_KEY` & `SYNAPSEONE_BASE_URL`):**

   ```bash
   git clone https://github.com/vku-open-source-2026/SynapseDX.git
   cd SynapseDX
   cp .env.example .env
   ```

   Edit `.env` for your Tier-1 target:

   ```dotenv
   # Required: Tier-1 service API key & organization slug
   SYNAPSEONE_API_KEY=synapseone_<your_tier1_api_key>
   SYNAPSEDX_AUTH_ORG_SLUG=<your_org_slug>

   # Case A — Default (connect to the public SynapseOne cloud):
   SYNAPSEONE_BASE_URL=https://api.synapseone.space

   # Case B — Self-hosted SynapseOne (override the base URL):
   # Point to your self-hosted Tier-1 HTTPS gateway (or http://host.docker.internal:8080
   # with ALLOW_LOCAL_DEPENDENCIES=true for local development on the same Docker host)
   # SYNAPSEONE_BASE_URL=https://api.your-synapseone-domain.example
   ```

3. **Start the stack:**

   ```bash
   export SYNAPSEDX_VERSION=v0.9.15     # or latest
   docker compose pull
   docker compose up -d --no-build
   curl http://127.0.0.1:8082/health
   ```

### 3. Build from Source

Requires **Node.js 20+**, **Rust 1.82+** (for local gateway builds), and **Docker Compose v2.24+**:

```bash
cp .env.example .env                 # set SYNAPSEONE_API_KEY (and SYNAPSEONE_BASE_URL if self-hosting Tier 1)
npm ci
npm run build
npm test
docker compose up -d --build
```

## Usage

### Install the Client SDK

```bash
npm install @synapsedx/capabilities
```

> A native async Rust client (`synapsedx`) is also available in [`sdks/capabilities-rust`](sdks/capabilities-rust).

### Datasets, Records & Optimistic Concurrency

Authenticate with a Tier-1 user Bearer token or a tenant-scoped `X-API-Key`:

```ts
import { CapabilitiesClient } from '@synapsedx/capabilities';

const dx = new CapabilitiesClient({
  baseUrl: 'https://synapsedx.sbs',
  apiKey: process.env.SYNAPSEONE_API_KEY, // or token: process.env.SYNAPSEONE_TOKEN
  product: 'city',
});

// 1. Register and publish an open dataset
const dataset = await dx.datasets.create({
  slug: 'city-sensors',
  name: 'Urban air-quality sensors',
  entityType: 'Sensor',
  license: 'PDDL-1.0',
  public: true,
  geo: { field: 'geometry' },
});
await dx.datasets.publish(dataset.id);

// 2. Create an idempotent record and update with version check
const record = await dx.records.create(
  dataset.id,
  { station: 'DN-AIR-01', pm25: 18.4, status: 'online' },
  { id: 'SENSOR_001', publish: true, idempotencyKey: 'sensor-001-init' }
);

await dx.records.update(
  dataset.id,
  record.id,
  { station: 'DN-AIR-01', pm25: 21.0, status: 'online' },
  { ifVersion: record.version }
);

// 3. Query filtered records
const page = await dx.records.query(dataset.id, {
  where: { status: 'online' },
  orderBy: 'updatedAt:desc',
  limit: 50,
});
```

## Repository Layout

```text
apps/gateway               Rust/Axum public API boundary (:8080 container / :8082 host)
apps/capabilities-service  Tier-2 capability backend built on @synapseone/sdk
apps/console               React SPA control plane and unified operator workspace
sdks/capabilities-js       @synapsedx/capabilities TypeScript/JavaScript SDK
sdks/capabilities-rust     synapsedx async Rust SDK
infra/                     Edge reverse-proxy snippets and deployment configs
docs/                      API specification, runner contract, and DX-OS tier model
```

The [Platform as Code manifest](infra/platform/README.md) manages the default
SynapseOne resources used by SynapseDX.

## Documentation & Testing

- [API Specification](docs/API.md) — full endpoint, pagination, concurrency, and error reference
- [Job Runner Contract](docs/RUNNER.md) — scheduled workflows and Tier-3 runner lease protocol
- [DX-OS Tier Model](docs/DX_OS_TIER_MODEL_2026-11-04.md) — 3-tier boundary, HITL contract, and OLP 2026 architecture
- [JavaScript SDK Guide](sdks/capabilities-js/README.md) · [Rust SDK Guide](sdks/capabilities-rust/README.md)

Run the offline contract test suites (uses an in-memory Tier-1 fake; no live credentials needed):

```bash
npm test
npm run build:sdk
```

## Contributing & License

Contributions are welcome—see [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md). Licensed under the [Apache License 2.0](LICENSE); see [NOTICE](NOTICE) and [THIRD-PARTY.md](THIRD-PARTY.md).

### Open Knowledge Attribution

Methodological concepts in SynapseDX (H-P-D-I capability spaces, P.A.R.A structure, Poka-Yoke forms, and Executive DSS) are referenced and adapted from the open resource *"Xây dựng Hệ điều hành Doanh nghiệp số: Từ Tư duy đến Hành động"* ([DX-OS GitBook](https://opendigitransform.gitbook.io/dx-os)), published under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/legalcode.vi). This software implementation is an independent adaptation under Apache-2.0 and does not imply endorsement by the licensor.
