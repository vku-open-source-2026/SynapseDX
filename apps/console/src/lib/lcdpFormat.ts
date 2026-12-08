// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { safeCellText } from './workspaces';

const ACRONYMS: Record<string, string> = {
  id: 'ID',
  iot: 'IoT',
  gis: 'GIS',
  kpi: 'KPI',
  kpis: 'KPIs',
  sla: 'SLA',
  ocr: 'OCR',
  rag: 'RAG',
  eop: 'EOP',
  aar: 'AAR',
  sitrep: 'SITREP',
  sos: 'SOS',
  csv: 'CSV',
  json: 'JSON',
  url: 'URL',
  api: 'API',
  mcp: 'MCP',
  hitl: 'HITL',
  gps: 'GPS',
  ui: 'UI',
  sql: 'SQL',
  sse: 'SSE',
  rbac: 'RBAC',
  iam: 'IAM',
};

const SPECIAL_TOKENS: Record<string, string> = {
  todo: 'To Do',
  inprogress: 'In Progress',
};

function formatTokenWord(word: string): string {
  if (!word) return '';
  const lower = word.toLowerCase();
  if (ACRONYMS[lower]) return ACRONYMS[lower];
  if (SPECIAL_TOKENS[lower]) return SPECIAL_TOKENS[lower];
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function splitHumanWords(segment: string): string {
  const spaced = segment
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim();
  if (!spaced) return '';
  return spaced
    .split(/\s+/)
    .map(formatTokenWord)
    .join(' ');
}

/**
 * Formats technical field keys, camelCase identifiers, snake_case names,
 * and dotted resource keys (`city.incidents`) into clean capitalized labels.
 */
export function formatFieldLabel(name: string): string {
  const raw = String(name ?? '').trim();
  if (!raw) return '';
  if (raw.includes('.')) {
    return raw
      .split('.')
      .map((part) => splitHumanWords(part))
      .filter(Boolean)
      .join(' · ');
  }
  return splitHumanWords(raw);
}

/**
 * Formats enum, status, and role tokens into readable capitalized labels while
 * preserving emails, URLs, numeric/UUID identifiers, and pre-formatted prose.
 */
export function formatEnumLabel(value: unknown): string {
  const text = safeCellText(value).trim();
  if (!text || text === '—') return '—';
  if (
    text.includes('@') ||
    text.includes('://') ||
    /\d/.test(text) ||
    (/[A-Z]/.test(text) && /\s/.test(text) && !/[_-]/.test(text))
  ) {
    return text;
  }
  if (/^[a-zA-Z]+(?:[_-][a-zA-Z]+)*$/.test(text)) {
    const normalized = text.toLowerCase();
    if (SPECIAL_TOKENS[normalized]) return SPECIAL_TOKENS[normalized];
    return text
      .split(/[_-]+/)
      .filter(Boolean)
      .map(formatTokenWord)
      .join(' ');
  }
  return text;
}

/**
 * Strips leading `City ` / `Emergency ` product prefixes for member workspace
 * sidebar items and capitalizes only the first letter so `Response overview`
 * remains exact while `alert center` becomes `Alert center`.
 */
export function formatWorkspaceNavLabel(name: string): string {
  const stripped = String(name ?? '')
    .replace(/^(?:City|Emergency)\s+/, '')
    .trim();
  if (!stripped) return '';
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

export function workspaceRoleLabel(role: string, lang: 'vi' | 'en'): string {
  const roles: Record<string, string> = {
    admin: 'Quản trị viên', manager: 'Quản lý', operator: 'Điều hành viên',
    technician: 'Kỹ thuật viên', responder: 'Lực lượng ứng cứu', volunteer: 'Tình nguyện viên',
    viewer: 'Người xem', member: 'Thành viên', owner: 'Chủ sở hữu', moderator: 'Điều phối viên',
  };
  return lang === 'vi' && Object.hasOwn(roles, role.toLowerCase())
    ? roles[role.toLowerCase()] : formatEnumLabel(role);
}
