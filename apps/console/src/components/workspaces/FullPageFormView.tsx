// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Full-page form view for wiki edit/create (and any form): large editor + back. */
import { useWorkspaceText } from "../../lib/workspace-copy";
import { ArrowLeft } from "lucide-react";

export function FullPageFormView({
  title,
  eyebrow,
  onBack,
  children,
  wide,
}: {
  title: string;
  eyebrow?: string;
  onBack: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex items-center gap-1.5 rounded-lg border border-dx-line px-2.5 py-1.5 text-xs font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg"
          >
            <ArrowLeft size={13} />
            {uiCopy("Quay lại")}
          </button>
          {eyebrow ? (
            <p className="text-[11px] font-semibold uppercase tracking-[.14em] text-teal-600">{eyebrow}</p>
          ) : null}
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-dx-fg">{title}</h1>
        </div>
      </div>
      <div className={wide ? "rounded-2xl border border-dx-line bg-dx-surface p-4 sm:p-6" : "rounded-2xl border border-dx-line bg-dx-surface p-4"}>
        <div className="[&_textarea]:min-h-[320px]">{children}</div>
      </div>
    </div>
  );
}
