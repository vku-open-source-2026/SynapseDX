// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

export const HPDI_METHOD_VERSION = 'dx-os-ch2-v1';
export const HPDI_RECORDS_PATH = '/v1/capabilities/hpdi/assessments';
export const HPDI_AXIS_MAX = 30;
export const HPDI_PROFILES = { sme: 'SME · Phụ lục I', enterprise: 'Doanh nghiệp lớn · Phụ lục II' } as const;
export type HpdiProfile = keyof typeof HPDI_PROFILES;

export const HPDI_AXES = [
  {
    key: 'P', title: 'Quy trình',
    sme: '2.2 tự động hóa, 2.4 an toàn và phân quyền, 2.5 điểm chạm khách hàng, 2.6 thâm nhập công nghệ, 7.2 công cụ quản lý luồng việc.',
    enterprise: 'Chọn tiêu chí về vận hành, tự động hóa, phân quyền và điểm chạm khách hàng trong Phụ lục II.',
    evidence: 'Ghi mã hồ sơ hoặc nhật ký, bước chuyển dữ liệu và kết quả thử gửi hồ sơ sai.',
    levels: [
      [0.33, 'Phần mềm rời rạc, chuyển dữ liệu thủ công, chưa có rào chắn kỹ thuật'],
      [0.66, 'Liên thông một phần qua API, cảnh báo vẫn có thể bỏ qua'],
      [1, 'Liên thông đầu cuối và hệ thống chặn thao tác sai quy trình'],
    ],
    question: 'Một nghiệp vụ quan trọng chuyển qua các bước như thế nào?',
    quick: ['Giấy tờ hoặc truyền miệng', 'Tệp điện tử hoặc chat, bước tiếp theo do nhân viên tự nhớ',
      'Phần mềm chuyên dụng nhưng phải chuyển dữ liệu thủ công và có thể bỏ qua cảnh báo', 'Liên thông đầu cuối, hệ thống chặn gửi hồ sơ sai'],
  },
  {
    key: 'D', title: 'Dữ liệu',
    sme: '2.1 hạ tầng đám mây, 2.3 công cụ phân tích và dashboard, 7.2 dữ liệu phục vụ điều hành.',
    enterprise: 'Chọn tiêu chí về hạ tầng, quản trị dữ liệu, phân tích và báo cáo điều hành trong Phụ lục II.',
    evidence: 'Ghi nguồn và thời điểm phát sinh, thời điểm hiển thị chỉ số và bước tổng hợp thủ công nếu có.',
    levels: [
      [0, 'Độ trễ tính bằng ngày, trích xuất và tổng hợp thủ công'],
      [0.5, 'Độ trễ tính bằng giờ, xuất dữ liệu thô rồi tự trực quan hóa'],
      [1, 'Dữ liệu sạch và dashboard cập nhật tự động theo thời gian thực'],
    ],
    question: 'Mất bao lâu để có số liệu điều hành chính xác?',
    quick: ['Vài ngày, phải gom chứng từ và cộng sổ', 'Vài giờ, phải xuất và xử lý dữ liệu bằng tay',
      'Vài phút để xem báo cáo tự động dùng dữ liệu đã chốt', 'Vài giây, xem dữ liệu cập nhật theo thời gian thực'],
  },
  {
    key: 'I', title: 'Trí tuệ',
    sme: '2.3 phân tích nâng cao và AI/ML, 7.2 ứng dụng thuật toán vào dự báo hoặc tiếp thị.',
    enterprise: 'Chọn tiêu chí về phân tích nâng cao, AI/ML, dự báo và hỗ trợ quyết định trong Phụ lục II.',
    evidence: 'Ghi nhật ký hoặc ví dụ vận hành, vai trò của AI và ai hoặc hệ thống nào kích hoạt hành động.',
    levels: [
      [0, 'Chưa tích hợp AI'], [0.33, 'Trợ lý hỏi đáp hoặc tạo nội dung cơ bản'],
      [0.66, 'AI phân tích, dự báo hoặc khuyến nghị quyết định'],
      [1, 'AI nhận diện, suy luận và tự kích hoạt hành động nghiệp vụ'],
    ],
    question: 'Hệ thống tự thực hiện được công việc ở mức nào?',
    quick: ['Mọi hành động đều do người dùng khởi tạo', 'Tự động hóa theo quy tắc cài sẵn',
      'AI hỗ trợ phân tích hoặc ra quyết định', 'AI tự phân tích và kích hoạt hành động trong luồng nghiệp vụ lõi'],
  },
] as const;

export type HpdiAxis = typeof HPDI_AXES[number]['key'];
export type HpdiScores = [number, number, number, number];
export type HpdiCriterion =
  | { reference: string; status: 'scored'; earned: number; max: number }
  | { reference: string; status: 'not-applicable'; reason: string };
export type HpdiAxisInput = { criteria: HpdiCriterion[]; factor: number; evidence: string };
export type HpdiAssessmentInput = {
  period: string; scope: string; profile: HpdiProfile; industry: string; dtiSource: string;
  axes: Record<HpdiAxis, HpdiAxisInput>;
};
export type HpdiAssessment = HpdiAssessmentInput & {
  id: string; createdAt: string; createdBy: string;
  methodVersion: typeof HPDI_METHOD_VERSION; scores: HpdiScores;
};

export const HPDI_LIMITS = { criteria: 140, text: 240, evidence: 1200, point: 1000000 } as const;
export const HPDI_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
export const HPDI_QUICK_POINTS = [0, 10, 20, 30] as const;

function withHuman([p, d, i]: number[]): HpdiScores {
  return [100 - (p + d + i), p, d, i];
}

export function summarizeHpdiCriteria(criteria: HpdiCriterion[]) {
  return criteria.reduce((sum, criterion) => {
    if (criterion.status === 'scored') {
      sum.earned += criterion.earned;
      sum.max += criterion.max;
    }
    return sum;
  }, { earned: 0, max: 0 });
}

export function hpdiAxisScore(earned: number, max: number, factor: number): number {
  return earned / max * factor * HPDI_AXIS_MAX;
}

export function hpdiScores(axes: HpdiAssessmentInput['axes']): HpdiScores {
  return withHuman(HPDI_AXES.map(({ key }) => {
    const { earned, max } = summarizeHpdiCriteria(axes[key].criteria);
    return hpdiAxisScore(earned, max, axes[key].factor);
  }));
}

export function quickHpdiScores(points: Array<number | null>): HpdiScores | null {
  if (points.length !== HPDI_AXES.length ||
      !points.every((point): point is typeof HPDI_QUICK_POINTS[number] => HPDI_QUICK_POINTS.some(value => value === point))) return null;
  return withHuman(points);
}

export function quickHpdiLevel(human: number): string {
  if (human >= 80) return 'Mức 1 · Bản năng';
  if (human >= 60) return 'Mức 2 · Rời rạc';
  if (human >= 40) return 'Mức 3 · Tăng tốc';
  if (human >= 20) return 'Mức 4 · Tối ưu';
  return 'Mức 5 · Tinh anh';
}

export function isHpdiFactor(axis: HpdiAxis, factor: unknown): factor is number {
  return HPDI_AXES.find(item => item.key === axis)!.levels.some(([value]) => value === factor);
}

type JsonObject = Record<string, unknown>;
function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function field(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

export function parseHpdiCriterion(value: unknown): HpdiCriterion | null {
  const row = object(value);
  if (!row) return null;
  const reference = field(row.reference, HPDI_LIMITS.text);
  if (!reference) return null;
  if (row.status === 'not-applicable') {
    const reason = field(row.reason, HPDI_LIMITS.text);
    return reason ? { reference, status: row.status, reason } : null;
  }
  const { earned, max } = row;
  if (row.status !== 'scored' || typeof earned !== 'number' || typeof max !== 'number' ||
      !Number.isFinite(earned) || !Number.isFinite(max) || earned < 0 || max <= 0 ||
      max > HPDI_LIMITS.point || earned > max) return null;
  return { reference, status: row.status, earned, max };
}

export function parseHpdiAxis(axis: HpdiAxis, value: unknown): HpdiAxisInput | null {
  const entry = object(value);
  if (!entry || !Array.isArray(entry.criteria) || entry.criteria.length > HPDI_LIMITS.criteria ||
      !isHpdiFactor(axis, entry.factor)) return null;
  const evidence = field(entry.evidence, HPDI_LIMITS.evidence);
  if (!evidence) return null;
  const criteria = entry.criteria.map(parseHpdiCriterion);
  if (!criteria.every((item): item is HpdiCriterion => item !== null) ||
      !criteria.some(item => item.status === 'scored') ||
      new Set(criteria.map(item => item.reference.normalize('NFC').toLowerCase())).size !== criteria.length) return null;
  return { criteria, factor: entry.factor, evidence };
}

export function parseHpdiAssessment(value: unknown): HpdiAssessmentInput | null {
  const input = object(value);
  const axes = object(input?.axes);
  if (!input || !axes || typeof input.period !== 'string' || !HPDI_PERIOD.test(input.period) ||
      (input.profile !== 'sme' && input.profile !== 'enterprise')) return null;
  const scope = field(input.scope, HPDI_LIMITS.text);
  const industry = field(input.industry, HPDI_LIMITS.text);
  const dtiSource = field(input.dtiSource, HPDI_LIMITS.text);
  const p = parseHpdiAxis('P', axes.P);
  const d = parseHpdiAxis('D', axes.D);
  const i = parseHpdiAxis('I', axes.I);
  if (!scope || !industry || !dtiSource || !p || !d || !i) return null;
  return { period: input.period, scope, profile: input.profile, industry, dtiSource, axes: { P: p, D: d, I: i } };
}

export const HPDI_OPERATIONAL_VERSION = 'synapsedx-operational-v1';
export const HPDI_AUTOMATIC_PATH = '/v1/capabilities/hpdi/automatic';
export const HPDI_SHARE_PATH = '/v1/capabilities/hpdi/shares';
export const HPDI_DSS_PATH = '/v1/capabilities/dss/hpdi';
export const HPDI_DSS_TARGETS = { org: 'Tổ chức', city: 'SynapseCity', sos: 'SynapseCity SOS' } as const;
export type HpdiDssTarget = keyof typeof HPDI_DSS_TARGETS;
export type HpdiIndicator = {
  axis: HpdiAxis; id: string; label: string; source: string; numerator: number; denominator: number;
};
export type HpdiOperationalAssessment = {
  id: string; target?: HpdiDssTarget; period: string; scope: string; from: string; createdAt: string; methodVersion: typeof HPDI_OPERATIONAL_VERSION;
  scores: HpdiScores | null; observed: Record<HpdiAxis, number | null>; indicators: HpdiIndicator[];
};
export type HpdiDssShare = {
  assessmentId: string; period: string; scope: string; methodVersion: string; scores: HpdiScores; sharedAt: string;
};

export function operationalHpdiScores(indicators: HpdiIndicator[]) {
  const score = (axis: HpdiAxis) => {
    const measured = indicators.filter(indicator => indicator.axis === axis && indicator.denominator > 0);
    return measured.length ? HPDI_AXIS_MAX * measured.reduce((sum, item) => sum + item.numerator / item.denominator, 0) / measured.length : null;
  };
  const P = score('P');
  const D = score('D');
  const I = score('I');
  return { observed: { P, D, I }, scores: P === null || D === null || I === null ? null : withHuman([P, D, I]) };
}
