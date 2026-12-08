// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  Code2,
  FileText,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  Sparkles,
  Tag,
  XCircle,
} from "lucide-react";
import { formatEnumLabel, formatFieldLabel } from "../../lib/lcdpFormat";
import { cn } from "../../lib/utils";

type PaletteTone =
  | "amber"
  | "sky"
  | "indigo"
  | "violet"
  | "teal"
  | "emerald"
  | "rose"
  | "slate";

const STANDARD_BADGE_VALUES = new Set([
  "todo", "pending", "new", "draft", "active", "assigned", "reported", "open",
  "in_progress", "approved", "rejected", "closed", "resolved", "completed",
  "cancelled", "archived", "published", "low", "medium", "high", "critical",
]);

const TONE_CLASSES: Record<
  PaletteTone,
  { badge: string; dot: string; card: string }
> = {
  amber: {
    badge:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-200",
    dot: "bg-amber-500",
    card: "border-amber-200/80 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20",
  },
  sky: {
    badge:
      "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-200",
    dot: "bg-sky-500",
    card: "border-sky-200/80 bg-sky-50/40 dark:border-sky-900/60 dark:bg-sky-950/20",
  },
  indigo: {
    badge:
      "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-200",
    dot: "bg-indigo-500",
    card: "border-indigo-200/80 bg-indigo-50/40 dark:border-indigo-900/60 dark:bg-indigo-950/20",
  },
  violet: {
    badge:
      "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/80 dark:bg-violet-950/60 dark:text-violet-200",
    dot: "bg-violet-500",
    card: "border-violet-200/80 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-950/20",
  },
  teal: {
    badge:
      "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/80 dark:bg-teal-950/60 dark:text-teal-200",
    dot: "bg-teal-500",
    card: "border-teal-200/80 bg-teal-50/40 dark:border-teal-900/60 dark:bg-teal-950/20",
  },
  emerald: {
    badge:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-200",
    dot: "bg-emerald-500",
    card: "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20",
  },
  rose: {
    badge:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-200",
    dot: "bg-rose-500",
    card: "border-rose-200/80 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20",
  },
  slate: {
    badge:
      "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200",
    dot: "bg-slate-400",
    card: "border-dx-line bg-dx-subtle/50",
  },
};

export function inferSemanticTone(fieldKey: string, value: unknown): PaletteTone {
  const raw = String(value ?? "").toLowerCase();
  const key = fieldKey.toLowerCase();

  if (
    /reject|cancel|failed|error|critical|urgent|spam|overdue|unavailable|danger/.test(
      raw,
    )
  ) {
    return "rose";
  }
  if (/high|warn|escalat|moderate|medium|pending|unverified|reported|todo|draft|queued|monitoring/.test(raw)) {
    return /pending|todo|draft|reported|unverified|queued/.test(raw)
      ? "amber"
      : "rose";
  }
  if (/done|complete|closed|resolved|approved|verified|suggested_approve|operational|available|active|published|success|ok/.test(raw)) {
    return "emerald";
  }
  if (/doing|in_progress|investigating|en_route|dispatched|running|assigned|acknowledged|accepted/.test(raw)) {
    return /assigned|acknowledged|accepted/.test(raw) ? "indigo" : "sky";
  }
  if (/review|waiting|ai|decision|screened/.test(raw) || key.includes("ai_")) {
    return "violet";
  }
  if (/low|info|minor/.test(raw)) {
    return "teal";
  }
  if (/category|type|module|action|source/.test(key)) {
    return "indigo";
  }
  return "slate";
}

export function SemanticBadge({
  fieldKey,
  value,
  label,
}: {
  fieldKey: string;
  value: unknown;
  label?: string;
}) {
  const uiCopy = useWorkspaceText();
  const tone = inferSemanticTone(fieldKey, value);
  const styles = TONE_CLASSES[tone];
  const formatted = formatEnumLabel(value);
  const display = label || (typeof value === "string" && STANDARD_BADGE_VALUES.has(value.toLowerCase()) ? uiCopy(formatted) : formatted);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        styles.badge,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)} />
      <span>{display}</span>
    </span>
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function formatDateTime(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (!/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}|$)/.test(value.trim())) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: value.includes(":") ? "2-digit" : undefined,
    minute: value.includes(":") ? "2-digit" : undefined,
  });
}

function isSafeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return value.startsWith("/");
  }
}

export function summarizeCompactValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") {
    if (key.includes("confidence") || key.endsWith("_pct") || key.endsWith("Pct")) {
      const pct = value <= 1 ? Math.round(value * 100) : Math.round(value);
      return `${pct}%`;
    }
    return value.toLocaleString("vi-VN");
  }
  if (typeof value === "string") {
    return formatDateTime(value) || value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "0 mục";
    if (value.every((item) => typeof item !== "object" || item === null)) {
      return value.slice(0, 3).map(String).join(", ") + (value.length > 3 ? ` (+${value.length - 3})` : "");
    }
    return `${value.length} mục`;
  }
  if (isPlainObject(value)) {
    if (typeof value.address === "string" && value.address.trim()) return value.address;
    if (typeof value.name === "string" && value.name.trim()) return value.name;
    if (typeof value.label === "string" && value.label.trim()) return value.label;
    if (typeof value.title === "string" && value.title.trim()) return value.title;
    if (
      typeof value.latitude === "number" &&
      typeof value.longitude === "number"
    ) {
      return `${value.latitude.toFixed(4)}, ${value.longitude.toFixed(4)}`;
    }
    if (Array.isArray(value.coordinates) && value.coordinates.length >= 2) {
      const [lng, lat] = value.coordinates;
      if (typeof lng === "number" && typeof lat === "number") {
        return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      }
    }
    const keys = Object.keys(value);
    return keys.length ? `${keys.length} thuộc tính` : "Trống";
  }
  return String(value);
}

function LocationCard({ data }: { data: Record<string, unknown> }) {
  const coordsObj = isPlainObject(data.coordinates) ? data.coordinates : null;
  const geomObj = isPlainObject(data.geometry) ? data.geometry : data;
  let lat: number | undefined =
    typeof data.latitude === "number"
      ? data.latitude
      : typeof coordsObj?.latitude === "number"
        ? coordsObj.latitude
        : undefined;
  let lng: number | undefined =
    typeof data.longitude === "number"
      ? data.longitude
      : typeof coordsObj?.longitude === "number"
        ? coordsObj.longitude
        : undefined;

  if (
    (lat === undefined || lng === undefined) &&
    Array.isArray(geomObj?.coordinates) &&
    geomObj.coordinates.length >= 2 &&
    typeof geomObj.coordinates[0] === "number" &&
    typeof geomObj.coordinates[1] === "number"
  ) {
    lng = geomObj.coordinates[0];
    lat = geomObj.coordinates[1];
  }

  const address =
    typeof data.address === "string" && data.address.trim()
      ? data.address
      : typeof data.location_name === "string" && data.location_name.trim()
        ? data.location_name
        : undefined;
  const district = [data.ward, data.district, data.city]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" · ");
  const geomType =
    typeof geomObj?.type === "string" ? geomObj.type : undefined;

  return (
    <div className="rounded-xl border border-teal-200/80 bg-teal-50/50 p-3 dark:border-teal-900/70 dark:bg-teal-950/25">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white shadow-xs">
            <MapPin size={14} />
          </span>
          <div>
            <p className="text-sm font-medium text-dx-fg">
              {address || "Vị trí tọa độ trên bản đồ"}
            </p>
            {district ? (
              <p className="mt-0.5 text-xs text-dx-muted">{district}</p>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {geomType ? (
            <span className="rounded-full border border-teal-200 bg-white/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-700 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300">
              {geomType}
            </span>
          ) : null}
          {lat !== undefined && lng !== undefined ? (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
              {lat.toFixed(5)}, {lng.toFixed(5)}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ActivityFeed({ items }: { items: Array<Record<string, unknown>> }) {
  const uiCopy = useWorkspaceText();
  if (items.length === 0) {
    return (
      <p className="text-xs italic text-dx-muted">{uiCopy("Chưa có bình luận / nhật ký nào.")}</p>
    );
  }
  return (
    <ol className="space-y-2">
      {items.map((entry, idx) => {
        const author =
          String(entry.author || entry.actor || entry.user || entry.createdBy || "Thành viên");
        const ts = formatDateTime(entry.created_at || entry.createdAt || entry.timestamp);
        const text = String(
          entry.comment || entry.message || entry.note || entry.text || entry.action || "",
        );
        return (
          <li
            key={String(entry.id || idx)}
            className="flex items-start gap-2.5 rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3 dark:border-indigo-900/60 dark:bg-indigo-950/20"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
              <MessageSquare size={12} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-dx-fg">{author}</span>
                {ts ? (
                  <span className="font-mono text-[10px] text-dx-muted">{ts}</span>
                ) : null}
              </div>
              {text ? (
                <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-dx-fg">
                  {text}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function NestedObjectCard({ data }: { data: Record<string, unknown> }) {
  const uiCopy = useWorkspaceText();
  const entries = Object.entries(data).filter(
    ([, val]) => val !== undefined && val !== null && val !== "",
  );
  if (entries.length === 0) {
    return <span className="text-xs italic text-dx-muted">{uiCopy("Không có dữ liệu")}</span>;
  }
  return (
    <div className="grid gap-2.5 rounded-xl border border-dx-line bg-dx-subtle/50 p-3 sm:grid-cols-2">
      {entries.map(([subKey, subVal]) => (
        <div
          key={subKey}
          className={cn(
            "rounded-lg border border-dx-line/70 bg-dx-surface px-3 py-2",
            isPlainObject(subVal) || Array.isArray(subVal) ? "sm:col-span-2" : "",
          )}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
            {uiCopy(formatFieldLabel(subKey))}
          </p>
          <div className="mt-1 text-xs text-dx-fg">
            <StructuredValue fieldKey={subKey} value={subVal} depth={1} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function StructuredValue({
  fieldKey,
  value,
  depth = 0,
}: {
  fieldKey: string;
  value: unknown;
  depth?: number;
}) {
  const uiCopy = useWorkspaceText();
  const key = fieldKey.toLowerCase();

  if (value === null || value === undefined || value === "") {
    return (
      <span className="rounded-md border border-dashed border-dx-line bg-dx-subtle/50 px-2 py-0.5 text-xs italic text-dx-muted">
        {uiCopy("Trống")}
      </span>
    );
  }

  if (typeof value === "boolean") {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
          value ? TONE_CLASSES.emerald.badge : TONE_CLASSES.slate.badge,
        )}
      >
        {value ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
        {value ? "Có / Bật" : "Không / Tắt"}
      </span>
    );
  }

  if (typeof value === "number") {
    if (key.includes("confidence") || key.endsWith("_pct") || key.endsWith("pct")) {
      const pct = value <= 1 ? Math.round(value * 100) : Math.round(value);
      return (
        <div className="flex max-w-xs items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-dx-line">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-500"
              style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>
          <span className="font-mono text-xs font-bold text-dx-fg">{pct}%</span>
        </div>
      );
    }
    return (
      <span className="font-mono text-sm font-semibold tabular-nums text-dx-fg">
        {value.toLocaleString("vi-VN")}
      </span>
    );
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^[a-f0-9]{24}$/i.test(trimmed) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
      return (
        <span
          title={trimmed}
          className="inline-flex items-center rounded-md border border-dx-line bg-dx-subtle/80 px-2 py-0.5 font-mono text-[11px] font-medium text-dx-muted"
        >
          #…{trimmed.slice(-6)}
        </span>
      );
    }
    const formattedDate = formatDateTime(value);
    if (formattedDate) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-dx-line bg-dx-subtle/70 px-2.5 py-0.5 font-mono text-xs text-dx-fg">
          <Calendar size={11} className="text-sky-500" />
          {formattedDate}
        </span>
      );
    }
    if (
      /^(status|state|stage|phase|severity|priority|category|ai_verification_status|ai_suggested_action|resolution_type|approval_status|risk|tier)$/.test(
        key,
      )
    ) {
      return <SemanticBadge fieldKey={key} value={value} />;
    }
    if (/ai_decision_model|model/.test(key)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-violet-800 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-200">
          <Sparkles size={11} />
          {value}
        </span>
      );
    }
    if (isSafeHttpUrl(value)) {
      return (
        <a
          href={value}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 underline hover:text-sky-700 dark:text-sky-400"
        >
          <FileText size={12} />
          {value}
        </a>
      );
    }
    return <span className="break-words whitespace-pre-wrap text-sm text-dx-fg">{value}</span>;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return <span className="text-xs italic text-dx-muted">{uiCopy("Chưa có mục nào")}</span>;
    }
    if (/comment|history|activity|note|timeline|log|audit/.test(key) && isPlainObject(value[0])) {
      return <ActivityFeed items={value.filter(isPlainObject)} />;
    }
    if (/photo|image|attachment|file/.test(key)) {
      return (
        <div className="flex flex-wrap gap-2">
          {value.map((item, idx) => {
            const label = isPlainObject(item)
              ? String(item.filename || item.name || item.caption || item.id || `Tệp #${idx + 1}`)
              : String(item);
            const url = isPlainObject(item)
              ? String(item.url || item.href || item.downloadUrl || "")
              : typeof item === "string" && isSafeHttpUrl(item)
                ? item
                : "";
            return (
              <span
                key={idx}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
              >
                <ImageIcon size={12} />
                {url && isSafeHttpUrl(url) ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    {label}
                  </a>
                ) : (
                  <span>{label}</span>
                )}
              </span>
            );
          })}
        </div>
      );
    }
    if (value.every((item) => typeof item !== "object" || item === null)) {
      return (
        <div className="flex flex-wrap gap-1.5">
          {value.map((item, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
            >
              <Tag size={10} />
              {formatEnumLabel(item)}
            </span>
          ))}
        </div>
      );
    }
    return (
      <div className="space-y-2">
        {value.slice(0, 8).map((item, idx) => (
          <div key={idx}>
            {isPlainObject(item) ? (
              <NestedObjectCard data={item} />
            ) : (
              <span className="text-xs text-dx-fg">{String(item)}</span>
            )}
          </div>
        ))}
        {value.length > 8 ? (
          <p className="text-xs text-dx-muted">+{value.length - 8} {" "}{uiCopy("mục khác")}</p>
        ) : null}
      </div>
    );
  }

  if (isPlainObject(value)) {
    if (
      /location|geometry|geojson/.test(key) ||
      "coordinates" in value ||
      "latitude" in value ||
      "address" in value
    ) {
      return <LocationCard data={value} />;
    }
    if (depth >= 2) {
      return (
        <span className="text-xs text-dx-muted">
          {summarizeCompactValue(key, value)}
        </span>
      );
    }
    return <NestedObjectCard data={value} />;
  }

  return <span className="text-sm text-dx-fg">{String(value)}</span>;
}

const HIGHLIGHT_FIELDS = new Set([
  "status",
  "state",
  "stage",
  "severity",
  "priority",
  "category",
  "ai_verification_status",
  "ai_suggested_action",
  "ai_confidence_score",
  "ai_decision_model",
  "ai_verification_reason",
]);

export function StructuredRecordView({
  record,
  hiddenKeys = [],
  showRawToggle = true,
}: {
  record: Record<string, unknown> | undefined | null;
  hiddenKeys?: string[];
  showRawToggle?: boolean;
}) {
  const uiCopy = useWorkspaceText();
  if (!record || Object.keys(record).length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-dx-line p-4 text-center text-xs text-dx-muted">
        {uiCopy("Không có dữ liệu chi tiết.")}
      </p>
    );
  }

  // Hard rule: never show raw technical IDs to users. They clutter UI and
  // have zero human value — always prefer title/name/number. Only the JSON
  // toggle (for technicians) keeps them.
  const TECHNICAL_ID_KEYS = new Set([
    "id",
    "record_id",
    "recordid",
    "incident_id",
    "incidentid",
    "task_id",
    "project_id",
    "file_id",
    "user_id",
    "version",
    "tenant",
    "createdby",
    "updatedby",
  ]);
  const hidden = new Set(hiddenKeys);
  // Redmine-style: never hide empty fields — show "Trống" so operators
  // can see what is missing (e.g. chưa phân công). Only hide technical keys.
  const allEntries = Object.entries(record).filter(
    ([key]) => !hidden.has(key) && !TECHNICAL_ID_KEYS.has(key),
  );

  const badges = allEntries.filter(
    ([key, val]) => HIGHLIGHT_FIELDS.has(key.toLowerCase()) && typeof val !== "object",
  );
  const regular = allEntries.filter(
    ([key, val]) => !(HIGHLIGHT_FIELDS.has(key.toLowerCase()) && typeof val !== "object"),
  );

  return (
    <div className="space-y-4">
      {badges.length > 0 ? (
        <div className="flex flex-wrap gap-3 rounded-xl border border-dx-line bg-gradient-to-r from-slate-50/80 via-white to-teal-50/40 p-3.5 dark:from-slate-900/60 dark:via-slate-900/30 dark:to-teal-950/20">
          {badges.map(([key, val]) => (
            <div key={key} className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                {uiCopy(formatFieldLabel(key))}
              </p>
              <StructuredValue fieldKey={key} value={val} />
            </div>
          ))}
        </div>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-2">
        {regular.map(([key, val]) => {
          const wide =
            isPlainObject(val) ||
            Array.isArray(val) ||
            (typeof val === "string" && val.length > 80);
          return (
            <div
              key={key}
              className={cn(
                "rounded-xl border border-dx-line/80 bg-dx-surface px-3.5 py-2.5",
                wide ? "sm:col-span-2" : "",
              )}
            >
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-dx-muted">
                {uiCopy(formatFieldLabel(key))}
              </dt>
              <dd className="mt-1.5">
                <StructuredValue fieldKey={key} value={val} />
              </dd>
            </div>
          );
        })}
      </dl>

      {showRawToggle ? (
        <details className="group rounded-xl border border-dx-line bg-dx-subtle/40 px-3.5 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-dx-muted hover:text-dx-fg">
            <ChevronRight
              size={14}
              className="transition group-open:rotate-90"
            />
            <Code2 size={13} />
            <span>{uiCopy("Xem dữ liệu JSON gốc (dành cho kỹ thuật)")}</span>
          </summary>
          <pre className="mt-2 max-h-60 overflow-auto rounded-lg border border-dx-line bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">
            {JSON.stringify(record, null, 2)}
          </pre>
        </details>
      ) : null}
    </div>
  );
}
