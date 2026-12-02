// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Curated LCDP drag-and-drop business blueprints, resource column suggestions,
 * and 1-click field presets for Workspace Studio. Every instantiated widget set
 * passes client validation and auto-wires declarative governance actions.
 */
import { materializeActions } from "../../../lib/studioActions";
import {
  canAddWidget,
  nextWidgetId,
  type WorkflowArtifactSummary,
  type WorkspaceField,
  type WorkspaceProduct,
  type WorkspaceWidget,
} from "../../../lib/workspaces";

export interface StudioBlueprint {
  id: string;
  name: string;
  description: string;
  category: "city" | "sos" | "hpdi" | "data";
  products: WorkspaceProduct[];
  glyph: string;
  badge: string;
  build: (ctx: {
    product: WorkspaceProduct;
    resources: string[];
    artifacts: WorkflowArtifactSummary[];
  }) => WorkspaceWidget[];
}

export const RESOURCE_COLUMN_SUGGESTIONS: Record<string, string[]> = {
  incidents: [
    "incident_number",
    "title",
    "category",
    "severity",
    "status",
    "assigned_to",
    "reported_at",
  ],
  assets: ["asset_code", "name", "asset_type", "status", "district", "ward"],
  geofences: ["name", "zone_type", "severity", "is_active"],
  maintenance: [
    "work_order_number",
    "title",
    "priority",
    "status",
    "assigned_to",
    "scheduled_date",
  ],
  alerts: ["title", "severity", "status", "source", "created_at"],
  budgets: ["title", "category", "amount", "status", "fiscal_year"],
  events: [
    "event_code",
    "title",
    "event_type",
    "severity",
    "status",
    "district",
  ],
  dispatch: [
    "task_title",
    "priority",
    "status",
    "assigned_resource_unit_id",
    "eta_minutes",
  ],
  resources: [
    "resource_code",
    "name",
    "resource_type",
    "status",
    "capacity",
    "district",
  ],
  eop: ["title", "version", "status", "emergency_event_id", "updated_at"],
  sitrep: ["title", "status", "reporting_period_end", "emergency_event_id"],
  hazards: ["hazard_id", "title", "event_type", "severity", "status", "district"],
  afterAction: ["title", "status", "emergency_event_id", "updated_at"],
  mutualAid: ["request_number", "title", "urgency", "status", "quantity"],
  commonTasks: ["title", "status", "priority", "assignee", "dueDate"],
  commonProjects: ["name", "status", "owner", "targetDate"],
  commonWorkspaces: ["name", "para", "visibility", "owner"],
  commonPages: ["title", "folder", "updatedAt", "tags"],
  commonInbox: ["title", "channel", "status", "createdAt"],
  commonForms: ["name", "version", "status"],
  commonApprovals: ["title", "status", "requester", "dueAt"],
  commonReports: ["name", "schedule", "updatedAt"],
  commonFiles: ["name", "mimeType", "sizeBytes", "createdAt"],
  commonOcr: ["fileName", "status", "confidence", "createdAt"],
  commonKnowledge: ["title", "sourceType", "updatedAt"],
  commonAssistant: ["query", "answer", "createdAt"],
};

export interface FormFieldPreset {
  id: string;
  label: string;
  create: (index: number) => WorkspaceField;
}

export const FORM_FIELD_PRESETS: FormFieldPreset[] = [
  {
    id: "text",
    label: "+ Text",
    create: (i) => ({ name: `title_${i}`, label: "Tiêu đề / Tên", type: "text", required: true }),
  },
  {
    id: "status-select",
    label: "+ Trạng thái",
    create: () => ({
      name: "severity",
      label: "Mức độ",
      type: "select",
      options: ["low", "medium", "high", "critical"],
      defaultValue: "medium",
    }),
  },
  {
    id: "asset-ref",
    label: "+ Chọn Tài sản",
    create: () => ({
      name: "asset_id",
      label: "Tài sản hạ tầng",
      type: "select",
      optionsResource: "assets",
    }),
  },
  {
    id: "event-ref",
    label: "+ Chọn Sự kiện SOS",
    create: () => ({
      name: "emergency_event_id",
      label: "Sự kiện khẩn cấp",
      type: "select",
      optionsResource: "events",
    }),
  },
  {
    id: "geometry",
    label: "+ Toạ độ GIS",
    create: () => ({
      name: "location_json",
      label: "Vị trí bản đồ (GeoJSON)",
      type: "json",
      editor: "geometry",
    }),
  },
  {
    id: "file",
    label: "+ Tệp đính kèm",
    create: (i) => ({
      name: `attachment_${i}`,
      label: "Ảnh / Tài liệu đính kèm",
      type: "file",
      accept: "image/*,application/pdf",
      maxBytes: 10485760,
    }),
  },
  {
    id: "markdown",
    label: "+ Markdown / SOP",
    create: () => ({
      name: "markdown",
      label: "Nội dung Markdown",
      type: "markdown",
    }),
  },
  {
    id: "json",
    label: "+ Thẻ JSON",
    create: (i) => ({
      name: `metadata_json_${i}`,
      label: "Thông số cấu trúc (JSON)",
      type: "json",
      editor: "json",
      defaultValue: "{}",
    }),
  },
];

function pickArtifactId(
  artifacts: WorkflowArtifactSummary[],
  preferredNames: string[],
): string | undefined {
  for (const name of preferredNames) {
    const match = artifacts.find(
      (a) => a.active && (a.slug === name || a.name.toLowerCase().includes(name)),
    );
    if (match) return match.id;
  }
  return artifacts.find((a) => a.active)?.id;
}

function pickResource(resources: string[], candidates: string[], fallback: string): string {
  for (const key of candidates) {
    if (resources.includes(key)) return key;
  }
  return resources[0] || fallback;
}

export const STUDIO_BLUEPRINTS: StudioBlueprint[] = [
  {
    id: "incident-triage",
    name: "Bàn điều phối Sự cố & AI Triage",
    description: "Metric tổng sự cố + Bảng hàng đợi AI Triage + Form tiếp nhận & tiếp nhận xử lý.",
    category: "city",
    products: ["city", "dx"],
    glyph: "🚨",
    badge: "City Ops",
    build: ({ resources, artifacts }) => {
      const resource = pickResource(resources, ["incidents"], "incidents");
      const wfId = pickArtifactId(artifacts, ["city-workspace-actions", "incident"]);
      return [
        {
          id: "bp-inc-metric",
          type: "metric",
          title: "Sự cố đang mở",
          resource,
          width: "quarter",
        },
        {
          id: "bp-inc-table",
          type: "table",
          title: "Hàng đợi Sự cố & AI Sàng lọc",
          resource,
          columns: RESOURCE_COLUMN_SUGGESTIONS.incidents,
          width: "full",
        },
        {
          id: "bp-inc-create",
          type: "form",
          title: "Báo cáo Sự cố mới",
          action: "create",
          resource,
          presentation: "dialog",
          width: "half",
          ...(wfId ? { workflowArtifactId: wfId } : {}),
          fields: [
            { name: "title", label: "Tiêu đề sự cố", type: "text", required: true },
            {
              name: "category",
              label: "Phân loại",
              type: "select",
              options: ["drainage", "road", "lighting", "traffic", "water", "power"],
              defaultValue: "drainage",
            },
            {
              name: "severity",
              label: "Mức độ",
              type: "select",
              options: ["low", "medium", "high", "critical"],
              defaultValue: "high",
            },
            {
              name: "asset_id",
              label: "Tài sản liên quan",
              type: "select",
              optionsResource: "assets",
            },
            { name: "description", label: "Mô tả hiện trường", type: "textarea" },
          ],
        },
      ];
    },
  },
  {
    id: "gis-map-assets",
    name: "Bản đồ GIS & Danh mục Hạ tầng",
    description: "Bản đồ PostGIS toàn màn hình kèm bảng tra cứu tài sản đô thị.",
    category: "city",
    products: ["city", "sos", "dx"],
    glyph: "🗺",
    badge: "GIS · Spatial",
    build: ({ product, resources }) => {
      const resource =
        product === "sos"
          ? pickResource(resources, ["hazards", "events", "resources"], "hazards")
          : pickResource(resources, ["assets", "incidents"], "assets");
      const cols =
        resource === "hazards"
          ? ["hazard_id", "title", "severity", "status", "district", "geometry"]
          : resource === "events"
            ? ["event_code", "title", "severity", "status", "district", "location"]
            : ["asset_code", "name", "asset_type", "status", "district", "latitude", "longitude", "geometry"];
      return [
        {
          id: "bp-gis-map",
          type: "map",
          title: product === "sos" ? "Bản đồ Vùng nguy hiểm & Sự kiện" : "Bản đồ Tài sản Hạ tầng (PostGIS)",
          resource,
          columns: cols,
          width: "full",
        },
        {
          id: "bp-gis-table",
          type: "table",
          title: product === "sos" ? "Danh sách Vùng cảnh báo" : "Danh mục Tài sản chi tiết",
          resource,
          columns: RESOURCE_COLUMN_SUGGESTIONS[resource] || ["id", "name", "status"],
          width: "full",
        },
      ];
    },
  },
  {
    id: "maintenance-ops",
    name: "Xưởng Bảo trì & Lệnh Sửa chữa",
    description: "Metric lệnh bảo trì + Bảng theo dõi tiến độ + Form tạo lệnh liên kết tài sản.",
    category: "city",
    products: ["city", "dx"],
    glyph: "🔧",
    badge: "Maintenance",
    build: ({ resources, artifacts }) => {
      const resource = pickResource(resources, ["maintenance"], "maintenance");
      const wfId = pickArtifactId(artifacts, ["city-workspace-actions", "maintenance"]);
      return [
        {
          id: "bp-maint-metric",
          type: "metric",
          title: "Lệnh bảo trì đang mở",
          resource,
          width: "quarter",
        },
        {
          id: "bp-maint-table",
          type: "table",
          title: "Danh sách Lệnh Bảo trì",
          resource,
          columns: RESOURCE_COLUMN_SUGGESTIONS.maintenance,
          width: "full",
        },
        {
          id: "bp-maint-create",
          type: "form",
          title: "Tạo Lệnh Bảo trì",
          action: "create",
          resource,
          presentation: "dialog",
          width: "half",
          ...(wfId ? { workflowArtifactId: wfId } : {}),
          fields: [
            {
              name: "asset_id",
              label: "Tài sản hạ tầng",
              type: "select",
              optionsResource: "assets",
              required: true,
            },
            { name: "title", label: "Nội dung bảo trì", type: "text", required: true },
            {
              name: "priority",
              label: "Ưu tiên",
              type: "select",
              options: ["low", "medium", "high", "critical"],
              defaultValue: "medium",
            },
            { name: "scheduled_date", label: "Ngày dự kiến", type: "date", required: true },
            { name: "description", label: "Ghi chú kỹ thuật", type: "textarea" },
          ],
        },
      ];
    },
  },
  {
    id: "sos-command-pack",
    name: "Chỉ huy Khẩn cấp & Điều phối SOS",
    description: "Bản đồ sự kiện SOS + Bảng điều phối lực lượng 4 mắt + Form phát lệnh cứu hộ.",
    category: "sos",
    products: ["sos", "dx"],
    glyph: "🚁",
    badge: "SOS Command",
    build: ({ resources, artifacts }) => {
      const eventsRes = pickResource(resources, ["events"], "events");
      const dispatchRes = pickResource(resources, ["dispatch"], "dispatch");
      const resUnitRes = pickResource(resources, ["resources"], "resources");
      const wfId = pickArtifactId(artifacts, ["sos-workspace-actions", "dispatch"]);
      return [
        {
          id: "bp-sos-map",
          type: "map",
          title: "Bản đồ Chiến dịch Khẩn cấp",
          resource: eventsRes,
          columns: ["event_code", "title", "severity", "status", "district", "geometry", "location"],
          width: "full",
        },
        {
          id: "bp-sos-dispatch",
          type: "table",
          title: "Lệnh Điều phối Cứu hộ",
          resource: dispatchRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.dispatch,
          width: "half",
        },
        {
          id: "bp-sos-units",
          type: "table",
          title: "Đơn vị & Phương tiện sẵn sàng",
          resource: resUnitRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.resources,
          width: "half",
        },
        {
          id: "bp-sos-dispatch-create",
          type: "form",
          title: "Phát Lệnh Điều phối",
          action: "create",
          resource: dispatchRes,
          presentation: "dialog",
          width: "half",
          ...(wfId ? { workflowArtifactId: wfId } : {}),
          fields: [
            {
              name: "emergency_event_id",
              label: "Sự kiện khẩn cấp",
              type: "select",
              optionsResource: "events",
              required: true,
            },
            { name: "task_title", label: "Nhiệm vụ điều phối", type: "text", required: true },
            {
              name: "priority",
              label: "Mức khẩn cấp",
              type: "select",
              options: ["low", "medium", "high", "critical"],
              defaultValue: "high",
            },
            { name: "eta_minutes", label: "ETA dự kiến (phút)", type: "number" },
          ],
        },
      ];
    },
  },
  {
    id: "sos-eop-sitrep",
    name: "Kế hoạch EOP & Báo cáo SITREP",
    description: "Bảng phương án tác chiến EOP + Báo cáo nhanh SITREP + Form soạn EOP.",
    category: "sos",
    products: ["sos", "dx"],
    glyph: "📋",
    badge: "EOP · SITREP",
    build: ({ resources, artifacts }) => {
      const eopRes = pickResource(resources, ["eop"], "eop");
      const sitrepRes = pickResource(resources, ["sitrep"], "sitrep");
      const wfId = pickArtifactId(artifacts, ["sos-workspace-actions", "eop"]);
      return [
        {
          id: "bp-eop-table",
          type: "table",
          title: "Kế hoạch Ứng phó Khẩn cấp (EOP)",
          resource: eopRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.eop,
          width: "half",
        },
        {
          id: "bp-sitrep-table",
          type: "table",
          title: "Báo cáo Tình huống (SITREP)",
          resource: sitrepRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.sitrep,
          width: "half",
        },
        {
          id: "bp-eop-create",
          type: "form",
          title: "Khởi tạo Kế hoạch EOP",
          action: "create",
          resource: eopRes,
          presentation: "dialog",
          width: "half",
          ...(wfId ? { workflowArtifactId: wfId } : {}),
          fields: [
            {
              name: "emergency_event_id",
              label: "Sự kiện khẩn cấp",
              type: "select",
              optionsResource: "events",
              required: true,
            },
            { name: "title", label: "Tên phương án EOP", type: "text", required: true },
            { name: "summary", label: "Tóm tắt chỉ huy", type: "textarea", required: true },
          ],
        },
      ];
    },
  },
  {
    id: "hpdi-work-kanban",
    name: "Kanban Công việc & Lịch [H]",
    description: "Bảng Kanban kéo thả đổi trạng thái + Timeline lịch trình + Form tạo & cập nhật task.",
    category: "hpdi",
    products: ["city", "sos", "dx"],
    glyph: "▤",
    badge: "H · Work",
    build: ({ resources }) => {
      const taskRes = pickResource(resources, ["commonTasks"], "commonTasks");
      return [
        {
          id: "bp-task-metric",
          type: "metric",
          title: "Tổng công việc",
          resource: taskRes,
          width: "quarter",
        },
        {
          id: "bp-task-update",
          type: "form",
          title: "Đổi trạng thái Công việc",
          action: "update",
          resource: taskRes,
          presentation: "dialog",
          width: "half",
          fields: [
            { name: "record_id", label: "Mã công việc", type: "text", required: true },
            {
              name: "status",
              label: "Trạng thái",
              type: "select",
              options: ["todo", "doing", "done"],
              required: true,
            },
          ],
        },
        {
          id: "bp-task-create",
          type: "form",
          title: "Tạo Công việc mới",
          action: "create",
          resource: taskRes,
          presentation: "dialog",
          width: "half",
          fields: [
            { name: "title", label: "Tên công việc", type: "text", required: true },
            {
              name: "priority",
              label: "Độ ưu tiên",
              type: "select",
              options: ["low", "medium", "high"],
              defaultValue: "medium",
            },
            { name: "dueDate", label: "Hạn hoàn thành", type: "date" },
            { name: "description", label: "Mô tả chi tiết", type: "textarea" },
          ],
        },
        {
          id: "bp-task-kanban",
          type: "kanban",
          title: "Bảng Kanban Tiến độ",
          resource: taskRes,
          columns: ["title", "status", "assignee"],
          groupBy: "status",
          groups: ["todo", "doing", "done"],
          updateForm: "bp-task-update",
          width: "full",
        },
        {
          id: "bp-task-timeline",
          type: "timeline",
          title: "Lịch trình Triển khai",
          resource: taskRes,
          columns: ["title", "dueDate", "status"],
          width: "full",
        },
      ];
    },
  },
  {
    id: "hpdi-hitl-approvals",
    name: "Cổng Phê duyệt HITL 4 mắt [P]",
    description: "Danh sách hồ sơ chờ phê duyệt + Form trình duyệt & ký quyết định HITL.",
    category: "hpdi",
    products: ["city", "sos", "dx"],
    glyph: "✓",
    badge: "P · HITL",
    build: ({ resources }) => {
      const appRes = pickResource(resources, ["commonApprovals"], "commonApprovals");
      return [
        {
          id: "bp-app-metric",
          type: "metric",
          title: "Hồ sơ Phê duyệt",
          resource: appRes,
          width: "quarter",
        },
        {
          id: "bp-app-table",
          type: "table",
          title: "Hàng đợi Phê duyệt 4 mắt",
          resource: appRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.commonApprovals,
          width: "full",
        },
        {
          id: "bp-app-create",
          type: "form",
          title: "Gửi Yêu cầu Phê duyệt",
          action: "create",
          resource: appRes,
          presentation: "dialog",
          width: "half",
          fields: [
            { name: "title", label: "Tiêu đề đề xuất", type: "text", required: true },
            { name: "summary", label: "Lý do & tài liệu kèm", type: "textarea", required: true },
          ],
        },
        {
          id: "bp-app-decide",
          type: "form",
          title: "Ký Quyết định HITL",
          action: "execute",
          resource: appRes,
          presentation: "dialog",
          width: "half",
          fields: [
            { name: "record_id", label: "Mã hồ sơ", type: "text", required: true },
            {
              name: "status",
              label: "Quyết định",
              type: "select",
              options: ["approved", "rejected"],
              required: true,
            },
            { name: "comment", label: "Ý kiến thẩm định", type: "textarea" },
          ],
        },
      ];
    },
  },
  {
    id: "hpdi-wiki-sop",
    name: "Kho Tri thức Wiki & SOP Phi tuyến [D]",
    description: "Quản lý trang Wiki SOP Markdown + mẫu sơ đồ workflow phi tuyến sẵn sàng chỉnh sửa.",
    category: "hpdi",
    products: ["city", "sos", "dx"],
    glyph: "📖",
    badge: "D · Wiki",
    build: ({ resources }) => {
      const wsRes = pickResource(resources, ["commonWorkspaces"], "commonWorkspaces");
      const pageRes = pickResource(resources, ["commonPages"], "commonPages");
      return [
        {
          id: "bp-wiki-spaces",
          type: "table",
          title: "Không gian Tri thức (PARA)",
          resource: wsRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.commonWorkspaces,
          width: "half",
        },
        {
          id: "bp-wiki-pages",
          type: "table",
          title: "Trang Wiki & Quy trình SOP",
          resource: pageRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.commonPages,
          width: "half",
        },
        {
          id: "bp-wiki-create",
          type: "form",
          title: "Soạn Tài liệu Wiki & SOP",
          action: "create",
          resource: pageRes,
          presentation: "dialog",
          width: "full",
          fields: [
            {
              name: "workspaceId",
              label: "Không gian tri thức",
              type: "select",
              optionsResource: wsRes,
              required: true,
            },
            { name: "title", label: "Tiêu đề SOP / Tài liệu", type: "text", required: true },
            { name: "markdown", label: "Nội dung Markdown", type: "markdown", required: true },
          ],
        },
      ];
    },
  },
  {
    id: "lakehouse-analytics",
    name: "Biểu đồ Phân tích & Báo cáo [D]",
    description: "Thẻ tổng hợp số liệu + Biểu đồ cột thống kê theo danh mục + Bảng chi tiết.",
    category: "data",
    products: ["city", "sos", "dx"],
    glyph: "▥",
    badge: "D · Analytics",
    build: ({ product, resources }) => {
      const resource =
        product === "sos"
          ? pickResource(resources, ["events", "dispatch", "commonTasks"], "events")
          : pickResource(resources, ["incidents", "assets", "commonTasks"], "incidents");
      const groupCol =
        resource === "incidents" || resource === "events" ? "severity" : "status";
      return [
        {
          id: "bp-bi-metric",
          type: "metric",
          title: "Tổng bản ghi phân tích",
          resource,
          width: "quarter",
        },
        {
          id: "bp-bi-chart",
          type: "chart",
          title: "Phân bố theo mức độ / trạng thái",
          resource,
          chartType: "bar",
          aggregation: "count",
          columns: [groupCol, "id"],
          width: "half",
        },
        {
          id: "bp-bi-table",
          type: "table",
          title: "Dữ liệu Nguồn Lakehouse",
          resource,
          columns: RESOURCE_COLUMN_SUGGESTIONS[resource] || ["id", groupCol, "status"],
          width: "full",
        },
      ];
    },
  },
  {
    id: "ai-ocr-rag",
    name: "OCR Tài liệu & Trợ lý AI RAG [I]",
    description: "Hàng đợi trích xuất OCR + Form tải PDF/ảnh + Trợ lý AI hỏi đáp kho tri thức.",
    category: "data",
    products: ["city", "sos", "dx"],
    glyph: "✨",
    badge: "I · AI & OCR",
    build: ({ resources }) => {
      const ocrRes = pickResource(resources, ["commonOcr"], "commonOcr");
      const ragRes = pickResource(resources, ["commonAssistant"], "commonAssistant");
      return [
        {
          id: "bp-ocr-table",
          type: "table",
          title: "Lịch sử Trích xuất Tài liệu (OCR)",
          resource: ocrRes,
          columns: RESOURCE_COLUMN_SUGGESTIONS.commonOcr,
          width: "half",
        },
        {
          id: "bp-ocr-upload",
          type: "form",
          title: "Trích xuất Tài liệu mới",
          action: "create",
          resource: ocrRes,
          presentation: "dialog",
          width: "half",
          fields: [
            {
              name: "file",
              label: "Tệp văn bản / Ảnh quét",
              type: "file",
              accept: "image/*,application/pdf",
              maxBytes: 10485760,
              required: true,
            },
            { name: "documentType", label: "Loại văn bản", type: "text" },
          ],
        },
        {
          id: "bp-rag-query",
          type: "form",
          title: "Hỏi Trợ lý AI (RAG)",
          action: "execute",
          resource: ragRes,
          presentation: "inline",
          width: "half",
          fields: [
            { name: "question", label: "Câu hỏi nghiệp vụ / SOP", type: "textarea", required: true },
          ],
        },
      ];
    },
  },
];

/**
 * Instantiate a business blueprint into collision-free widgets inserted at
 * `insertIndex` (or appended at the end) with declarative actions auto-wired.
 */
export function instantiateBlueprint(
  blueprintId: string,
  existingWidgets: WorkspaceWidget[],
  product: WorkspaceProduct,
  resources: string[],
  artifacts: WorkflowArtifactSummary[],
  insertIndex?: number,
): { widgets: WorkspaceWidget[]; insertedIds: string[] } | null {
  const bp = STUDIO_BLUEPRINTS.find((item) => item.id === blueprintId);
  if (!bp) return null;

  const rawWidgets = bp.build({ product, resources, artifacts });
  const usedIds = existingWidgets.map((w) => w.id);
  const idRemap = new Map<string, string>();
  const added: WorkspaceWidget[] = [];

  for (const raw of rawWidgets) {
    if (!canAddWidget([...existingWidgets, ...added], raw.type)) continue;
    const nextId = nextWidgetId(raw.type, usedIds);
    usedIds.push(nextId);
    idRemap.set(raw.id, nextId);
    added.push({ ...structuredClone(raw), id: nextId });
  }

  for (const w of added) {
    if (w.updateForm && idRemap.has(w.updateForm)) {
      w.updateForm = idRemap.get(w.updateForm);
    }
  }

  const combined = [...existingWidgets];
  const targetIdx =
    insertIndex !== undefined && insertIndex >= 0 && insertIndex <= combined.length
      ? insertIndex
      : combined.length;
  combined.splice(targetIdx, 0, ...added);

  const wired = materializeActions(combined);
  return {
    widgets: wired,
    insertedIds: added.map((w) => w.id),
  };
}
