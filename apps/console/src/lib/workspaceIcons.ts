// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Curated workspace icons.
 *
 * The icon picker only accepts this registry, so a preference stored in the
 * browser can never become arbitrary markup or an unknown component. Defaults
 * are product-aware: City and SOS share the Common workspace capabilities but
 * keep distinct visual language in the sidebar and section tabs.
 */
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  BellRing,
  BookOpen,
  Bot,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  Columns3,
  Compass,
  Database,
  FileCheck2,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe2,
  HardHat,
  HeartHandshake,
  House,
  Inbox,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  ListChecks,
  Map as MapIcon,
  MapPinned,
  Megaphone,
  MessageSquare,
  Network,
  Package,
  PhoneCall,
  Radar,
  Radio,
  ScanText,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Sparkles,
  Target,
  TriangleAlert,
  Truck,
  Upload,
  Users,
  Wallet,
  Workflow,
  Wrench,
  Zap,
} from "lucide-react";

export interface WorkspaceIconOption {
  name: string;
  label: string;
  keywords: string;
  Icon: LucideIcon;
}

/**
 * Keep this list deliberately small and semantic. Every item is rendered as a
 * plain Lucide component and labelled in the picker.
 */
export const WORKSPACE_ICON_OPTIONS = [
  { name: "layout-dashboard", label: "Dashboard", keywords: "overview home grid", Icon: LayoutDashboard },
  { name: "layout-grid", label: "Grid", keywords: "apps cards modules", Icon: LayoutGrid },
  { name: "layers", label: "Layers", keywords: "stack composition", Icon: Layers },
  { name: "building-2", label: "City", keywords: "building civic infrastructure", Icon: Building2 },
  { name: "house", label: "Home", keywords: "house home", Icon: House },
  { name: "siren", label: "Siren", keywords: "emergency alert response", Icon: Siren },
  { name: "shield-alert", label: "Emergency shield", keywords: "safety emergency protection", Icon: ShieldAlert },
  { name: "shield-check", label: "Verified shield", keywords: "quality safety verified", Icon: ShieldCheck },
  { name: "triangle-alert", label: "Warning", keywords: "alert incident warning", Icon: TriangleAlert },
  { name: "radar", label: "Radar", keywords: "monitor watch hazard", Icon: Radar },
  { name: "zap", label: "Lightning", keywords: "event command energy fast", Icon: Zap },
  { name: "activity", label: "Activity", keywords: "pulse status operations", Icon: Activity },
  { name: "inbox", label: "Inbox", keywords: "messages mail notifications", Icon: Inbox },
  { name: "message-square", label: "Chat", keywords: "chat group dm messaging", Icon: MessageSquare },
  { name: "radio", label: "Radio", keywords: "dispatch channel communications", Icon: Radio },
  { name: "bell-ringing", label: "Notification", keywords: "alerts bell remind", Icon: BellRing },
  { name: "megaphone", label: "Announcement", keywords: "broadcast campaign", Icon: Megaphone },
  { name: "phone-call", label: "Phone", keywords: "call contact hotline", Icon: PhoneCall },
  { name: "book-open", label: "Knowledge", keywords: "wiki book docs knowledge", Icon: BookOpen },
  { name: "file-text", label: "Document", keywords: "page document file", Icon: FileText },
  { name: "file-check", label: "Approved form", keywords: "form approval validation", Icon: FileCheck2 },
  { name: "folder-open", label: "Folder", keywords: "files attachments archive", Icon: FolderOpen },
  { name: "clipboard-check", label: "Tasks", keywords: "todo check task done", Icon: ClipboardCheck },
  { name: "clipboard-list", label: "Checklist", keywords: "list checklist review", Icon: ClipboardList },
  { name: "list-checks", label: "Checks", keywords: "list checks verification", Icon: ListChecks },
  { name: "folder-kanban", label: "Projects", keywords: "board kanban project", Icon: FolderKanban },
  { name: "target", label: "Target", keywords: "goal objective project", Icon: Target },
  { name: "bar-chart", label: "Chart", keywords: "report analytics statistics", Icon: BarChart3 },
  { name: "scan-text", label: "OCR", keywords: "scan extract document text", Icon: ScanText },
  { name: "bot", label: "Assistant", keywords: "ai bot rag helper", Icon: Bot },
  { name: "sparkles", label: "AI", keywords: "agent intelligence sparkle", Icon: Sparkles },
  { name: "users", label: "People", keywords: "team members users", Icon: Users },
  { name: "heart-handshake", label: "Volunteer", keywords: "volunteer aid help community", Icon: HeartHandshake },
  { name: "map", label: "Map", keywords: "gis location geography", Icon: MapIcon },
  { name: "map-pinned", label: "Pinned map", keywords: "gis location place", Icon: MapPinned },
  { name: "compass", label: "Compass", keywords: "workspace explore direction", Icon: Compass },
  { name: "wrench", label: "Maintenance", keywords: "repair fix workshop", Icon: Wrench },
  { name: "hard-hat", label: "Field work", keywords: "technician worker field", Icon: HardHat },
  { name: "boxes", label: "Assets", keywords: "registry inventory assets", Icon: Boxes },
  { name: "package", label: "Package", keywords: "resource supplies inventory", Icon: Package },
  { name: "wallet", label: "Budget", keywords: "money finance budget", Icon: Wallet },
  { name: "upload", label: "Ingest", keywords: "upload import data", Icon: Upload },
  { name: "life-buoy", label: "Rescue", keywords: "rescue support emergency", Icon: LifeBuoy },
  { name: "truck", label: "Dispatch", keywords: "vehicle fleet dispatch", Icon: Truck },
  { name: "columns-3", label: "Boards", keywords: "phase columns board", Icon: Columns3 },
  { name: "briefcase", label: "Operations", keywords: "work business operations", Icon: Briefcase },
  { name: "network", label: "Network", keywords: "iot nodes connectivity", Icon: Network },
  { name: "globe-2", label: "Public", keywords: "web world public", Icon: Globe2 },
  { name: "calendar-clock", label: "Schedule", keywords: "time calendar deadline", Icon: CalendarClock },
  { name: "database", label: "Data", keywords: "records datasets storage", Icon: Database },
  { name: "workflow", label: "Workflow", keywords: "process automation flow", Icon: Workflow },
  { name: "settings-2", label: "Settings", keywords: "configure options tools", Icon: Settings2 },
] as const satisfies readonly WorkspaceIconOption[];

export type WorkspaceIconName = (typeof WORKSPACE_ICON_OPTIONS)[number]["name"];

const ICON_BY_NAME = new Map<string, LucideIcon>(
  WORKSPACE_ICON_OPTIONS.map((option) => [option.name, option.Icon]),
);

export const WORKSPACE_ICON_NAMES: readonly WorkspaceIconName[] =
  WORKSPACE_ICON_OPTIONS.map((option) => option.name);

export function isWorkspaceIconName(value: unknown): value is WorkspaceIconName {
  return (
    typeof value === "string" &&
    ICON_BY_NAME.has(value) &&
    (WORKSPACE_ICON_NAMES as readonly string[]).includes(value)
  );
}

export function workspaceIconComponent(
  name: string | null | undefined,
): LucideIcon {
  return (name && ICON_BY_NAME.get(name)) || FileText;
}

export function workspaceIconLabel(name: string): string {
  return (
    WORKSPACE_ICON_OPTIONS.find((option) => option.name === name)?.label ??
    "Document"
  );
}

export const APP_WORKSPACE_ICONS: Record<"dx" | "city" | "sos", WorkspaceIconName> = {
  dx: "layers",
  city: "building-2",
  sos: "siren",
};

const SHARED_SECTION_ICONS: Record<string, WorkspaceIconName> = {
  chat: "message-square",
  inbox: "inbox",
  workspace: "book-open",
  drive: "folder-open",
  tasks: "clipboard-check",
  reports: "bar-chart",
  quality: "shield-check",
  forms: "file-check",
  projects: "folder-kanban",
  people: "users",
  members: "users",
  assistant: "bot",
  agents: "sparkles",
  ocr: "scan-text",
  files: "folder-open",
  overview: "layout-dashboard",
  common: "compass",
  incidents: "siren",
  alerts: "triangle-alert",
  maintenance: "wrench",
  assets: "boxes",
  budgets: "wallet",
  dispatch: "truck",
  eop: "shield-alert",
  sitrep: "file-text",
  "mutual-aid": "heart-handshake",
  rescue: "life-buoy",
  resources: "package",
  gis: "map",
  iot: "radio",
};

const PRODUCT_SECTION_ICONS: Record<
  "city" | "sos",
  Partial<Record<string, WorkspaceIconName>>
> = {
  city: {},
  sos: {
    inbox: "radio",
    projects: "map",
    forms: "shield-check",
    reports: "activity",
  },
};

const PAGE_ICONS: Record<string, WorkspaceIconName> = {
  "city-operations-overview": "building-2",
  "city-alert-center": "triangle-alert",
  "city-asset-registry": "boxes",
  "city-budget-office": "wallet",
  "city-data-ingest": "upload",
  "city-gis-workspace": "map",
  "city-incident-desk": "siren",
  "city-iot-network": "radio",
  "city-maintenance-workshop": "wrench",
  "city-manager-review": "clipboard-check",
  "city-people-admin": "users",
  "city-report-studio": "bar-chart",
  "city-technician-work": "hard-hat",
  "city-volunteer-desk": "heart-handshake",
  "sos-command-overview": "siren",
  "sos-after-action": "clipboard-check",
  "sos-dispatch-board": "radio",
  "sos-eop-console": "shield-alert",
  "sos-event-command": "zap",
  "sos-hazard-watch": "radar",
  "sos-mutual-aid": "heart-handshake",
  "sos-operator-review": "clipboard-check",
  "sos-phase-boards": "columns-3",
  "sos-rescue-operations": "life-buoy",
  "sos-resource-registry": "package",
  "sos-responder-board": "users",
  "sos-sitrep-desk": "file-text",
  "sos-volunteer-desk": "heart-handshake",
};

function sectionIcon(
  id: string,
  product: "dx" | "city" | "sos",
): WorkspaceIconName {
  if (product === "dx") {
    return SHARED_SECTION_ICONS[id] ?? "layout-grid";
  }
  return (
    PRODUCT_SECTION_ICONS[product][id] ??
    SHARED_SECTION_ICONS[id] ??
    "layout-grid"
  );
}

function pageIcon(slug: string, product: "dx" | "city" | "sos"): WorkspaceIconName {
  if (PAGE_ICONS[slug]) return PAGE_ICONS[slug];
  if (slug.endsWith("-common-workspace")) return "compass";
  if (slug.includes("overview")) {
    return product === "sos" ? "siren" : product === "dx" ? "layers" : "building-2";
  }
  if (/(incident|emergency|hazard)/.test(slug)) return "triangle-alert";
  if (/(report|analytic)/.test(slug)) return "bar-chart";
  if (/(people|team|member)/.test(slug)) return "users";
  if (/(asset|inventory)/.test(slug)) return "boxes";
  if (/(map|gis|location)/.test(slug)) return "map";
  if (/(inbox|message)/.test(slug)) return "inbox";
  if (/(wiki|knowledge|doc)/.test(slug)) return "book-open";
  if (/(task|work)/.test(slug)) return "clipboard-check";
  return "file-text";
}

/**
 * Resolve the default icon for a workspace navigation item.
 *
 * Accepted keys: `view:overview`, `page:<slug>`, `section:<id>` and
 * `module:<id>`. A bare key is treated as a section id.
 */
export function defaultWorkspaceIcon(
  itemKey: string,
  product?: string,
): WorkspaceIconName {
  const normalizedProduct: "dx" | "city" | "sos" =
    product === "sos" ? "sos" : product === "dx" ? "dx" : "city";
  const separator = itemKey.indexOf(":");
  const kind = separator === -1 ? "section" : itemKey.slice(0, separator);
  const id = separator === -1 ? itemKey : itemKey.slice(separator + 1);
  if (kind === "page") return pageIcon(id, normalizedProduct);
  if (kind === "view" || kind === "app") {
    if (id === "overview") return "layout-dashboard";
    return APP_WORKSPACE_ICONS[normalizedProduct];
  }
  return sectionIcon(id, normalizedProduct);
}
