// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** A workspace sidebar row with an inline icon personalisation action. */
import { Pencil } from "lucide-react";
import { cn } from "../../lib/utils";
import type { WorkspaceIconName } from "../../lib/workspaceIcons";
import {
  WorkspaceIcon,
  useWorkspaceIconPreference,
  type WorkspaceIconEditorTarget,
} from "./WorkspaceIcon";

export function WorkspaceSidebarItem({
  active,
  href,
  icon,
  indent,
  itemKey,
  label,
  onEditIcon,
  onSelect,
  product,
  userKey,
}: {
  active: boolean;
  href?: string;
  icon: WorkspaceIconName;
  indent?: boolean;
  itemKey: string;
  label: string;
  onEditIcon: (target: WorkspaceIconEditorTarget) => void;
  onSelect: () => void;
  product: string;
  userKey: string;
}) {
  const { icon: resolvedIcon } = useWorkspaceIconPreference(
    userKey,
    product,
    itemKey,
    icon,
  );
  const content = (
    <>
      <WorkspaceIcon
        name={resolvedIcon}
        size={15}
        className="shrink-0"
        strokeWidth={1.9}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </>
  );
  return (
    <div className="group relative">
      {href ? (
        <a
          href={href}
          aria-current={active ? "page" : undefined}
          onClick={(e) => {
            if (
              e.ctrlKey ||
              e.metaKey ||
              e.shiftKey ||
              e.altKey ||
              e.button !== 0
            ) {
              return;
            }
            e.preventDefault();
            onSelect();
          }}
          title={`${label} — copy link or open in new tab`}
          className={cn(
            "workspace-nav-item workspace-nav-action",
            indent && "workspace-nav-indent",
            active && "workspace-nav-active",
          )}
        >
          {content}
        </a>
      ) : (
        <button
          type="button"
          aria-current={active ? "page" : undefined}
          onClick={onSelect}
          title={label}
          className={cn(
            "workspace-nav-item workspace-nav-action",
            indent && "workspace-nav-indent",
            active && "workspace-nav-active",
          )}
        >
          {content}
        </button>
      )}
      <button
        type="button"
        onClick={() =>
          onEditIcon({
            key: itemKey,
            label,
            fallback: icon,
            current: resolvedIcon,
          })
        }
        aria-label={`Change icon for ${label}`}
        title="Change icon"
        className={cn(
          "absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md",
          "text-dx-muted opacity-60 transition hover:bg-dx-surface hover:text-teal-600 hover:opacity-100",
          "focus-visible:bg-dx-surface focus-visible:text-teal-600 focus-visible:opacity-100",
          active && "opacity-80",
        )}
      >
        <Pencil size={11} aria-hidden="true" />
      </button>
    </div>
  );
}
