// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Business-layer classification & structured extraction for Tier-2 OCR jobs.
 * Turns raw key/value OCR extractions into concrete operational payloads
 * (Tasks, HITL Budget Approvals, City Asset Registry, Incident/Maintenance, RAG).
 */

export interface OcrInputField {
  name: string;
  value: string | number;
  confidence?: number;
  status: string;
  page?: number;
}

export interface OcrInputPage {
  page?: number;
  text?: string;
}

export interface OcrJobLike {
  id: string;
  fileId: string;
  status: string;
  redacted?: boolean;
  fields?: OcrInputField[];
  pages?: OcrInputPage[];
  source?: 'engine' | 'client_text';
  engine?: { name: string; languages: string; durationMs: number };
}

export type OcrDocumentKind =
  | 'directive_tasks'
  | 'invoice_budget'
  | 'procurement_assets'
  | 'incident_maintenance'
  | 'general_knowledge';

export interface ParsedOcrTask {
  id: string;
  title: string;
  assigneeHint?: string;
  dueDate?: string;
  estimateHours?: number;
  location?: string;
}

export interface ParsedLineItem {
  name: string;
  code?: string;
  category?: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  location?: string;
}

export interface InvoiceSummary {
  invoiceNumber?: string;
  vendor?: string;
  taxCode?: string;
  date?: string;
  department?: string;
  declaredTotal?: number;
  computedTotal: number;
  vatAmount?: number;
  grandTotal: number;
  reconciled: boolean | null;
  delta: number;
}

export interface ParsedAssetItem {
  name: string;
  asset_code?: string;
  feature_type: string;
  category: string;
  status: 'active' | 'maintenance';
  address?: string;
  district?: string;
  city?: string;
  owner?: string;
  managing_unit?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  properties_json: Record<string, unknown>;
}

export interface PiiFinding {
  kind: 'email' | 'phone' | 'id';
  sample: string;
}

export interface OcrBusinessAnalysis {
  kind: OcrDocumentKind;
  kindLabel: string;
  kindBadgeTone: 'ok' | 'warn' | 'bad' | 'neutral';
  summary: string;
  documentTitle: string;
  rawText: string;
  piiFindings: PiiFinding[];
  parsedTasks: ParsedOcrTask[];
  lineItems: ParsedLineItem[];
  invoiceSummary: InvoiceSummary;
  parsedAssets: ParsedAssetItem[];
  incidentPrefill: Record<string, unknown>;
  maintenancePrefill: Record<string, unknown>;
  budgetTransactionPrefill: Record<string, unknown>;
}

export interface OcrDemoPreset {
  id: string;
  kind: OcrDocumentKind;
  badge: string;
  title: string;
  subtitle: string;
  filename: string;
  text: string;
}

export const OCR_DEMO_PRESETS: OcrDemoPreset[] = [
  {
    id: 'directive-storm-hue',
    kind: 'directive_tasks',
    badge: 'Công điện → Tạo 3 Tasks',
    title: 'Công điện 06/CĐ-PCTT ứng trực bão số 6',
    subtitle: 'Bóc tách chỉ đạo khẩn thành danh sách đầu việc có hạn chót & giờ ước tính, có 1 trường mờ để duyệt HITL.',
    filename: 'cong-dien-ung-pho-bao-so-6-hue.txt',
    text: `Số công điện: 06/CĐ-PCTT
Loại văn bản: Công điện chỉ đạo khẩn
Tiêu đề: Triển khai trực chiến ứng phó bão số 6 tại TP. Huế
Đơn vị ban hành: Ban Chỉ huy PCTT & TKCN TP. Huế
Mức báo động: BĐ??
Địa bàn trọng điểm: Cầu Trường Tiền, Chợ Đông Ba, Đập Đá, Phường Vỹ Dạ
Hạn hoàn thành: 2026-12-06
Nhiệm vụ thực hiện:
| Đầu việc | Phụ trách | Hạn | Giờ | Vị trí |
| Kiểm tra, khơi thông cống thoát nước chống ngập khu vực Chợ Đông Ba | Đội Hạ tầng 1 | 2026-12-04 | 6 | Chợ Đông Ba, Huế |
| Lắp đặt máy bơm dự phòng và kiểm tra tủ điện trạm bơm Đập Đá | Tổ Cơ điện | 2026-12-05 | 4 | Đập Đá, TP. Huế |
| Cắm biển cảnh báo ngập lụt và trực gác chốt giao thông bờ Bắc sông Hương | Đội Xung kích | 2026-12-05 | 8 | Cầu Trường Tiền, Huế |`,
  },
  {
    id: 'invoice-pump-repair',
    kind: 'invoice_budget',
    badge: 'Hóa đơn → Duyệt Ngân sách HITL',
    title: 'Hóa đơn sửa chữa Trạm bơm An Cựu (48.5 triệu)',
    subtitle: 'Parse bảng 3 hạng mục vật tư, tự kiểm tổng tiền 48.500.000 VNĐ & gửi cổng phê duyệt 4 mắt.',
    filename: 'hoa-don-sua-chua-tram-bom-48tr.txt',
    text: `Loại văn bản: Hóa đơn GTGT sửa chữa hạ tầng
Số hóa đơn: HD-2026-0892
Tiêu đề: Nghiệm thu sửa chữa khẩn cấp trạm bơm tiêu úng An Cựu
Nhà cung cấp: Công ty CP Cơ điện Miền Trung
Mã số thuế: MST??
Ngày lập: 2026-12-01
Đơn vị đề nghị: Ban Quản lý Hạ tầng Đô thị Huế
Bảng chi tiết hóa đơn:
| STT | Hạng mục | ĐVT | SL | Đơn giá | Thành tiền |
| 1 | Cuộn dây đồng & bảo dưỡng động cơ bơm chìm 15kW | Bộ | 2 | 12.500.000 | 25.000.000 |
| 2 | Thay van một chiều DN200 chống trào ngược | Cái | 3 | 4.500.000 | 13.500.000 |
| 3 | Tủ khởi động mềm & rơ-le bảo vệ mất pha | Tủ | 1 | 10.000.000 | 10.000.000 |
Thuế VAT: 0
Tổng cộng: 48.500.000 VNĐ`,
  },
  {
    id: 'procurement-city-assets',
    kind: 'procurement_assets',
    badge: 'Bảng kê mua sắm → Cập nhật Tài sản',
    title: 'Bảng kê bàn giao 3 thiết bị quan trắc & bơm',
    subtitle: 'Bóc tách mã tài sản, cấu hình kỹ thuật và vị trí lắp đặt để đăng ký trực tiếp vào City Asset Registry.',
    filename: 'bang-ke-mua-sam-thiet-bi-ha-tang-2026.txt',
    text: `Loại văn bản: Bảng kê mua sắm & bàn giao tài sản hạ tầng
Số chứng từ: BB-MS-2026-114
Tiêu đề: Bàn giao thiết bị phòng chống ngập lụt đô thị đợt 2/2026
Đơn vị tiếp nhận: Trung tâm Hạ tầng SynapseCity Huế
Đơn vị cung cấp: Công ty Thiết bị Đô thị Thông minh
Địa điểm bàn giao: 18 Lê Lợi, TP. Huế
Danh sách thiết bị:
| Mã TS | Tên thiết bị | Loại | SL | Đơn giá | Vị trí |
| AST-PUMP-2026-01 | Máy bơm chìm chống ngập công suất 22kW | pump_station | 1 | 85.000.000 | Trạm bơm Bạch Hổ, TP. Huế |
| AST-IOT-WL-09 | Cảm biến siêu âm đo mực nước SOSA IoT | water_sensor | 2 | 12.000.000 | Cống phát điện & Đập Đá, Huế |
| AST-GEN-45KVA | Máy phát điện dự phòng 45kVA vỏ chống ồn | power_generator | 1 | 145.000.000 | Trung tâm Điều hành IOC Huế |
Tổng giá trị mua sắm: 254.000.000 VNĐ`,
  },
  {
    id: 'incident-field-pii',
    kind: 'incident_maintenance',
    badge: 'Biên bản → Ẩn PII, Sự cố & RAG',
    title: 'Biên bản phản ánh sụt lún đường Hùng Vương',
    subtitle: 'Phát hiện SĐT/CCCD nhạy cảm cần Redact PII, sau đó chuyển thành Sự cố City hoặc Lệnh bảo trì & nạp RAG.',
    filename: 'bien-ban-su-co-ngap-duong-hung-vuong.txt',
    text: `Loại văn bản: Biên bản kiểm tra sự cố hiện trường
Số biên bản: BBSC-2026-041
Tiêu đề: Sụt lún mặt đường và hư hỏng nắp hố ga đường Hùng Vương
Mức độ: high
Danh mục sự cố: damage
Địa chỉ: Ngã tư Hùng Vương - Bà Triệu, Phường Phú Hội, TP. Huế
Tọa độ: 16.4637, 107.5909
Người báo tin: Trần Văn Minh
Số điện thoại: 0914556789
Số CCCD: 046095001234
Email liên hệ: minhtran.hue@example.com
Mô tả hiện trạng: Nắp hố ga gang bị nứt vỡ gây mất an toàn giao thông khi mưa lớn; cần rào chắn và thay thế trong 24 giờ.`,
  },
];

function normalized(value: unknown): string {
  return String(value ?? '').trim();
}

function foldVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Parse Vietnamese/English monetary figures into integer VND. */
export function parseMoneyVnd(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  let text = String(raw ?? '').trim().toLowerCase();
  if (!text) return undefined;
  const millionMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:tr|trieu|triệu)/i);
  if (millionMatch) {
    const val = Number(millionMatch[1].replace(',', '.'));
    return Number.isFinite(val) ? Math.round(val * 1_000_000) : undefined;
  }
  text = text.replace(/(vnđ|vnd|đ|dong|đồng)/gi, '').trim();
  const digitsMatch = text.match(/\d[\d.,\s]*/);
  if (!digitsMatch) return undefined;
  let numStr = digitsMatch[0].replace(/\s+/g, '');
  // Thousand-separated like 12.500.000 or 12,500,000 or 48.500
  if (/^\d{1,3}([.,]\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/[.,]/g, '');
  } else {
    numStr = numStr.replace(/[.,](?=\d{3}(?:$|[.,]))/g, '').replace(',', '.');
  }
  const parsed = Number(numStr);
  return Number.isFinite(parsed) ? Math.round(parsed) : undefined;
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} VNĐ`;
}

function fieldLookup(fields: OcrInputField[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const field of fields) {
    if (field.status === 'rejected') continue;
    const key = foldVietnamese(field.name);
    if (!map.has(key)) map.set(key, normalized(field.value));
  }
  return map;
}

function findField(map: Map<string, string>, candidates: string[]): string | undefined {
  for (const cand of candidates) {
    const c = foldVietnamese(cand);
    const exact = map.get(c);
    if (exact) return exact;
    for (const [k, v] of map.entries()) {
      if (k.includes(c) && v) return v;
    }
  }
  return undefined;
}

function detectPii(text: string, redacted?: boolean): PiiFinding[] {
  if (redacted) return [];
  const findings: PiiFinding[] = [];
  const seen = new Set<string>();
  const rules: Array<{ kind: PiiFinding['kind']; re: RegExp }> = [
    { kind: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
    { kind: 'phone', re: /(?:\+84|0)(?:3|5|7|8|9)\d{8}\b|\b\d{3,4}[.\s-]\d{3}[.\s-]\d{3,4}\b/g },
    { kind: 'id', re: /\b\d{9,12}\b/g },
  ];
  for (const rule of rules) {
    for (const match of text.matchAll(rule.re)) {
      const sample = match[0];
      const key = `${rule.kind}:${sample}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ kind: rule.kind, sample });
      if (findings.length >= 12) return findings;
    }
  }
  return findings;
}

function splitPipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^[:\-\s]+$/.test(c));
}

function parsePipeTables(rawText: string): Array<{ headers: string[]; rows: string[][] }> {
  const lines = rawText.split(/\r?\n/);
  const tables: Array<{ headers: string[]; rows: string[][] }> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('|') && line.split('|').length >= 3) {
      const headers = splitPipeRow(line);
      const rows: string[][] = [];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j].trim();
        if (!next.includes('|')) break;
        const cells = splitPipeRow(next);
        if (!isSeparatorRow(cells)) rows.push(cells);
        j++;
      }
      if (rows.length > 0 && !isSeparatorRow(headers)) {
        tables.push({ headers, rows });
      }
      i = j;
      continue;
    }
    i++;
  }
  return tables;
}

function headerIndex(headers: string[], patterns: string[]): number {
  const folded = headers.map((h) => foldVietnamese(h));
  for (const pat of patterns) {
    const idx = folded.findIndex((h) => h === pat || h.includes(pat));
    if (idx >= 0) return idx;
  }
  return -1;
}

function parseTasks(rawText: string, fields: OcrInputField[], defaultDue?: string, defaultLocation?: string): ParsedOcrTask[] {
  const tasks: ParsedOcrTask[] = [];
  const seen = new Set<string>();
  const addTask = (task: Omit<ParsedOcrTask, 'id'>) => {
    const title = task.title.trim();
    if (!title || title.length < 4) return;
    const key = foldVietnamese(title);
    if (seen.has(key)) return;
    seen.add(key);
    tasks.push({ id: `task-${tasks.length + 1}`, ...task, title: title.slice(0, 220) });
  };

  for (const table of parsePipeTables(rawText)) {
    const titleIdx = headerIndex(table.headers, ['dau viec', 'nhiem vu', 'cong viec', 'noi dung', 'task', 'hang muc']);
    if (titleIdx < 0) continue;
    // Skip invoice/asset quantity-price tables unless explicitly task-oriented
    const priceIdx = headerIndex(table.headers, ['don gia', 'thanh tien']);
    if (priceIdx >= 0 && headerIndex(table.headers, ['dau viec', 'nhiem vu', 'cong viec', 'task']) < 0) continue;

    const assigneeIdx = headerIndex(table.headers, ['phu trach', 'don vi', 'nguoi', 'assignee']);
    const dueIdx = headerIndex(table.headers, ['han', 'deadline', 'ngay']);
    const hoursIdx = headerIndex(table.headers, ['gio', 'hours']);
    const locIdx = headerIndex(table.headers, ['vi tri', 'dia diem', 'khu vuc', 'location']);

    for (const row of table.rows) {
      const title = row[titleIdx] || '';
      const hoursRaw = hoursIdx >= 0 ? Number(String(row[hoursIdx] || '').replace(/[^\d.]/g, '')) : NaN;
      addTask({
        title,
        assigneeHint: assigneeIdx >= 0 ? row[assigneeIdx] || undefined : undefined,
        dueDate: (dueIdx >= 0 ? row[dueIdx] : undefined) || defaultDue,
        estimateHours: Number.isFinite(hoursRaw) && hoursRaw > 0 ? hoursRaw : undefined,
        location: (locIdx >= 0 ? row[locIdx] : undefined) || defaultLocation,
      });
    }
  }

  for (const field of fields) {
    if (field.status === 'rejected') continue;
    const f = foldVietnamese(field.name);
    if (/^(dau viec|nhiem vu|cong viec|task)\b/.test(f)) {
      addTask({ title: String(field.value), dueDate: defaultDue, location: defaultLocation });
    }
  }

  if (tasks.length === 0) {
    for (const line of rawText.split(/\r?\n/)) {
      const m = line.trim().match(/^(?:\d+[.)]\s*|[-*•]\s+)(.+)$/);
      if (!m) continue;
      let title = m[1].trim();
      if (/^(stt|tong cong|thue vat|ghi chu)/i.test(foldVietnamese(title))) continue;
      let dueDate = defaultDue;
      let estimateHours: number | undefined;
      const dueMatch = title.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (dueMatch) dueDate = dueMatch[1];
      const hMatch = title.match(/(\d+(?:\.\d+)?)\s*(?:h|gio|giờ)\b/i);
      if (hMatch) estimateHours = Number(hMatch[1]);
      title = title.replace(/\((?:han|hạn|deadline)[^)]*\)/gi, '').trim();
      addTask({ title, dueDate, estimateHours, location: defaultLocation });
    }
  }

  return tasks.slice(0, 20);
}

function parseLineItems(rawText: string, defaultLocation?: string): ParsedLineItem[] {
  const items: ParsedLineItem[] = [];
  for (const table of parsePipeTables(rawText)) {
    const nameIdx = headerIndex(table.headers, ['ten thiet bi', 'hang muc', 'ten hang', 'vat tu', 'san pham', 'thiet bi', 'mo ta']);
    const qtyIdx = headerIndex(table.headers, ['sl', 'so luong', 'qty']);
    const priceIdx = headerIndex(table.headers, ['don gia', 'gia', 'unit price']);
    const totalIdx = headerIndex(table.headers, ['thanh tien', 'tong', 'total']);
    if (nameIdx < 0 && priceIdx < 0) continue;

    const codeIdx = headerIndex(table.headers, ['ma ts', 'ma', 'code', 'sku']);
    const catIdx = headerIndex(table.headers, ['loai', 'danh muc', 'category', 'type']);
    const unitIdx = headerIndex(table.headers, ['dvt', 'don vi tinh', 'unit']);
    const locIdx = headerIndex(table.headers, ['vi tri', 'dia diem', 'location']);

    for (const row of table.rows) {
      const name = (nameIdx >= 0 ? row[nameIdx] : row[1] || row[0] || '').trim();
      if (!name) continue;
      const qtyRaw = qtyIdx >= 0 ? Number(String(row[qtyIdx] || '1').replace(/[^\d.]/g, '')) : 1;
      const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
      const parsedUnitPrice = priceIdx >= 0 ? parseMoneyVnd(row[priceIdx]) : undefined;
      const parsedTotal = totalIdx >= 0 ? parseMoneyVnd(row[totalIdx]) : undefined;
      const unitPrice = parsedUnitPrice ?? (parsedTotal !== undefined ? Math.round(parsedTotal / quantity) : 0);
      const lineTotal = parsedTotal ?? unitPrice * quantity;
      items.push({
        name,
        code: codeIdx >= 0 ? row[codeIdx] || undefined : undefined,
        category: catIdx >= 0 ? row[catIdx] || undefined : undefined,
        unit: unitIdx >= 0 ? row[unitIdx] || undefined : undefined,
        quantity,
        unitPrice,
        lineTotal,
        location: (locIdx >= 0 ? row[locIdx] : undefined) || defaultLocation,
      });
    }
  }

  // Fallback for "Name | SL: 2 | Đơn giá: 14.500.000" or "- Name (SL: 2, Đơn giá: 14.500.000)"
  if (items.length === 0) {
    for (const line of rawText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('-') && !/^\d+[.)]/.test(trimmed)) continue;
      const slMatch = trimmed.match(/\b(?:sl|số lượng|qty)\s*[:=]\s*(\d+(?:\.\d+)?)/i);
      const priceMatch = trimmed.match(/\b(?:đơn giá|don gia|giá|gia|price)\s*[:=]\s*([\d.,]+\s*(?:tr|triệu|vnđ|vnd|đ)?)/i);
      if (!slMatch && !priceMatch) continue;
      const cleanName = trimmed
        .replace(/^[-*•\d.)]+\s*/, '')
        .split(/\||\(|\bsl\s*[:=]/i)[0]
        .trim();
      if (!cleanName) continue;
      const quantity = slMatch ? Math.max(1, Number(slMatch[1])) : 1;
      const unitPrice = priceMatch ? parseMoneyVnd(priceMatch[1]) ?? 0 : 0;
      items.push({
        name: cleanName,
        quantity,
        unitPrice,
        lineTotal: quantity * unitPrice,
        location: defaultLocation,
      });
    }
  }

  return items;
}

function classifyDocument(rawText: string, fields: OcrInputField[], filename?: string): OcrDocumentKind {
  const fMap = fieldLookup(fields);
  const hint = foldVietnamese(
    [
      findField(fMap, ['loai van ban', 'loai tai lieu', 'category', 'type', 'document type']) || '',
      findField(fMap, ['tieu de', 'title']) || '',
      filename || '',
      rawText.slice(0, 1200),
    ].join(' '),
  );

  if (/(bang ke mua sam|mua sam|ban giao thiet bi|nhap kho tai san|danh sach thiet bi|ma ts|ast-)/.test(hint)) {
    return 'procurement_assets';
  }
  if (/(hoa don|phieu chi|gtgt|vat|ma so thue|nha cung cap|so hoa don|thanh tien|tong cong)/.test(hint)) {
    return 'invoice_budget';
  }
  if (/(cong dien|chi dao|bao so|ung pho|ung truc|nhiem vu|dau viec|trien khai)/.test(hint)) {
    return 'directive_tasks';
  }
  if (/(bien ban|su co|hien truong|sut lun|ngap lut|bao tri|hu hong|nguoi bao|cccd)/.test(hint)) {
    return 'incident_maintenance';
  }
  return 'general_knowledge';
}

const KIND_META: Record<OcrDocumentKind, { label: string; tone: OcrBusinessAnalysis['kindBadgeTone']; summary: string }> = {
  directive_tasks: {
    label: 'Công điện / Chỉ đạo → Tạo Tasks',
    tone: 'warn',
    summary: 'Bóc tách đầu việc từ văn bản chỉ đạo để giao thẳng vào Dự án & Kanban vận hành.',
  },
  invoice_budget: {
    label: 'Hóa đơn / Phiếu chi → Duyệt Ngân sách HITL',
    tone: 'ok',
    summary: 'Đối chiếu dòng hàng hóa & tổng tiền hóa đơn, gửi cổng phê duyệt 4 mắt hoặc sổ ngân sách.',
  },
  procurement_assets: {
    label: 'Bảng kê mua sắm → Cập nhật Tài sản City',
    tone: 'ok',
    summary: 'Chuyển danh mục thiết bị mới mua sắm thành hồ sơ đăng ký tài sản hạ tầng.',
  },
  incident_maintenance: {
    label: 'Biên bản hiện trường → Ẩn PII, Sự cố / Bảo trì',
    tone: 'bad',
    summary: 'Kiểm tra ẩn thông tin nhạy cảm (PII), mở sự cố/lệnh bảo trì và nạp kho tri thức RAG.',
  },
  general_knowledge: {
    label: 'Tài liệu / SOP chung → Kho tri thức RAG',
    tone: 'neutral',
    summary: 'Chuẩn hóa nội dung sau duyệt OCR và nạp vào bộ nhớ trợ lý AI RAG có trích dẫn.',
  },
};

export function analyzeOcrJob(job: OcrJobLike, resolvedFilename?: string): OcrBusinessAnalysis {
  const fields = job.fields ?? [];
  const fMap = fieldLookup(fields);
  const rawFromPages = (job.pages ?? []).map((p) => String(p.text || '')).filter(Boolean).join('\n').trim();
  const rawText = rawFromPages || fields.map((f) => `${f.name}: ${f.value}`).join('\n');

  const kind = classifyDocument(rawText, fields, resolvedFilename || job.fileId);
  const meta = KIND_META[kind];

  const documentTitle =
    findField(fMap, ['tieu de', 'ten tai lieu', 'ten van ban', 'subject', 'title'])
    || findField(fMap, ['so cong dien', 'so hoa don', 'so chung tu', 'so bien ban'])
    || resolvedFilename
    || job.fileId;

  const defaultLocation = findField(fMap, ['dia chi', 'dia diem', 'dia ban', 'vi tri', 'address', 'location']);
  const defaultDue = findField(fMap, ['han hoan thanh', 'han', 'deadline', 'ngay hen']);
  const department = findField(fMap, ['don vi ban hanh', 'don vi de nghi', 'don vi tiep nhan', 'don vi', 'phong ban']);

  const piiFindings = detectPii(rawText, job.redacted);
  const lineItems = parseLineItems(rawText, defaultLocation);
  const parsedTasks = parseTasks(rawText, fields, defaultDue, defaultLocation);

  // Invoice summary & math reconciliation
  const computedTotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const declaredTotal = parseMoneyVnd(
    findField(fMap, ['tong cong', 'tong gia tri mua sam', 'tong tien', 'tong thanh toan', 'total', 'amount']),
  );
  const vatAmount = parseMoneyVnd(findField(fMap, ['thue vat', 'vat', 'thue gtgt'])) ?? 0;
  const grandTotal = computedTotal + vatAmount;
  const targetForReconcile = computedTotal > 0 ? grandTotal : 0;
  const reconciled = declaredTotal !== undefined && targetForReconcile > 0
    ? Math.abs(declaredTotal - targetForReconcile) <= 1000
    : null;
  const delta = declaredTotal !== undefined && targetForReconcile > 0
    ? declaredTotal - targetForReconcile
    : 0;

  const invoiceSummary: InvoiceSummary = {
    invoiceNumber: findField(fMap, ['so hoa don', 'so chung tu', 'invoice']),
    vendor: findField(fMap, ['nha cung cap', 'don vi cung cap', 'vendor', 'cong ty']),
    taxCode: findField(fMap, ['ma so thue', 'mst', 'tax']),
    date: findField(fMap, ['ngay lap', 'ngay', 'date']),
    department,
    declaredTotal,
    computedTotal,
    vatAmount,
    grandTotal: declaredTotal ?? grandTotal,
    reconciled,
    delta,
  };

  // Map line items to City Asset Registry form fields (`asset-create`)
  const parsedAssets: ParsedAssetItem[] = lineItems.map((item, idx) => ({
    name: item.name,
    asset_code: item.code || `OCR-AST-${idx + 1}`,
    feature_type: item.category || 'equipment',
    category: item.category || 'infrastructure',
    status: 'active',
    address: item.location || defaultLocation || '',
    district: defaultLocation?.includes('Huế') ? 'Thành phố Huế' : '',
    city: defaultLocation?.includes('Huế') ? 'Huế' : '',
    owner: department || 'Trung tâm Hạ tầng SynapseCity',
    managing_unit: department || '',
    description: `Nhập từ OCR (${documentTitle}). SL: ${item.quantity}, Đơn giá: ${formatVnd(item.unitPrice)}`,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    properties_json: {
      ocrJobId: job.id,
      sourceDocument: documentTitle,
      quantity: item.quantity,
      unitPriceVnd: item.unitPrice,
      lineTotalVnd: item.lineTotal,
      vendor: invoiceSummary.vendor,
    },
  }));

  // Coordinate parsing for Incidents
  const coordStr = findField(fMap, ['toa do', 'coordinates', 'latlng']) || '';
  const coordMatch = coordStr.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
  const rawCategory = foldVietnamese(findField(fMap, ['danh muc su co', 'danh muc', 'category']) || '');
  const category = ['damage', 'malfunction', 'safety_hazard', 'vandalism', 'other'].includes(rawCategory)
    ? rawCategory
    : 'damage';
  const rawSeverity = foldVietnamese(findField(fMap, ['muc do', 'severity', 'uu tien']) || '');
  const severity = ['low', 'medium', 'high', 'critical'].includes(rawSeverity) ? rawSeverity : 'high';
  const incidentDesc = findField(fMap, ['mo ta hien trang', 'mo ta', 'noi dung', 'description'])
    || rawText.slice(0, 600);

  const incidentPrefill: Record<string, unknown> = {
    title: documentTitle,
    category,
    severity,
    description: `${incidentDesc}\n[Nguồn OCR: ${resolvedFilename || job.fileId}]`,
    ...(defaultLocation ? { address: defaultLocation } : {}),
    ...(coordMatch ? { latitude: Number(coordMatch[1]), longitude: Number(coordMatch[2]) } : {}),
  };

  const maintenancePrefill: Record<string, unknown> = {
    title: `[Bảo trì từ OCR] ${documentTitle}`,
    priority: severity,
    scheduled_date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    description: incidentDesc,
    ...(invoiceSummary.grandTotal > 0 ? { estimated_cost: invoiceSummary.grandTotal } : {}),
  };

  const budgetTransactionPrefill: Record<string, unknown> = {
    amount: invoiceSummary.grandTotal || declaredTotal || 0,
    description: `${documentTitle}${invoiceSummary.invoiceNumber ? ` (${invoiceSummary.invoiceNumber})` : ''}${invoiceSummary.vendor ? ` - ${invoiceSummary.vendor}` : ''}`,
    transaction_type: 'expense',
  };

  return {
    kind,
    kindLabel: meta.label,
    kindBadgeTone: meta.tone,
    summary: meta.summary,
    documentTitle,
    rawText,
    piiFindings,
    parsedTasks,
    lineItems,
    invoiceSummary,
    parsedAssets,
    incidentPrefill,
    maintenancePrefill,
    budgetTransactionPrefill,
  };
}
