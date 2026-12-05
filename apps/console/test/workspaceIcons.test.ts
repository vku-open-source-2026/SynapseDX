// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  APP_WORKSPACE_ICONS,
  defaultWorkspaceIcon,
  isWorkspaceIconName,
  workspaceIconComponent,
  workspaceIconLabel,
  WORKSPACE_ICON_NAMES,
} from "../src/lib/workspaceIcons";
import {
  getWorkspaceIconPreference,
  resetWorkspaceIconPreference,
  setWorkspaceIconPreference,
  WORKSPACE_ICON_STORAGE_KEY,
} from "../src/lib/workspaceIconPreferences";

/** Vitest's jsdom environment needs Node 20+; keep this unit suite portable. */
class MemoryStorage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const memoryStorage = new MemoryStorage();
(globalThis as { window?: unknown }).window = {
  localStorage: memoryStorage,
  dispatchEvent: () => true,
};

describe("workspace icon defaults", () => {
  it("keeps City and SOS section icons product-specific", () => {
    expect(defaultWorkspaceIcon("section:tasks", "city")).toBe(
      "clipboard-check",
    );
    expect(defaultWorkspaceIcon("module:workspace", "sos")).toBe("book-open");
    expect(defaultWorkspaceIcon("section:inbox", "city")).toBe("inbox");
    expect(defaultWorkspaceIcon("section:inbox", "sos")).toBe("radio");
    expect(defaultWorkspaceIcon("section:forms", "sos")).toBe("shield-check");
    expect(defaultWorkspaceIcon("section:projects", "sos")).toBe("map");
  });

  it("gives each plugin page a meaningful tab icon", () => {
    expect(defaultWorkspaceIcon("page:city-incident-desk", "city")).toBe(
      "siren",
    );
    expect(defaultWorkspaceIcon("page:city-gis-workspace", "city")).toBe("map");
    expect(defaultWorkspaceIcon("page:sos-dispatch-board", "sos")).toBe(
      "radio",
    );
    expect(defaultWorkspaceIcon("page:sos-rescue-operations", "sos")).toBe(
      "life-buoy",
    );
    expect(defaultWorkspaceIcon("page:city-common-workspace", "city")).toBe(
      "compass",
    );
  });

  it("falls back safely for unknown pages and keys", () => {
    expect(defaultWorkspaceIcon("page:unknown-tab", "city")).toBe("file-text");
    expect(defaultWorkspaceIcon("section:unmapped", "city")).toBe("layout-grid");
    expect(defaultWorkspaceIcon("view:overview", "city")).toBe(
      "layout-dashboard",
    );
    expect(APP_WORKSPACE_ICONS).toEqual({
      dx: "layers",
      city: "building-2",
      sos: "siren",
    });
  });

  it("only exposes registered, labelled icons", () => {
    expect(WORKSPACE_ICON_NAMES).toContain("file-check");
    expect(isWorkspaceIconName("file-check")).toBe(true);
    expect(isWorkspaceIconName("not-an-icon")).toBe(false);
    expect(isWorkspaceIconName(null)).toBe(false);
    expect(workspaceIconLabel("file-check")).toBe("Approved form");
    expect(workspaceIconComponent("not-an-icon")).toBe(
      workspaceIconComponent("file-text"),
    );
  });
});

describe("workspace icon preferences", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("persists choices per member, app and item", () => {
    setWorkspaceIconPreference("org:1:alice", "city", "section:tasks", "target");
    setWorkspaceIconPreference("org:1:alice", "sos", "section:tasks", "radar");
    setWorkspaceIconPreference("org:1:bob", "city", "section:tasks", "wrench");

    expect(
      getWorkspaceIconPreference("org:1:alice", "city", "section:tasks"),
    ).toBe("target");
    expect(
      getWorkspaceIconPreference("org:1:alice", "sos", "section:tasks"),
    ).toBe("radar");
    expect(
      getWorkspaceIconPreference("org:1:bob", "city", "section:tasks"),
    ).toBe("wrench");
    expect(
      getWorkspaceIconPreference("org:2:alice", "city", "section:tasks"),
    ).toBeNull();
  });

  it("resets one item without touching siblings", () => {
    setWorkspaceIconPreference("alice", "city", "section:tasks", "target");
    setWorkspaceIconPreference("alice", "city", "section:inbox", "megaphone");
    resetWorkspaceIconPreference("alice", "city", "section:tasks");

    expect(
      getWorkspaceIconPreference("alice", "city", "section:tasks"),
    ).toBeNull();
    expect(
      getWorkspaceIconPreference("alice", "city", "section:inbox"),
    ).toBe("megaphone");
  });

  it("ignores unknown icon names and malformed storage", () => {
    setWorkspaceIconPreference(
      "alice",
      "city",
      "section:tasks",
      "not-an-icon" as never,
    );
    expect(
      getWorkspaceIconPreference("alice", "city", "section:tasks"),
    ).toBeNull();

    window.localStorage.setItem(WORKSPACE_ICON_STORAGE_KEY, "{broken");
    expect(
      getWorkspaceIconPreference("alice", "city", "section:tasks"),
    ).toBeNull();

    window.localStorage.setItem(
      WORKSPACE_ICON_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        users: {
          alice: {
            city: {
              "section:tasks": "radar",
              "section:inbox": "not-an-icon",
            },
          },
        },
      }),
    );
    expect(
      getWorkspaceIconPreference("alice", "city", "section:tasks"),
    ).toBe("radar");
    expect(
      getWorkspaceIconPreference("alice", "city", "section:inbox"),
    ).toBeNull();
  });
});
