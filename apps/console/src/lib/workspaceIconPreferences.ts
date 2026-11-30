// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Per-user, per-app workspace icon preferences.
 *
 * This is presentation state only. It lives in browser storage so a member can
 * personalise the sidebar without granting it access to plugin drafts or
 * business data. Only names from the curated icon registry are persisted.
 */
import { isWorkspaceIconName, type WorkspaceIconName } from "./workspaceIcons";

export const WORKSPACE_ICON_STORAGE_KEY = "synapsedx.workspace.icons.v1";
export const WORKSPACE_ICON_EVENT = "synapsedx:workspace-icons";

interface IconPreferenceStore {
  version: 1;
  users: Record<string, Record<string, Record<string, WorkspaceIconName>>>;
}

const EMPTY_STORE: IconPreferenceStore = { version: 1, users: {} };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeKey(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 160 &&
    value !== "__proto__" &&
    value !== "constructor" &&
    value !== "prototype"
  );
}

function sanitizeStore(value: unknown): IconPreferenceStore {
  if (!isPlainObject(value) || value.version !== 1 || !isPlainObject(value.users)) {
    return { ...EMPTY_STORE, users: {} };
  }
  const users: IconPreferenceStore["users"] = {};
  for (const [userKey, products] of Object.entries(value.users)) {
    if (!safeKey(userKey) || !isPlainObject(products)) continue;
    const cleanProducts: Record<string, Record<string, WorkspaceIconName>> = {};
    for (const [product, items] of Object.entries(products)) {
      if (!safeKey(product) || !isPlainObject(items)) continue;
      const cleanItems: Record<string, WorkspaceIconName> = {};
      for (const [itemKey, icon] of Object.entries(items)) {
        if (!safeKey(itemKey) || !isWorkspaceIconName(icon)) continue;
        cleanItems[itemKey] = icon;
      }
      if (Object.keys(cleanItems).length) cleanProducts[product] = cleanItems;
    }
    if (Object.keys(cleanProducts).length) users[userKey] = cleanProducts;
  }
  return { version: 1, users };
}

function readStore(): IconPreferenceStore {
  if (typeof window === "undefined") return { ...EMPTY_STORE, users: {} };
  try {
    const raw = window.localStorage.getItem(WORKSPACE_ICON_STORAGE_KEY);
    if (!raw) return { ...EMPTY_STORE, users: {} };
    return sanitizeStore(JSON.parse(raw));
  } catch {
    return { ...EMPTY_STORE, users: {} };
  }
}

function writeStore(store: IconPreferenceStore): void {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(store.users).length === 0) {
      window.localStorage.removeItem(WORKSPACE_ICON_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        WORKSPACE_ICON_STORAGE_KEY,
        JSON.stringify(store),
      );
    }
  } catch {
    // A blocked/quota-full storage area must never break workspace navigation.
  }
  window.dispatchEvent(new Event(WORKSPACE_ICON_EVENT));
}

export function getWorkspaceIconPreference(
  userKey: string,
  product: string,
  itemKey: string,
): WorkspaceIconName | null {
  if (!safeKey(userKey) || !safeKey(product) || !safeKey(itemKey)) return null;
  return readStore().users[userKey]?.[product]?.[itemKey] ?? null;
}

export function setWorkspaceIconPreference(
  userKey: string,
  product: string,
  itemKey: string,
  icon: WorkspaceIconName,
): void {
  if (
    !safeKey(userKey) ||
    !safeKey(product) ||
    !safeKey(itemKey) ||
    !isWorkspaceIconName(icon)
  ) {
    return;
  }
  const store = readStore();
  store.users[userKey] = store.users[userKey] ?? {};
  store.users[userKey][product] = store.users[userKey][product] ?? {};
  store.users[userKey][product][itemKey] = icon;
  writeStore(store);
}

export function resetWorkspaceIconPreference(
  userKey: string,
  product: string,
  itemKey: string,
): void {
  if (!safeKey(userKey) || !safeKey(product) || !safeKey(itemKey)) return;
  const store = readStore();
  const items = store.users[userKey]?.[product];
  if (!items || !(itemKey in items)) return;
  delete items[itemKey];
  if (Object.keys(items).length === 0) delete store.users[userKey][product];
  if (
    store.users[userKey] &&
    Object.keys(store.users[userKey]).length === 0
  ) {
    delete store.users[userKey];
  }
  writeStore(store);
}

export function subscribeWorkspaceIconPreferences(
  listener: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === WORKSPACE_ICON_STORAGE_KEY) listener();
  };
  window.addEventListener(WORKSPACE_ICON_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(WORKSPACE_ICON_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
