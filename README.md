<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/console/public/brand/logo-lockup-dark.png">
    <img src="apps/console/public/brand/logo-lockup-light.png" width="380" alt="SynapseDX">
  </picture>
</p>

<h3 align="center">Shared Tier-2 H-D-P-I capability contract and operator workspace</h3>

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

**SynapseDX** is the open-source Tier-2 capability layer connecting **SynapseOne** (Tier-1 PaaS) with Tier-3 domain applications (**SynapseCity** and **SynapseCitySOS**). It packages **H-D-P-I** (`Human → Data → Process → Intelligence`) capabilities—validated datasets, NGSI-LD open-data publication, PostGIS spatial queries, human-in-the-loop approvals, event feeds, OCR/RAG intelligence, and a unified multi-product workspace—while delegating all persistence and IAM to SynapseOne via `@synapseone/sdk`.

## Preview

| Live Capability Catalog (`synapsedx.sbs`) | Tier-2 API Documentation (`synapsedx.sbs/docs`) |
| :---: | :---: |
| ![SynapseDX Catalog](docs/screenshots/catalog-light.png) | ![SynapseDX Docs](docs/screenshots/docs-light.png) |

## Architecture & H-D-P-I Modules

```text
Tier 3 Products (SynapseCity, SynapseCitySOS)
   │  @synapsedx/capabilities (HTTPS / SSE)
   ▼
SynapseDX Gateway (:8082 host -> :8080 container, Rust/Axum)
   ├──► capabilities-service (:8082 internal, Node.js/TypeScript)
   └──► console (React + TanStack Router + Tailwind control plane & workspace)
   │  @synapseone/sdk
   ▼
SynapseOne Tier-1 PaaS (IAM, Base, LDS, Queue, Stream, Warehouse, OCS, Inference)
```

| Pillar | Capabilities |
| :--- | :--- |
| **Human (`H`)** | Delegated Tier-1 IAM sign-in/OIDC, server-derived RBAC (`admin`, `operator`, `moderator`, `manager`, `viewer`), unified inbox, workspace, and tasks. |
| **Data (`D`)** | Dataset lifecycle (`draft → published → revoked`), versioned records (`If-Match`), PostGIS spatial queries (`near`/`bbox`/`within`), NGSI-LD publication, DuckDB OLAP warehouse, and data quality review. |
| **Process (`P`)** | Human-in-the-loop (HITL) approvals, forms, projects, KPIs, deterministic resource assignment, cron/runner-leased jobs, and at-least-once event outbox. |
| **Intelligence (`I`)** | Grounded RAG assistant, governed AI agents, EOP draft orchestration, embeddings/decision routing, and document OCR queue. |

## Quickstart

### 1. Query the Live Public API (Zero Install)

Published datasets and health endpoints are accessible without credentials:

```bash
curl -s https://synapsedx.sbs/health
curl -s "https://synapsedx.sbs/v1/capabilities/datasets"
```

### 2. Self-Host with Docker Compose (Recommended)

Requires **Docker Engine 24+** and **Docker Compose v2.24+**. Point SynapseDX at the public demo (`https://api.synapseone.space`) or your own SynapseOne gateway:

```bash
git clone https://github.com/vku-open-source-2026/SynapseDX.git
cd SynapseDX
cp .env.example .env                 # set SYNAPSEONE_BASE_URL and SYNAPSEONE_API_KEY
export SYNAPSEDX_VERSION=v0.9.15     # or latest

docker compose pull
docker compose up -d --no-build
curl http://127.0.0.1:8082/health
```

### 3. Build from Source

Requires **Node.js 20+**, **Rust 1.82+** (for local gateway builds), and **Docker Compose v2.24+**:

```bash
cp .env.example .env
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
