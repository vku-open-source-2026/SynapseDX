// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** A workspace sidebar row with an inline icon personalisation action. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useAdminLang } from "../../lib/i18n-context";
import { Pencil } from "lucide-react";
import { LockedService } from "../LockedService";
import { cn } from "../../lib/utils";
import type { WorkspaceIconName } from "../../lib/workspaceIcons";
import {
  WorkspaceIcon,
  useWorkspaceIconPreference,
  type WorkspaceIconEditorTarget,
} from "./WorkspaceIcon";

export function WorkspaceSidebarItem({
  active,
  badge,
  disabled,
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
  badge?: string;
  disabled?: boolean;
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
  const uiCopy = useWorkspaceText();
  const lang = useAdminLang();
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
      {badge ? (
        <span className="shrink-0 rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
          {badge}
        </span>
      ) : null}
    </>
  );
  if (disabled) {
    return (
      <LockedService label={label} className="px-2.5 py-1.5 text-xs text-dx-muted">
        {content}
      </LockedService>
    );
  }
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
        aria-label={lang === "vi" ? `Đổi biểu tượng cho ${label}` : `Change icon for ${label}`}
        title={uiCopy("Change icon")}
        className={cn(
          "absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md",
          "text-dx-muted opacity-0 transition group-hover:opacity-100 hover:bg-dx-surface hover:text-teal-600",
          "focus-visible:bg-dx-surface focus-visible:text-teal-600 focus-visible:opacity-100",
        )}
      >
        <Pencil size={11} aria-hidden="true" />
      </button>
    </div>
  );
}
