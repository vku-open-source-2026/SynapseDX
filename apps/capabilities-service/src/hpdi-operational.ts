// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { SynapseOneClient } from '@synapseone/sdk';
import type { HpdiDssTarget, HpdiIndicator } from './hpdi-method';
import { COLLECTIONS, queryDocuments } from './platform';
import { apiError } from './errors';

const DAYS = 90;
export function hpdiWindow(now: Date) {
  return new Date(now.getTime() - DAYS * 86_400_000).toISOString();
}

type Data = Record<string, unknown>;
const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const hasDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));

export async function collectHpdiIndicators(
  client: SynapseOneClient, tenant: string, scope: HpdiDssTarget, from: string, until: string,
): Promise<HpdiIndicator[]> {
  const scoped = scope === 'org' ? [tenant, tenant + ':common:city', tenant + ':common:sos'] : [tenant + ':common:' + scope];
  async function read(collection: string, field?: string, filter: Data[] = []) {
    const allowed = collection === COLLECTIONS.datasets ? [tenant, ...scoped] : scoped;
    const where = { and: [
      { or: [...new Set(allowed)].map(key => ({ tenant: key })) },
      ...(field ? [{ [field]: { gte: from } }, { [field]: { lte: until } }] : []),
      ...filter,
    ] };
    let cursor: string | undefined;
    let total: number | undefined;
    const items: Data[] = [];
    const seen = new Set<string>();
    for (;;) {
      const page = await queryDocuments<Data>(client, collection, {
        where, orderBy: { field: 'id', direction: 'asc' }, limit: 500, offset: items.length, cursor,
      });
      total ??= page.total;
      if (page.total !== total || items.length + page.items.length > total) {
        throw apiError(409, 'version_conflict', 'operational data changed during HPDI evaluation; retry');
      }
      for (const item of page.items) {
        if (seen.has(item.id)) throw apiError(409, 'version_conflict', 'operational data changed during HPDI evaluation; retry');
        seen.add(item.id);
        items.push(item.data);
      }
      if (items.length === total) break;
      if (!page.items.length || (cursor && page.nextCursor === cursor)) {
        throw apiError(503, 'dependency_unavailable', 'incomplete HPDI observation');
      }
      if (items.length >= 20_000) throw apiError(413, 'payload_too_large', 'HPDI observation contains too many records');
      cursor = page.nextCursor || undefined;
    }
    return items.filter(row => typeof row.tenant === 'string' && allowed.includes(row.tenant) &&
      (!field || (hasDate(row[field]) && Date.parse(String(row[field])) >= Date.parse(from) && Date.parse(String(row[field])) <= Date.parse(until))));
  }

  const [tasks, processes, approvals, datasets, checks, queries, runs, extractions] = await Promise.all([
    read(COLLECTIONS.projectTasks, 'createdAt'),
    read(COLLECTIONS.processInstances, 'createdAt'),
    read(COLLECTIONS.approvals, 'createdAt'),
    read(COLLECTIONS.datasets),
    read(COLLECTIONS.qualityRuns, 'createdAt'),
    read(COLLECTIONS.ragQueries, 'createdAt'),
    read(COLLECTIONS.agentRuns, 'createdAt'),
    read(COLLECTIONS.audit, 'at', [{ action: 'dss.extract_tasks' }]),
  ]);

  const sources = datasets.filter(row => row.status !== 'revoked' && (scope === 'org' ||
    row.product === scope || String(row.id).startsWith(scope + '-') || row.tenant === scoped[0]));
  const completedApprovals = approvals.filter(row => ['approved', 'rejected'].includes(String(row.status)));
  const indicators: HpdiIndicator[] = [];
  function measure(axis: HpdiIndicator['axis'], id: string, label: string, source: string, rows: Data[], test: (row: Data) => boolean) {
    indicators.push({ axis, id, label, source, denominator: rows.length, numerator: rows.filter(test).length });
  }
  measure('P', 'assigned', 'Việc có người phụ trách', 'projectTasks', tasks,
    item => hasText(item.assignee) && !/^(chưa phân công|unassigned)$/i.test(String(item.assignee).trim()));
  measure('P', 'task-audit', 'Việc có nhật ký thao tác', 'projectTasks', tasks, item => Array.isArray(item.history) && item.history.length > 0);
  measure('P', 'process-trace', 'Phiên quy trình có lịch sử bước', 'processInstances', processes,
    item => Array.isArray(item.history) && item.history.length > 0);
  measure('P', 'approval-trace', 'Quyết định phê duyệt có dấu vết', 'approvals', completedApprovals,
    item => Array.isArray(item.decisions) && item.decisions.length > 0);
  measure('D', 'structured-task', 'Việc có tiêu đề, trạng thái và mốc cập nhật', 'projectTasks', tasks,
    item => hasText(item.title) && hasText(item.status) && hasDate(item.updatedAt));
  measure('D', 'published-data', 'Dataset đang ở trạng thái xuất bản', 'datasets', sources, item => item.status === 'published');
  measure('D', 'quality-pass', 'Lần kiểm tra chất lượng đạt yêu cầu', 'qualityRuns', checks, item => item.status === 'passed');
  // Each AI indicator tests the existence of verified use in the observation window.
  // An empty, successfully read collection yields 0 for recorded adoption.
  const operationalRuns = runs.filter(item => item.status === 'completed' && Array.isArray(item.toolCalls) && item.toolCalls.length > 0);
  for (const [id, label, source, observed] of [
    ['grounded-llm', 'Có tác vụ LLM ghi nhận dẫn nguồn', 'ragQueries / audit', queries.some(row => row.generator === 'llm' &&
      row.noAnswer === false && Array.isArray(row.citations) && row.citations.length > 0) ||
      extractions.some(row => {
        const details = row.details as Data | undefined;
        return details?.demo !== true && Number(details?.groundedCount) > 0;
      })],
    ['agent', 'Có lượt tác nhân hoàn thành lời gọi công cụ', 'agentRuns', operationalRuns.length > 0],
    ['governed-agent', 'Có lượt tác nhân hoàn thành có hồ sơ phê duyệt', 'agentRuns', operationalRuns.some(item =>
      completedApprovals.some(approval => approval.id === item.approvalId && approval.status === 'approved'))],
  ] as const) {
    indicators.push({ axis: 'I', id, label, source, denominator: 1, numerator: Number(observed) });
  }
  return indicators;
}
