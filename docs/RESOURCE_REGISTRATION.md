# Workspace resource registration

Current state: `PRODUCT_RESOURCES` is a reviewed static allowlist in
`src/workspace-plugins.ts`. This pass added `tickets` and `damage` for SOS and
kept all existing built-ins. A dynamic self-service registration API has not
been implemented.

Security boundary: a resource key resolves to an exact dataset; browsers cannot
choose a dataset or URL. Unknown keys fail closed.
