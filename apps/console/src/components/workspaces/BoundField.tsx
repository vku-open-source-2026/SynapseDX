// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { FileField } from "./FileField";
import { StructuredJsonField } from "./StructuredJsonField";
import { MarkdownView } from "./CollectionViews";
import { useQuery } from "@tanstack/react-query";
import { useContext, useRef } from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Table as TableIcon,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { WorkspaceActions } from "./WorkspaceActions";
import type { ReferenceOptions } from "../../lib/workspacesApi";
import { formatEnumLabel } from "../../lib/lcdpFormat";
import { inputClassName } from "../ui";
import type { WorkspaceField } from "../../lib/workspaces";

function MarkdownPreview({ text }: { text: string }) {
  return <MarkdownView text={text} />;
}

function MarkdownEditor({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <div className="space-y-2">
      <MarkdownToolbar textareaRef={ref} value={value} onChange={onChange} />
      <div className="grid gap-3 lg:grid-cols-2">
        <textarea
          id={id}
          aria-label="Nội dung markdown"
          rows={16}
          maxLength={50000}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          spellCheck
          ref={ref}
          className={`${inputClassName} min-h-[320px] font-mono leading-6`}
        />
        <div className="rounded-xl border border-dx-line bg-dx-subtle/40 p-4">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-dx-muted">
            Xem trước
          </p>
          {value.trim() ? (
            <MarkdownPreview text={value} />
          ) : (
            <p className="text-xs italic text-dx-muted">Nhập markdown bên trái để xem preview trực tiếp.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function MarkdownToolbar({
  textareaRef,
  value,
  onChange,
}: {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
}) {
  const apply = (before: string, after = "", placeholder = "", newLine = false) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value + (newLine ? "\n" : "") + before + placeholder + after);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const sel = value.slice(start, end) || placeholder;
    const insert = before + sel + after;
    const prefix = newLine && start > 0 && !value.slice(0, start).endsWith("\n\n") ? "\n\n" : newLine && start > 0 && !value.slice(0, start).endsWith("\n") ? "\n" : "";
    const next = value.slice(0, start) + prefix + insert + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + prefix.length + before.length + sel.length + after.length;
      el.setSelectionRange(pos, pos);
    });
  };
  const linePrefix = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value + "\n" + prefix + " ");
      return;
    }
    const start = el.selectionStart ?? 0;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const next = value.slice(0, lineStart) + prefix + " " + value.slice(lineStart);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length + 1, start + prefix.length + 1);
    });
  };
  const btn =
    "inline-flex items-center gap-1 rounded-md border border-dx-line bg-dx-surface px-2 py-1 text-[11px] font-semibold text-dx-fg hover:bg-dx-subtle";
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg border border-dx-line bg-dx-subtle/50 p-2">
      <button type="button" className={btn} title="Tiêu đề 1 (# )" onClick={() => linePrefix("#")}><Heading1 size={13} /> H1</button>
      <button type="button" className={btn} title="Tiêu đề 2 (## )" onClick={() => linePrefix("##")}><Heading2 size={13} /> H2</button>
      <button type="button" className={btn} title="Tiêu đề 3 (### )" onClick={() => linePrefix("###")}><Heading3 size={13} /> H3</button>
      <button type="button" className={btn} title="In đậm (**text**)" onClick={() => apply("**", "**", "in đậm")}><Bold size={13} /> Đậm</button>
      <button type="button" className={btn} title="In nghiêng (*text*)" onClick={() => apply("*", "*", "nghiêng")}><Italic size={13} /> Nghiêng</button>
      <button type="button" className={btn} title="Danh sách (- )" onClick={() => linePrefix("-")}><List size={13} /> List</button>
      <button type="button" className={btn} title="Danh sách số (1. )" onClick={() => linePrefix("1.")}><ListOrdered size={13} /> 1.</button>
      <button type="button" className={btn} title="Trích dẫn (> )" onClick={() => linePrefix(">")}><Quote size={13} /> Quote</button>
      <button type="button" className={btn} title="Code (`code`)" onClick={() => apply("`", "`", "code")}><Code size={13} /> Code</button>
      <button type="button" className={btn} title="Liên kết [text](url)" onClick={() => apply("[", "](https://)", "mô tả")}><LinkIcon size={13} /> Link</button>
      <button type="button" className={btn} title="Ảnh ![mô tả](url)" onClick={() => apply("![", "](https://)", "mô tả ảnh")}><ImageIcon size={13} /> Ảnh</button>
      <button type="button" className={btn} title="Chèn bảng" onClick={() => apply("\n| Cột 1 | Cột 2 |\n| --- | --- |\n| ", " |  |\n", "Nội dung", true)}><TableIcon size={13} /> Bảng</button>
      <button type="button" className={btn} title="Chèn sơ đồ workflow (cú pháp riêng, render thành diagram)" onClick={() => apply('\n```workflow\ntitle: Quy trình xử lý\nsteps:\n  - label: Bắt đầu\n  - label: Xử lý\n```\n', "", "", true)}><WorkflowIcon size={13} /> Workflow</button>
    </div>
  );
}
export function BoundField({
  field,
  id,
  value,
  onChange,
  installedId,
  widgetId,
}: {
  field: WorkspaceField;
  id: string;
  value: string;
  onChange: (value: string) => void;
  installedId?: string;
  widgetId: string;
}) {
  const actions = useContext(WorkspaceActions);
  const options = useQuery({
    queryKey: ["workspace-reference", installedId, widgetId, field.name, field.optionsAction, actions?.queryKey(field.optionsAction || "")],
    queryFn: async () => await actions!.run(field.optionsAction!, {}, { silent: true }) as ReferenceOptions,
    enabled: !!installedId && !!field.optionsResource && !!field.optionsAction && !!actions,
    retry: false,
  });
  const common = {
    id,
    name: field.name,
    "aria-label": field.label,
    required: field.required,
    disabled: field.readOnly,
    className: inputClassName,
  };
  if (field.type === "file") return <FileField field={field} id={id} value={value} onChange={onChange} enabled={!!installedId && !!actions} />;
  if (field.type === "json" && field.editor && field.editor !== "json") return <StructuredJsonField field={field} id={id} value={value} onChange={onChange} />;
  if (field.type === "select")
    return (
      <>
        <select
          {...common}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">
            {options.isLoading ? "Loading options…" : "Choose an option"}
          </option>
          {(field.options || []).map((option) => (
            <option key={option} value={option}>
              {formatEnumLabel(option)}
            </option>
          ))}
          {options.data?.items.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {options.isError ? (
          <p role="alert" className="mt-1 text-xs text-rose-600">
            Reference options unavailable.
          </p>
        ) : null}
        {options.data && options.data.total > options.data.items.length ? (
          <p className="mt-1 text-xs text-dx-muted">Showing {options.data.items.length} of {options.data.total} options. Adjust the query filter in Studio.</p>
        ) : null}
      </>
    );
  if (field.type === "checkbox")
    return (
      <input
        id={id}
        name={field.name}
        aria-label={field.label}
        type="checkbox"
        checked={value === "true"}
        onChange={(event) => onChange(String(event.target.checked))}
      />
    );
  if (field.type === "text" && (field.name === "priority" || field.name === "severity") && !field.options?.length && !field.optionsResource) {
    const presets = ["low", "medium", "high", "critical"];
    const hasCustom = Boolean(value && !presets.includes(value));
    return (
      <select
        {...common}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose an option</option>
        {hasCustom ? <option value={value}>{formatEnumLabel(value)}</option> : null}
        {presets.map((option) => (
          <option key={option} value={option}>
            {formatEnumLabel(option)}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "text" && field.name === "scheduled_date") {
    return (
      <input
        {...common}
        type="date"
        value={value.slice(0, 10)}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  if (["textarea", "json", "markdown"].includes(field.type)) {
    if (field.type === "markdown") {
      return (
        <MarkdownEditor id={id} value={value} onChange={onChange} disabled={false} />
      );
    }
    const arrayJson = /objectives|phases|actions|lessons|recommendations|items|tags/.test(field.name);
    return (
      <div>
        <textarea
          {...common}
          rows={field.type === "json" ? 3 : 4}
          maxLength={50000}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={field.type !== "json"}
        />
        {field.type === "json" && !value.trim() && !field.readOnly ? (
          <button
            type="button"
            onClick={() => onChange(arrayJson ? "[]" : "{}")}
            className="mt-1 text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-300"
          >
            Chèn mẫu {arrayJson ? "[]" : "{}"}
          </button>
        ) : null}
      </div>
    );
  }
  const activeSosEvent =
    field.name === "emergency_event_id" && !field.readOnly && typeof window !== "undefined"
      ? (() => {
          try {
            const raw = window.sessionStorage.getItem("synapsedx.activeSosEvent");
            if (!raw) return null;
            const parsed = JSON.parse(raw) as { id?: string; label?: string };
            return parsed.id && parsed.id !== value ? parsed : null;
          } catch {
            return null;
          }
        })()
      : null;
  const isPeriodField =
    field.type === "text" &&
    (field.name === "reporting_period_start" || field.name === "reporting_period_end");
  return (
    <div>
      <input
        {...common}
        type={
          ["number", "date", "datetime-local", "email"].includes(field.type)
            ? field.type
            : "text"
        }
        step={field.type === "number" ? "any" : undefined}
        value={value}
        maxLength={4000}
        onChange={(event) => onChange(event.target.value)}
      />
      {activeSosEvent ? (
        <button
          type="button"
          onClick={() => onChange(activeSosEvent.id!)}
          className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
        >
          Dùng sự kiện đang xem: {activeSosEvent.label || activeSosEvent.id}
        </button>
      ) : null}
      {isPeriodField && !field.readOnly ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {[
            { label: "-24h UTC", offsetMs: -86_400_000 },
            { label: "Hiện tại UTC", offsetMs: 0 },
            { label: "+24h UTC", offsetMs: 86_400_000 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange(new Date(Date.now() + preset.offsetMs).toISOString())}
              className="rounded-md border border-dx-line bg-dx-subtle px-2 py-0.5 text-[11px] font-medium text-dx-muted hover:text-dx-fg"
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
