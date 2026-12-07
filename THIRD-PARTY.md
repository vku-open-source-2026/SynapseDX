# Third-party components

Project source is licensed under Apache-2.0. The embedded font is listed below. Dependencies are
installed unmodified from public registries; their upstream licenses remain in
the lockfile metadata and are not relicensed by VKU.VIC.

The Tier-1 SDK is installed unmodified from the public npm registry as
`@synapseone/sdk@^0.9.1`; no vendored SDK tarball is used.

| Component | Version | License | Use |
|---|---|---|---|
| Node.js | 20+ | MIT-style | runtime for services and SDK |
| TypeScript | ^5.7.2 | Apache-2.0 | build-time compiler (all workspaces) |
| `@types/node` | ^22.10.2 | MIT | build-time types |
| `@types/express` | ^5.0.0 | MIT | build-time types |
| Express | ^4.21.2 | MIT | capabilities service and gateway HTTP boundary |
| `@synapseone/sdk` | ^0.9.1 (npm registry) | Apache-2.0 | Tier-1 Base/LDS/Queue/Stream/IAM/Workflow/Inference/Storage/Notifications access |
| CodeMirror (`codemirror`, `@codemirror/*`, `@lezer/*`, style-mod, w3c-keyname) | 6.x / lockfile | MIT | Studio syntax editor, language parsing and completion |
| React / React DOM | ^19.2.0 | MIT | console UI |
| Vite / Tailwind CSS / TanStack / Zustand | lockfile | MIT | console build, routing, state and styling |
| Leaflet | ^1.9.4 | BSD-2-Clause | workspace maps |
| Lucide React | ^0.554.0 | ISC and MIT (Feather portions) | console icons |
| nginx | 1.27-alpine | BSD-2-Clause | console static/proxy container |
| `nginx:1.27-alpine` base image packages | Alpine/musl/OpenSSL | MIT/BSD/Apache-2.0 | container runtime |
| Tesseract OCR (`tesseract-ocr`, Debian bookworm) | 5.3 | Apache-2.0 | OCR engine in the capabilities image, run as a separate process |
| Tesseract language data (`tesseract-ocr-eng`, `tesseract-ocr-vie`) | 4.1 | Apache-2.0 | English and Vietnamese OCR models |
| fflate | 0.8.2 | MIT | ZIP download for P.A.R.A folders in the console |
| Liberation Mono | 2.1.5 | SIL OFL-1.1 | embedded font subsets for Vietnamese DSS PDF reports; see `licenses/Liberation-Mono.txt` |
| image-size | 2.1.0 | MIT | Image dimensions and format validation for discussion attachments |
| WebP tools (webp, Debian bookworm) | 1.2 | BSD-3-Clause | Metadata-free WebP encoding of discussion attachments via cwebp |
| Leptonica (`liblept5`, Tesseract dependency) | 1.82 | BSD-2-Clause | image decoding for Tesseract |

The console is a React/Vite application served as static assets. CodeMirror
is loaded on demand in Studio; map rendering uses Leaflet. Geocoding is not bundled: an
operator-configured external provider is called server-side only when
`SYNAPSEDX_GEOCODER_BASE_URL` is set.

| Lightning CSS | build lockfile | MPL-2.0 | Console and SDK CSS build tooling |

The release does not bundle `node_modules`; `npm ci` resolves the exact
versions recorded in `package-lock.json`. Run `npm ls --all` and inspect each
package metadata before changing dependencies. No GPL, AGPL, LGPL, SSPL,
RSAL, BUSL, Hippocratic, Commons-Clause, PolyForm, Elastic or other
source-available dependency is part of the release tree. MPL-2.0 Lightning CSS
is build-only; its full text is in `licenses/MPL-2.0.txt` and source
availability is described in [`licenses/SOURCE-OFFER.md`](licenses/SOURCE-OFFER.md).
Concise notices are in
[`licenses/THIRD-PARTY-NOTICES.txt`](licenses/THIRD-PARTY-NOTICES.txt).

## Open Knowledge Reference

- **Xây dựng Hệ điều hành Doanh nghiệp số: Từ Tư duy đến Hành động (DX-OS)** — <https://opendigitransform.gitbook.io/dx-os>
  - License: Creative Commons Attribution 4.0 International ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode.vi))
  - Use: Methodological concepts (H-P-D-I, P.A.R.A, Poka-Yoke, and Executive DSS) are referenced and adapted into SynapseDX's Apache-2.0 software implementation. No endorsement by the licensor is implied.
