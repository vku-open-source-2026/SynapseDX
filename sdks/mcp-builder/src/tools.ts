// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * MCP tool surface for the LCDP builder.
 *
 * Every tool is a thin, auditable wrapper over one Tier-2 workspace endpoint.
 * The builder never invents authorization, never calls Tier-1 or Tier-3, and
 * never touches a database: the capability service validates products, roles,
 * resources, workflow pins and installation state server-side.
 */
import { DxClient, DxError } from "./dxClient";

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const PRODUCT = { type: "string", enum: ["city", "sos", "dx"] };

export const TOOLS: ToolDef[] = [
  {
    name: "builder_guide",
    description:
      "How to turn a business description into a SynapseDX workspace plugin: widget palette, form rules, and the create -> publish -> install -> build workflow. Call this first.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_catalog",
    description:
      "Read the workspace catalog: products, valid roles, catalog resources (keys only), widget/action types, limits, and form-execution readiness gates.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_list_plugins",
    description: "List draft/published plugins for one product (city, sos or dx).",
    inputSchema: {
      type: "object",
      properties: { product: PRODUCT },
      required: ["product"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_get_plugin",
    description: "Read one plugin (draft view with version for optimistic updates).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", minLength: 8, maxLength: 64 } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_create_plugin",
    description:
      "Create a plugin draft from a business description. Widgets are declarative JSON only (text/metric/table/chart/list/map/kanban/timeline/form, plus layout widgets). Form widgets need a catalog resource and stay read-only until bound to a protected same-organization workflow artifact. Never invent dataset ids, URLs or SQL.",
    inputSchema: {
      type: "object",
      properties: {
        product: PRODUCT,
        name: { type: "string", minLength: 2, maxLength: 160 },
        slug: { type: "string", minLength: 2, maxLength: 64 },
        audience: { type: "string", enum: ["admin", "member"] },
        roles: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20 },
        widgets: { type: "array", maxItems: 192 },
      },
      required: ["product", "name", "audience", "roles", "widgets"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_update_plugin",
    description:
      "Update a plugin draft. Requires the current version (optimistic concurrency from builder_get_plugin). Product is immutable.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        version: { type: "number" },
        name: { type: "string" },
        slug: { type: "string" },
        audience: { type: "string", enum: ["admin", "member"] },
        roles: { type: "array", items: { type: "string" } },
        widgets: { type: "array", maxItems: 192 },
      },
      required: ["id", "version"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_publish",
    description: "Publish a plugin draft (immutable snapshot for members).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, version: { type: "number" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_unpublish",
    description: "Unpublish a plugin so members no longer see it.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, version: { type: "number" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_install",
    description: "Install a published plugin for the caller's organization (optionally narrowed roles).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        roles: { type: "array", items: { type: "string" } },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_uninstall",
    description: "Uninstall a plugin for the caller's organization.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_installed",
    description: "Preview the member view: published plugins installed for the caller's organization and roles.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_export",
    description: "Export the portable synapsedx-plugin bundle (published snapshot by default; draft:true for the authoring view).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        draft: { type: "boolean" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_build",
    description:
      "Build the immutable repository artifact for a Tier-3 product (City/SOS): the exact bundle the Tier-3 sync CLI validates. Refuses drafts.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_import",
    description: "Import a portable bundle as a new draft (never auto-installs).",
    inputSchema: {
      type: "object",
      properties: { bundle: { type: "object" } },
      required: ["bundle"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_workflow_artifacts",
    description:
      "List same-organization workflow artifacts available for binding form widgets (id, name, active state).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_delete",
    description:
      "Delete a plugin draft and its history. Requires the current version and refuses installed plugins — uninstall first. Irreversible.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, version: { type: "number" } },
      required: ["id", "version"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_duplicate",
    description: "Duplicate a plugin into a new draft (save as copy). The source is never modified.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        slug: { type: "string" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_revisions",
    description: "List the immutable revision history of a plugin.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_restore",
    description: "Restore a stored revision into a new draft version. History stays immutable.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, version: { type: "number" } },
      required: ["id", "version"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_preview_data",
    description:
      "Preview one draft widget's live data through the exact member read path before publishing. Read-only.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        widgetId: { type: "string" },
        limit: { type: "number" },
        offset: { type: "number" },
        search: { type: "string" },
        status: { type: "string" },
        sortBy: { type: "string" },
        sortDirection: { type: "string", enum: ["asc", "desc"] },
        action: { type: "string" },
      },
      required: ["id", "widgetId"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_access",
    description:
      "Read the caller's accessible workspace products, per-product roles, modules, and organization-admin status.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_import_bulk",
    description:
      "Import up to 30 portable plugin bundles as drafts in one call (per-item outcomes; never auto-installs).",
    inputSchema: {
      type: "object",
      properties: {
        bundles: {
          type: "array",
          minItems: 1,
          maxItems: 30,
          items: { type: "object" },
        },
      },
      required: ["bundles"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_provision",
    description:
      "Inspect dataset/resource readiness for a plugin draft or snapshot before publishing.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_list_members",
    description: "List organization workspace members and their per-product roles.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_set_member_roles",
    description:
      "Assign or update per-product roles (e.g. city/sos roles) for one member subject.",
    inputSchema: {
      type: "object",
      properties: {
        subject: { type: "string" },
        productRoles: {
          type: "object",
          additionalProperties: { type: "array", items: { type: "string" } },
        },
      },
      required: ["subject", "productRoles"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_workflow_readiness",
    description:
      "Check Tier-1 workflow SDK readiness, technical org identity, and credential-destination protection gates.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "builder_get_workflow_artifact",
    description:
      "Read one workflow artifact (scrubbed graph, version, protection status, and checksum).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_import_workflow_artifact",
    description:
      "Import a portable workflow bundle or clone a Tier-1 workflow into a protected same-organization workflow artifact.",
    inputSchema: {
      type: "object",
      properties: {
        bundle: { type: "object" },
        workflowId: { type: "string" },
        clone: { type: "boolean" },
        name: { type: "string" },
        description: { type: "string" },
        slug: { type: "string" },
        definition: { type: "object" },
        activate: { type: "boolean" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "builder_update_workflow_artifact",
    description:
      "Update a protected workflow artifact's name, description, graph definition, or activation state.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        version: { type: "number" },
        name: { type: "string" },
        description: { type: "string" },
        definition: { type: "object" },
        settings: { type: "object" },
        activate: { type: "boolean" },
        force: { type: "boolean" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_reconcile_workflow_artifact",
    description:
      "Reconcile a drifted or incomplete workflow artifact snapshot from its live Tier-1 workflow.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        version: { type: "number" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_export_workflow_artifact",
    description:
      "Export a portable, credential-scrubbed workflow artifact bundle with portable checksum.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "builder_workflow_artifact_versions",
    description: "List stored immutable revisions of a workflow artifact.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
];

const GUIDE = `SynapseDX LCDP builder — business description to running app (32 MCP tools).

1. Understand the business (who, what page, which data, which actions).
   Ask for product (city = city operations, sos = emergency operations),
   audience (admin/member) and roles before creating anything.
2. builder_access & builder_catalog — verify org-admin access, valid roles,
   catalog resources (keys only), widget types, limits (up to 64 visual widgets
   + 128 Studio action widgets = 192 entries), and workflow execution gates.
3. Draft widgets as declarative JSON:
   - text/metric/table/chart/list/map/kanban/timeline read through explicit
     query action widgets (action kind: query, mutation, openForm, board, export,
     navigate) bound to catalog resource keys. Never invent dataset ids, URLs or SQL.
   - form declares typed fields + action (create/update/delete/execute) and stays
     read-only until bound to a protected same-organization workflow artifact
     (inspect with builder_workflow_readiness / builder_workflow_artifacts, or
     author via builder_import_workflow_artifact / builder_update_workflow_artifact).
4. Lifecycle: builder_create_plugin (or builder_import_bulk for <=30 bundles),
   builder_get_plugin + builder_update_plugin (current version required),
   builder_preview_data (supports offset/status/sort/action) to test reads,
   builder_provision to verify backing datasets, then builder_publish,
   builder_install (plus builder_list_members / builder_set_member_roles),
   and builder_installed to verify the member view.
5. builder_build returns the immutable Tier-3 repository artifact
   (tracked plugins/**/*.plugin.json + checksum) for City/SOS sync.
6. Never report success without a 2xx response. A refused publish/build
   names the exact gate (unbound form, artifact drift, provenance):
   fix the draft and retry (or reconcile via builder_reconcile_workflow_artifact).`;

function argError(message: string): Error {
  const error = new Error(message);
  (error as { code?: string }).code = "invalid_arguments";
  return error;
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value) {
    throw argError(`"${key}" must be a non-empty string`);
  }
  return value;
}

export async function dispatch(
  client: DxClient,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case "builder_guide":
      return { guide: GUIDE };
    case "builder_catalog":
      return client.catalog();
    case "builder_list_plugins":
      return client.listPlugins(requireString(args, "product"));
    case "builder_get_plugin":
      return client.getPlugin(requireString(args, "id"));
    case "builder_create_plugin": {
      for (const key of ["product", "name", "audience", "roles", "widgets"]) {
        if (args[key] === undefined) throw argError(`"${key}" is required`);
      }
      if (!Array.isArray(args.roles) || !Array.isArray(args.widgets)) {
        throw argError('"roles" and "widgets" must be arrays');
      }
      const { ...input } = args;
      return client.createPlugin(input);
    }
    case "builder_update_plugin": {
      const id = requireString(args, "id");
      if (typeof args.version !== "number") {
        throw argError('"version" must be a number (from builder_get_plugin)');
      }
      const { id: _id, ...input } = args;
      return client.updatePlugin(id, input);
    }
    case "builder_publish": {
      const id = requireString(args, "id");
      return client.publishPlugin(
        id,
        typeof args.version === "number" ? args.version : undefined,
      );
    }
    case "builder_unpublish": {
      const id = requireString(args, "id");
      return client.unpublishPlugin(
        id,
        typeof args.version === "number" ? args.version : undefined,
      );
    }
    case "builder_install": {
      const id = requireString(args, "id");
      const roles = Array.isArray(args.roles)
        ? (args.roles as string[])
        : undefined;
      return client.installPlugin(id, roles);
    }
    case "builder_uninstall":
      return client.uninstallPlugin(requireString(args, "id"));
    case "builder_installed":
      return client.installed();
    case "builder_export": {
      const id = requireString(args, "id");
      return client.exportPlugin(
        id,
        args.draft === true ? true : undefined,
      );
    }
    case "builder_build":
      return client.buildPlugin(requireString(args, "id"));
    case "builder_import": {
      if (!args.bundle || typeof args.bundle !== "object") {
        throw argError('"bundle" must be the portable plugin bundle object');
      }
      return client.importPlugin(args.bundle);
    }
    case "builder_workflow_artifacts":
      return client.workflowArtifacts();
    case "builder_delete": {
      const id = requireString(args, "id");
      if (typeof args.version !== "number") {
        throw argError('"version" must be a number (from builder_get_plugin)');
      }
      return client.deletePlugin(id, args.version);
    }
    case "builder_duplicate": {
      const id = requireString(args, "id");
      const options: { name?: string; slug?: string } = {};
      if (args.name !== undefined) options.name = String(args.name);
      if (args.slug !== undefined) options.slug = String(args.slug);
      return client.duplicatePlugin(id, options);
    }
    case "builder_revisions":
      return client.listRevisions(requireString(args, "id"));
    case "builder_restore": {
      const id = requireString(args, "id");
      if (typeof args.version !== "number") {
        throw argError('"version" must be an existing revision number');
      }
      return client.restoreRevision(id, args.version);
    }
    case "builder_preview_data": {
      const id = requireString(args, "id");
      const widgetId = requireString(args, "widgetId");
      return client.previewWidgetData(id, widgetId, {
        ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
        ...(typeof args.offset === "number" ? { offset: args.offset } : {}),
        ...(typeof args.search === "string" ? { search: args.search } : {}),
        ...(typeof args.status === "string" ? { status: args.status } : {}),
        ...(typeof args.sortBy === "string" ? { sortBy: args.sortBy } : {}),
        ...(typeof args.sortDirection === "string"
          ? { sortDirection: args.sortDirection }
          : {}),
        ...(typeof args.action === "string" ? { action: args.action } : {}),
      });
    }
    case "builder_access":
      return client.access();
    case "builder_import_bulk": {
      if (!Array.isArray(args.bundles) || args.bundles.length === 0) {
        throw argError('"bundles" must be a non-empty array');
      }
      if (args.bundles.length > 30) {
        throw argError('"bundles" accepts at most 30 items per call');
      }
      return client.importPluginsBulk(args.bundles);
    }
    case "builder_provision":
      return client.provisionPlugin(requireString(args, "id"));
    case "builder_list_members":
      return client.listMembers();
    case "builder_set_member_roles": {
      const subject = requireString(args, "subject");
      if (
        !args.productRoles ||
        typeof args.productRoles !== "object" ||
        Array.isArray(args.productRoles)
      ) {
        throw argError('"productRoles" must be an object');
      }
      return client.setMemberRoles(
        subject,
        args.productRoles as Record<string, string[]>,
      );
    }
    case "builder_workflow_readiness":
      return client.workflowReadiness();
    case "builder_get_workflow_artifact":
      return client.getWorkflowArtifact(requireString(args, "id"));
    case "builder_import_workflow_artifact": {
      if (args.bundle !== undefined) {
        if (
          !args.bundle ||
          typeof args.bundle !== "object" ||
          Array.isArray(args.bundle)
        ) {
          throw argError('"bundle" must be a workflow bundle object');
        }
        return client.importWorkflowArtifact(args.bundle as Record<string, unknown>);
      }
      if (!args.workflowId && !args.definition) {
        throw argError(
          'provide "bundle", "workflowId", or "definition" to import a workflow artifact',
        );
      }
      return client.importWorkflowArtifact(args);
    }
    case "builder_update_workflow_artifact": {
      const id = requireString(args, "id");
      const { id: _id, ...input } = args;
      return client.updateWorkflowArtifact(id, input);
    }
    case "builder_reconcile_workflow_artifact": {
      const id = requireString(args, "id");
      return client.reconcileWorkflowArtifact(
        id,
        typeof args.version === "number" ? args.version : undefined,
      );
    }
    case "builder_export_workflow_artifact":
      return client.exportWorkflowArtifact(requireString(args, "id"));
    case "builder_workflow_artifact_versions":
      return client.listWorkflowArtifactVersions(requireString(args, "id"));
    default: {
      const error = new Error(`Unknown tool '${name}'`);
      (error as { code?: string }).code = "method_not_found";
      throw error;
    }
  }
}

export function toolErrorText(error: unknown): { text: string; isError: true } {
  if (error instanceof DxError) {
    const suffix = error.code ? ` (${error.code})` : "";
    const status = error.status ? ` [HTTP ${error.status}]` : "";
    return { text: `${error.message}${suffix}${status}`, isError: true };
  }
  const message = (error as Error)?.message || "The capability service refused the request.";
  const code = (error as { code?: string })?.code;
  return { text: code ? `${message} (${code})` : message, isError: true };
}
