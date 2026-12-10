# SynapseDX Platform as Code

[`synapsedx.json`](synapsedx.json) is the version-controlled declaration of the
default Base collections, event queue, and event stream used by the capabilities
service. It can initialize the same platform resources in another tenant.

Run these commands from the SynapseDX repo with SynapseOne CLI 0.14.0 or newer. The CLI uses its normal saved session or `SYNAPSEONE_BASE_URL` and
`SYNAPSEONE_API_KEY`. The credential must be bound to the deployment's Tier-1
account and have Base, Queue, and Stream read and write access. SynapseOne may
reserve the `synapsedx_` collection prefix for machine credentials. In that case,
use an account-level API key or service-account token.

```sh
npm run pac:validate
npm run pac:plan
npm run pac:apply
npm run pac:plan
```

When working from a SynapseOne checkout, set `SYNAPSEONE_CLI` to its
`tools/cli/bin/synapseone.js` executable. Arguments after `--` go to the
SynapseOne CLI, for example `npm run pac:plan -- --json`.

In SynapseDX Console, open **Admin → Settings → Platform as Code** to download
the same manifest. The card links to SynapseOne Console, where you can select
the file, preview, and apply using the destination credentials. For a
self-hosted console, set the SynapseDX console build variable
`VITE_SYNAPSEONE_CONSOLE_URL` to your SynapseOne Console origin.

Collection entries declare existence and preserve existing mappings and
descriptions. The event entries manage the queue retry/visibility settings and
stream retention. For deployments with custom `SYNAPSEDX_EVENTS_QUEUE` or
`SYNAPSEDX_EVENTS_STREAM`, use a copy of the manifest with those names and run
`synapseone pac plan --file <copy.json>` and `synapseone pac apply --file <copy.json>`.
Manage changes to the default manifest alongside the runtime settings in this
repo. Credentials belong in deployment secrets.
