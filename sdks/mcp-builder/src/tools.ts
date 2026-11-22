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
        widgets: { type: "array", maxItems: 60 },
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
        widgets: { type: "array", maxItems: 60 },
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
        search: { type: "string" },
      },
      required: ["id", "widgetId"],
      additionalProperties: false,
    },
  },
];

const GUIDE = `SynapseDX LCDP builder — business description to running app.

1. Understand the business (who, what page, which data, which actions).
   Ask for product (city = city operations, sos = emergency operations),
   audience (admin/member) and roles before creating anything.
2. builder_catalog — learn valid roles, catalog resources (keys only),
   widget types, limits and whether form execution is ready.
3. Draft widgets as declarative JSON:
   - text/metric/table/chart/list/map/kanban/timeline read through the
     catalog resource key. Columns are explicit field names. Never invent
     dataset ids, product URLs or SQL.
   - form declares typed fields + action (create/update/delete/execute)
     and stays read-only until bound to a protected same-organization
     workflow artifact (see builder_workflow_artifacts). Only declared
     fields are submitted; the server pins revision/checksum at publish.
4. builder_create_plugin, then builder_get_plugin to iterate,
   builder_update_plugin (current version required), builder_publish,
   builder_install (narrow roles if needed), builder_installed to verify
   the member view.
5. builder_build returns the immutable Tier-3 repository artifact
   (tracked plugins/**/*.plugin.json + checksum) for City/SOS sync.
6. Never report success without a 2xx response. A refused publish/build
   names the exact gate (unbound form, artifact drift, provenance):
   fix the draft and retry. Never widen roles or bypass gates client-side.`;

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
        ...(typeof args.search === "string" ? { search: args.search } : {}),
      });
    }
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
