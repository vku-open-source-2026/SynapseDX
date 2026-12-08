// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { useI18n } from "../../lib/i18n-context";
import { workspaceOptionLabel } from "../../lib/workspace-copy";
import { FileField } from "./FileField";
import { StructuredJsonField } from "./StructuredJsonField";
import { MarkdownView } from "./CollectionViews";
import { useQuery } from "@tanstack/react-query";
import { useContext, useRef, useState } from "react";
import {
  Bold,
  Braces,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  ListTree,
  Plus,
  Quote,
  Table as TableIcon,
  Trash2,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { WorkspaceActions } from "./WorkspaceActions";
import { buildQueryParamsForAction } from "../../lib/studioActionRuntime";
import { fetchWidgetData, type ReferenceOptions } from "../../lib/workspacesApi";
import { useInstalledPlugins } from "./InstalledPluginsContext";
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
  const uiCopy = useWorkspaceText();
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <div className="space-y-2">
      <MarkdownToolbar textareaRef={ref} value={value} onChange={onChange} />
      <div className="grid gap-3 lg:grid-cols-2">
        <textarea
          id={id}
          aria-label={uiCopy("Nội dung markdown")}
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
            {uiCopy("Xem trước")}
          </p>
          {value.trim() ? (
            <MarkdownPreview text={value} />
          ) : (
            <p className="text-xs italic text-dx-muted">{uiCopy("Nhập markdown bên trái để xem preview trực tiếp.")}</p>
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
  const uiCopy = useWorkspaceText();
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
      <button type="button" className={btn} title={uiCopy("Tiêu đề 1 (# )")} onClick={() => linePrefix("#")}><Heading1 size={13} /> H1</button>
      <button type="button" className={btn} title={uiCopy("Tiêu đề 2 (## )")} onClick={() => linePrefix("##")}><Heading2 size={13} /> H2</button>
      <button type="button" className={btn} title={uiCopy("Tiêu đề 3 (### )")} onClick={() => linePrefix("###")}><Heading3 size={13} /> H3</button>
      <button type="button" className={btn} title={uiCopy("In đậm (**text**)")} onClick={() => apply("**", "**", "in đậm")}><Bold size={13} /> {" "}{uiCopy("Đậm")}</button>
      <button type="button" className={btn} title={uiCopy("In nghiêng (*text*)")} onClick={() => apply("*", "*", "nghiêng")}><Italic size={13} /> {" "}{uiCopy("Nghiêng")}</button>
      <button type="button" className={btn} title={uiCopy("Danh sách (- )")} onClick={() => linePrefix("-")}><List size={13} /> {" "}{uiCopy("List")}</button>
      <button type="button" className={btn} title={uiCopy("Danh sách số (1. )")} onClick={() => linePrefix("1.")}><ListOrdered size={13} /> 1.</button>
      <button type="button" className={btn} title={uiCopy("Trích dẫn (> )")} onClick={() => linePrefix(">")}><Quote size={13} /> {" "}{uiCopy("Quote")}</button>
      <button type="button" className={btn} title={uiCopy("Code (`code`)")} onClick={() => apply("`", "`", "code")}><Code size={13} /> {" "}{uiCopy("Code")}</button>
      <button type="button" className={btn} title={uiCopy("Liên kết [text](url)")} onClick={() => apply("[", "](https://)", "mô tả")}><LinkIcon size={13} /> {" "}{uiCopy("Link")}</button>
      <button type="button" className={btn} title={uiCopy("Ảnh ![mô tả](url)")} onClick={() => apply("![", "](https://)", "mô tả ảnh")}><ImageIcon size={13} /> {" "}{uiCopy("Ảnh")}</button>
      <button type="button" className={btn} title={uiCopy("Chèn bảng")} onClick={() => apply("\n| Cột 1 | Cột 2 |\n| --- | --- |\n| ", " |  |\n", "Nội dung", true)}><TableIcon size={13} /> {" "}{uiCopy("Bảng")}</button>
      <button type="button" className={btn} title={uiCopy("Chèn sơ đồ workflow (cú pháp riêng, render thành diagram)")} onClick={() => apply('\n```workflow\ntitle: Quy trình xử lý\nsteps:\n  - label: Bắt đầu\n  - label: Xử lý\n```\n', "", "", true)}><WorkflowIcon size={13} /> {" "}{uiCopy("Workflow")}</button>
    </div>
  );
}
const REFERENCE_LOOKUP_CONFIG: Record<
  string,
  { product: "sos" | "city"; slugs: string[]; resource: string; emptyLabel: string }
> = {
  emergency_event_id: {
    product: "sos",
    slugs: ["sos-event-command", "sos-command-overview"],
    resource: "events",
    emptyLabel: "Chọn sự kiện khẩn cấp…",
  },
  assigned_resource_unit_id: {
    product: "sos",
    slugs: ["sos-dispatch-board", "sos-resource-registry"],
    resource: "resources",
    emptyLabel: "Chọn đơn vị / phương tiện cứu hộ…",
  },
  asset_id: {
    product: "city",
    slugs: ["city-asset-registry", "city-gis-workspace"],
    resource: "assets",
    emptyLabel: "Chọn tài sản hạ tầng…",
  },
};

function SmartReferenceField({
  field,
  common,
  value,
  onChange,
  activeSosEvent,
}: {
  field: WorkspaceField;
  common: Record<string, unknown>;
  value: string;
  onChange: (value: string) => void;
  activeSosEvent: { id?: string; label?: string } | null;
}) {
  const uiCopy = useWorkspaceText();
  const cfg = REFERENCE_LOOKUP_CONFIG[field.name];
  const installed = useInstalledPlugins();
  const [manual, setManual] = useState(false);

  const candidatePlugins = cfg
    ? [
        ...installed.filter(
          (p) => p.product === cfg.product && cfg.slugs.includes(p.slug),
        ),
        ...installed.filter(
          (p) => p.product === cfg.product && !cfg.slugs.includes(p.slug),
        ),
      ]
    : [];
  const resolvedSource = (() => {
    if (!cfg) return null;
    for (const p of candidatePlugins) {
      const w =
        p.widgets.find(
          (item) =>
            item.resource === cfg.resource &&
            Boolean(item.onLoad) &&
            (item.type === "table" || item.type === "list"),
        ) ||
        p.widgets.find(
          (item) =>
            item.resource === cfg.resource &&
            Boolean(item.onLoad) &&
            item.type === "map",
        );
      if (w) return { plugin: p, widget: w };
    }
    return null;
  })();
  const sourcePlugin = resolvedSource?.plugin;
  const sourceWidget = resolvedSource?.widget;

  const lookup = useQuery({
    queryKey: [
      "smart-ref",
      field.name,
      sourcePlugin?.id,
      sourceWidget?.id,
      sourceWidget?.onLoad,
    ],
    enabled: Boolean(
      sourcePlugin?.id && sourceWidget?.id && sourceWidget?.onLoad && !manual,
    ),
    queryFn: () =>
      fetchWidgetData(
        sourcePlugin!.id,
        sourceWidget!,
        buildQueryParamsForAction(sourcePlugin!.widgets, sourceWidget!.onLoad, {
          limit: 60,
        }),
        sourceWidget!.onLoad,
      ),
    staleTime: 60_000,
    retry: false,
  });

  const rows = lookup.data?.rows || [];
  if (!cfg || !sourcePlugin || !sourceWidget || manual || lookup.isError) {
    return (
      <div>
        <input
          {...common}
          type="text"
          value={value}
          maxLength={4000}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {activeSosEvent ? (
            <button
              type="button"
              onClick={() => onChange(activeSosEvent.id!)}
              className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
            >
              {uiCopy("Dùng sự kiện đang xem:")}{" "} {activeSosEvent.label || activeSosEvent.id}
            </button>
          ) : null}
          {cfg && sourcePlugin && sourceWidget && manual ? (
            <button
              type="button"
              onClick={() => setManual(false)}
              className="text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-300"
            >
              {uiCopy("Chọn từ danh sách")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const options = rows.map((row) => {
    const id = String(row.id ?? row._id ?? "").trim();
    const code = String(row.event_code ?? row.resource_code ?? row.asset_code ?? "").trim();
    const title = String(row.title ?? row.name ?? row.label ?? id).trim();
    const suffix = String(row.feature_code ?? row.resource_type ?? "").trim();
    return {
      value: id,
      label: [code, title, suffix ? `(${suffix})` : ""].filter(Boolean).join(" · "),
    };
  }).filter((item) => item.value);

  const hasCurrent = value && options.some((opt) => opt.value === value);

  return (
    <div>
      <select
        {...common}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {lookup.isLoading ? "Đang tải danh sách…" : cfg.emptyLabel}
        </option>
        {value && !hasCurrent ? (
          <option value={value}>
            {activeSosEvent?.id === value && activeSosEvent.label
              ? `${activeSosEvent.label} (${value})`
              : value}
          </option>
        ) : null}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        {activeSosEvent ? (
          <button
            type="button"
            onClick={() => onChange(activeSosEvent.id!)}
            className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
          >
            {uiCopy("Dùng sự kiện đang xem:")}{" "} {activeSosEvent.label || activeSosEvent.id}
          </button>
        ) : <span />}
        {!field.readOnly ? (
          <button
            type="button"
            onClick={() => setManual(true)}
            className="text-[11px] font-medium text-dx-muted hover:text-dx-fg hover:underline"
          >
            {uiCopy("Nhập ID thủ công")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function VisualJsonCardEditor({
  field,
  id,
  value,
  onChange,
  disabled,
}: {
  field: WorkspaceField;
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  const isArrayField = /objectives|phases|actions|lessons|recommendations|items|tags/.test(field.name);
  const [rawMode, setRawMode] = useState(false);

  let parsed: unknown = undefined;
  let parseError = "";
  if (value.trim()) {
    try {
      parsed = JSON.parse(value);
    } catch {
      parseError = "JSON chưa hợp lệ — đang hiển thị chế độ JSON thô.";
    }
  }

  const effectiveRaw = rawMode || Boolean(parseError);

  const samplePayload = () => {
    if (field.name.includes("objectives")) {
      return JSON.stringify(["Bảo đảm an toàn người dân vùng ngập", "Khôi phục giao thông tuyến huyết mạch"], null, 2);
    }
    if (field.name.includes("phases")) {
      return JSON.stringify(["prepare", "respond", "recover"], null, 2);
    }
    if (field.name.includes("actions")) {
      return JSON.stringify(["Chốt chặn đầu cầu ngập sâu", "Điều xuồng máy & áo phao tiếp cận"], null, 2);
    }
    if (field.name.includes("lessons") || field.name.includes("recommendations")) {
      return JSON.stringify(["Cảnh báo sớm qua cảm biến mực nước giúp giảm thời gian phản ứng"], null, 2);
    }
    if (isArrayField) {
      return JSON.stringify(["Mục 1"], null, 2);
    }
    return JSON.stringify({ note: "Nội dung tóm tắt", status: "ready" }, null, 2);
  };

  const renderCards = () => {
    const arr = Array.isArray(parsed) ? parsed : isArrayField && parsed === undefined ? [] : null;
    if (arr !== null) {
      const stringifyItem = (item: unknown) =>
        typeof item === "string" ? item : JSON.stringify(item);
      const updateItem = (idx: number, text: string) => {
        const next = [...arr];
        next[idx] = text;
        onChange(JSON.stringify(next, null, 2));
      };
      const removeItem = (idx: number) => {
        const next = arr.filter((_, i) => i !== idx);
        onChange(next.length ? JSON.stringify(next, null, 2) : "");
      };
      return (
        <div className="space-y-2">
          {arr.length === 0 ? (
            <p className="text-xs italic text-dx-muted">{uiCopy("Chưa có mục nào. Nhấn \"+ Thêm mục\" hoặc chèn mẫu.")}</p>
          ) : (
            arr.map((item, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  disabled={disabled}
                  value={stringifyItem(item)}
                  onChange={(e) => updateItem(idx, e.target.value)}
                  className={inputClassName}
                  placeholder={`Mục #${idx + 1}`}
                />
                {!disabled ? (
                  <button
                    type="button"
                    aria-label={uiCopy("Xóa mục")}
                    onClick={() => removeItem(idx)}
                    className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 size={14} />
                  </button>
                ) : null}
              </div>
            ))
          )}
          {!disabled ? (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onChange(JSON.stringify([...arr, ""], null, 2))}
                className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
              >
                <Plus size={12} /> {" "}{uiCopy("Thêm mục")}
              </button>
              {arr.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onChange(samplePayload())}
                  className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300"
                >
                  {uiCopy("Chèn mẫu chuẩn")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }

    const obj =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    const entries = Object.entries(obj);
    const updateEntry = (oldKey: string, newKey: string, val: string) => {
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k === oldKey) {
          if (newKey.trim()) next[newKey] = val;
        } else {
          next[k] = v;
        }
      }
      onChange(Object.keys(next).length ? JSON.stringify(next, null, 2) : "");
    };
    const removeKey = (targetKey: string) => {
      const next = { ...obj };
      delete next[targetKey];
      onChange(Object.keys(next).length ? JSON.stringify(next, null, 2) : "");
    };
    return (
      <div className="space-y-2">
        {entries.length === 0 ? (
          <p className="text-xs italic text-dx-muted">{uiCopy("Chưa có thuộc tính nào.")}</p>
        ) : (
          entries.map(([k, v], idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,0.4fr)_minmax(0,0.6fr)_auto] items-center gap-2">
              <input
                type="text"
                disabled={disabled}
                value={k}
                onChange={(e) => updateEntry(k, e.target.value, typeof v === "string" ? v : JSON.stringify(v))}
                className={inputClassName + " font-mono text-xs"}
                placeholder={uiCopy("khóa")}
              />
              <input
                type="text"
                disabled={disabled}
                value={typeof v === "string" ? v : JSON.stringify(v)}
                onChange={(e) => updateEntry(k, k, e.target.value)}
                className={inputClassName + " text-xs"}
                placeholder={uiCopy("giá trị")}
              />
              {!disabled ? (
                <button
                  type="button"
                  aria-label={uiCopy("Xóa thuộc tính")}
                  onClick={() => removeKey(k)}
                  className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 size={14} />
                </button>
              ) : null}
            </div>
          ))
        )}
        {!disabled ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                let n = 1;
                while (Object.hasOwn(obj, `field_${n}`)) n++;
                onChange(JSON.stringify({ ...obj, [`field_${n}`]: "" }, null, 2));
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-dx-line bg-dx-surface px-2.5 py-1 text-xs font-semibold text-dx-fg hover:bg-dx-subtle"
            >
              <Plus size={12} /> {" "}{uiCopy("Thêm thuộc tính")}
            </button>
            {entries.length === 0 ? (
              <button
                type="button"
                onClick={() => onChange(samplePayload())}
                className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300"
              >
                {uiCopy("Chèn mẫu chuẩn")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-xl border border-dx-line bg-dx-surface">
      <div className="flex items-center justify-between border-b border-dx-line bg-dx-subtle/50 px-2.5 py-1.5">
        <span className="text-[11px] font-medium text-dx-muted">
          {isArrayField ? "Danh sách cấu trúc" : "Đối tượng cấu trúc"}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setRawMode(false)}
            disabled={Boolean(parseError)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${!effectiveRaw ? "bg-dx-surface font-semibold shadow-2xs text-dx-fg" : "text-dx-muted"}`}
          >
            <ListTree size={12} /> {" "}{uiCopy("Thẻ trực quan")}
          </button>
          <button
            type="button"
            onClick={() => setRawMode(true)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${effectiveRaw ? "bg-dx-surface font-semibold shadow-2xs text-dx-fg" : "text-dx-muted"}`}
          >
            <Braces size={12} /> {" "}{uiCopy("JSON thô")}
          </button>
        </div>
      </div>
      <div className="p-2.5">
        {effectiveRaw ? (
          <textarea
            id={id}
            name={field.name}
            aria-label={field.label}
            disabled={disabled}
            rows={4}
            maxLength={50000}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            className={inputClassName + " font-mono text-xs"}
          />
        ) : (
          renderCards()
        )}
        {parseError ? (
          <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">{parseError}</p>
        ) : null}
      </div>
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
  const uiCopy = useWorkspaceText();
  const { lang } = useI18n();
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
            {options.isLoading ? (lang === "vi" ? "Đang tải lựa chọn…" : "Loading options…") : (lang === "vi" ? "Chọn một phương án" : "Choose an option")}
          </option>
          {(field.options || []).map((option) => (
            <option key={option} value={option}>
              {workspaceOptionLabel(option, lang)}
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
            {uiCopy("Reference options unavailable.")}
          </p>
        ) : null}
        {options.data && options.data.total > options.data.items.length ? (
          <p className="mt-1 text-xs text-dx-muted">{uiCopy("Showing")}{" "} {options.data.items.length} {" "}{uiCopy("of")}{" "} {options.data.total} {" "}{uiCopy("options. Adjust the query filter in Studio.")}</p>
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
        <option value="">{uiCopy("Choose an option")}</option>
        {hasCustom ? <option value={value}>{formatEnumLabel(value)}</option> : null}
        {presets.map((option) => (
          <option key={option} value={option}>
            {workspaceOptionLabel(option, lang)}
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
    if (field.type === "json") {
      return (
        <VisualJsonCardEditor
          field={field}
          id={id}
          value={value}
          onChange={onChange}
          disabled={field.readOnly}
        />
      );
    }
    return (
      <textarea
        {...common}
        rows={4}
        maxLength={50000}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        spellCheck
      />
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
  if (field.type === "text" && REFERENCE_LOOKUP_CONFIG[field.name]) {
    return (
      <SmartReferenceField
        field={field}
        common={common}
        value={value}
        onChange={onChange}
        activeSosEvent={activeSosEvent}
      />
    );
  }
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
          {uiCopy("Dùng sự kiện đang xem:")}{" "} {activeSosEvent.label || activeSosEvent.id}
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
