// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Workspace icon renderer, per-user preference hook and accessible picker. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  useState,
} from "react";
import { RotateCcw, Search } from "lucide-react";
import {
  WORKSPACE_ICON_OPTIONS,
  workspaceIconComponent,
  workspaceIconLabel,
  type WorkspaceIconName,
} from "../../lib/workspaceIcons";
import {
  getWorkspaceIconPreference,
  resetWorkspaceIconPreference,
  setWorkspaceIconPreference,
  subscribeWorkspaceIconPreferences,
} from "../../lib/workspaceIconPreferences";
import { useAuthStore } from "../../stores/authStore";
import { cn } from "../../lib/utils";
import { Modal } from "../Modal";
import { Button } from "../ui";

export interface WorkspaceIconEditorTarget {
  key: string;
  label: string;
  fallback: WorkspaceIconName;
  current: WorkspaceIconName;
}

export function WorkspaceIcon({
  name,
  size = 16,
  className,
  strokeWidth,
}: {
  name: string | null | undefined;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = workspaceIconComponent(name);
  return (
    <Icon
      size={size}
      className={className}
      strokeWidth={strokeWidth}
      aria-hidden="true"
      focusable="false"
    />
  );
}

/**
 * Preferences are scoped to the signed-in member and tenant. Logging out keeps
 * the member's own choices but never leaks them into another account's session.
 */
export function useWorkspaceIconUserKey(): string {
  const context = useAuthStore((state) => state.context);
  return context?.user?.id
    ? `${context.tenant ?? ""}:${context.user.id}`
    : "anonymous";
}

export function useWorkspaceIconPreference(
  userKey: string,
  product: string,
  itemKey: string,
  fallback: WorkspaceIconName,
): {
  icon: WorkspaceIconName;
  customized: boolean;
  setIcon: (icon: WorkspaceIconName) => void;
  resetIcon: () => void;
} {
  const stored = useSyncExternalStore(
    subscribeWorkspaceIconPreferences,
    () => getWorkspaceIconPreference(userKey, product, itemKey),
    () => null,
  );
  const setIcon = useCallback(
    (icon: WorkspaceIconName) =>
      setWorkspaceIconPreference(userKey, product, itemKey, icon),
    [userKey, product, itemKey],
  );
  const resetIcon = useCallback(
    () => resetWorkspaceIconPreference(userKey, product, itemKey),
    [userKey, product, itemKey],
  );
  return {
    icon: stored ?? fallback,
    customized: stored !== null,
    setIcon,
    resetIcon,
  };
}

export function WorkspaceIconDialog({
  open,
  onClose,
  itemLabel,
  value,
  fallback,
  onSelect,
  onReset,
}: {
  open: boolean;
  onClose: () => void;
  itemLabel?: string;
  value: WorkspaceIconName;
  fallback: WorkspaceIconName;
  onSelect: (icon: WorkspaceIconName) => void;
  onReset: () => void;
}) {
  const uiCopy = useWorkspaceText();
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);
  const needle = query.trim().toLowerCase();
  const options = needle
    ? WORKSPACE_ICON_OPTIONS.filter((option) =>
        `${option.name} ${option.label} ${option.keywords}`
          .toLowerCase()
          .includes(needle),
      )
    : WORKSPACE_ICON_OPTIONS;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={uiCopy("Change icon")}
      eyebrow={itemLabel ?? uiCopy("Workspace navigation")}
    >
      <div className="space-y-4">
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-500 dark:border-[#26354d] dark:bg-[#101a2a] dark:text-slate-400">
          <Search size={15} aria-hidden="true" />
          <input
            aria-label={uiCopy("Search icons")}
            className="w-full bg-transparent text-sm text-dx-fg outline-none"
            placeholder={uiCopy("Search icons…")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        <div
          role="group"
          aria-label={uiCopy("Available icons")}
          className="grid grid-cols-6 gap-2 sm:grid-cols-8 md:grid-cols-10"
        >
          {options.map((option) => {
            const selected = value === option.name;
            return (
              <button
                key={option.name}
                type="button"
                onClick={() => onSelect(option.name)}
                aria-label={`Use ${option.label} icon`}
                aria-pressed={selected}
                title={option.label}
                className={cn(
                  "group flex h-10 w-full items-center justify-center rounded-xl border transition-colors",
                  selected
                    ? "border-teal-500 bg-teal-50 text-teal-700 ring-2 ring-teal-500/30 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-300"
                    : "border-slate-200 bg-white text-slate-500 hover:border-teal-300 hover:bg-teal-50/60 hover:text-teal-700 dark:border-[#26354d] dark:bg-[#101a2a] dark:text-slate-400 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-300",
                )}
              >
                <option.Icon size={18} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        {options.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-dx-muted dark:border-[#2a3a52]">
            {uiCopy("No icon matches “")}{query.trim()}”.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-[#1f2c40]">
          <span className="flex items-center gap-2 text-xs text-dx-muted">
            <WorkspaceIcon name={fallback} size={14} />
            {uiCopy("Default:")}{" "} {workspaceIconLabel(fallback)}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onReset}
              disabled={value === fallback}
            >
              <RotateCcw size={14} />
              {uiCopy("Reset to default")}
            </Button>
            <Button type="button" variant="primary" onClick={onClose}>
              {uiCopy("Close")}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
