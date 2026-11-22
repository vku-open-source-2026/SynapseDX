// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Minimal Tier-2 HTTPS client for the MCP builder.
 *
 * This mirrors the request semantics of `@synapsedx/capabilities` for the
 * workspace slice only (auth headers, correlation id, timeout, error
 * envelope). Management calls require a verified organization administrator
 * credential; the server owns every authorization decision.
 */
import type { BuilderConfig } from "./config";

export class DxError extends Error {
  status?: number;
  code?: string;
  requestId?: string;

  constructor(
    message: string,
    opts: { status?: number; code?: string; requestId?: string } = {},
  ) {
    super(message);
    this.name = "DxError";
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
  }
}

const BASE = "/v1/capabilities/workspaces";
const ARTIFACTS = "/v1/capabilities/workflow-artifacts";

export class DxClient {
  constructor(private readonly config: BuilderConfig) {}

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.timeoutMs,
    );
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    headers.set("accept", "application/json");
    if (this.config.token) {
      headers.set("authorization", `Bearer ${this.config.token}`);
    }
    if (this.config.apiKey) {
      headers.set("x-api-key", this.config.apiKey);
    }
    let requestId = "";
    try {
      requestId = `mcp-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 8)}`;
    } catch {
      requestId = "mcp-unknown";
    }
    headers.set("x-correlation-id", requestId);
    let response: Response;
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      throw new DxError(`synapsedx network ${path}: ${(error as Error).message}`, {
        requestId,
      });
    } finally {
      clearTimeout(timeout);
    }
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!response.ok) {
      const envelope =
        (body && typeof body === "object" ? (body as any).error : undefined) ||
        {};
      throw new DxError(
        envelope.message || `synapsedx ${response.status} ${path}`,
        {
          status: response.status,
          code: envelope.code,
          requestId: envelope.requestId || requestId,
        },
      );
    }
    return body as T;
  }

  catalog(): Promise<unknown> {
    return this.request<unknown>(`${BASE}/catalog`);
  }

  listPlugins(product: string): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins?product=${encodeURIComponent(product)}`,
    );
  }

  getPlugin(id: string): Promise<unknown> {
    return this.request<unknown>(`${BASE}/plugins/${encodeURIComponent(id)}`);
  }

  createPlugin(input: Record<string, unknown>): Promise<unknown> {
    return this.request<unknown>(`${BASE}/plugins`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updatePlugin(
    id: string,
    input: Record<string, unknown>,
  ): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}`,
      { method: "PUT", body: JSON.stringify(input) },
    );
  }

  publishPlugin(id: string, version?: number): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/publish`,
      { method: "POST", body: JSON.stringify(version === undefined ? {} : { version }) },
    );
  }

  unpublishPlugin(id: string, version?: number): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/unpublish`,
      { method: "POST", body: JSON.stringify(version === undefined ? {} : { version }) },
    );
  }

  installPlugin(id: string, roles?: string[]): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/install`,
      {
        method: "POST",
        body: JSON.stringify(roles && roles.length > 0 ? { roles } : {}),
      },
    );
  }

  uninstallPlugin(id: string): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/install`,
      { method: "DELETE" },
    );
  }

  installed(): Promise<unknown> {
    return this.request<unknown>(`${BASE}/installed`);
  }

  exportPlugin(id: string, draft?: boolean): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/export${draft ? "?draft=1" : ""}`,
    );
  }

  buildPlugin(id: string): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/build`,
    );
  }

  importPlugin(bundle: unknown): Promise<unknown> {
    return this.request<unknown>(`${BASE}/import`, {
      method: "POST",
      body: JSON.stringify(bundle),
    });
  }

  deletePlugin(id: string, version: number): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}`,
      { method: "DELETE", body: JSON.stringify({ version }) },
    );
  }

  duplicatePlugin(id: string, options?: { name?: string; slug?: string }): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/duplicate`,
      { method: "POST", body: JSON.stringify(options ?? {}) },
    );
  }

  listRevisions(id: string): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/revisions`,
    );
  }

  restoreRevision(id: string, version: number): Promise<unknown> {
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/revisions/${encodeURIComponent(String(version))}/restore`,
      { method: "POST" },
    );
  }

  previewWidgetData(
    id: string,
    widgetId: string,
    query?: { limit?: number; search?: string; action?: string },
  ): Promise<unknown> {
    const params = new URLSearchParams();
    params.set("limit", String(query?.limit ?? 25));
    if (query?.search) params.set("search", query.search);
    if (query?.action) params.set("action", query.action);
    return this.request<unknown>(
      `${BASE}/plugins/${encodeURIComponent(id)}/preview/widgets/${encodeURIComponent(widgetId)}/data?${params}`,
    );
  }

  workflowArtifacts(): Promise<unknown> {
    return this.request<unknown>(ARTIFACTS);
  }
}
