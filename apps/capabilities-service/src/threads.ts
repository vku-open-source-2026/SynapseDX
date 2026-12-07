// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { SynapseOneClient } from '@synapseone/sdk';
import type { CallerPrincipal } from './auth';
import type { ServiceConfig } from './config';
import { apiError } from './errors';
import { COLLECTIONS, getDocumentOrNull } from './platform';
import { workspaceAccess } from './workspace-access';

export type ThreadProduct = 'city' | 'sos';
type ContentStatus = 'visible' | 'hidden' | 'deleted';
export type ThreadType = 'announcement' | 'question' | 'coordination';

export interface ThreadMedia {
  id: string;
  width: number;
  height: number;
}

export interface ThreadRecord {
  id: string;
  tenant: string;
  product: ThreadProduct;
  author: string;
  authorName: string;
  title: string;
  titleSearch: string;
  searchText?: string;
  sample?: boolean;
  body: string;
  type: ThreadType;
  tags: string[];
  media: ThreadMedia[];
  source?: { datasetId: string; recordId: string } | null;
  status: ContentStatus;
  createdAt: string;
  createdKey: string;
  activityKey: string;
  updatedAt: string;
  pinned: boolean;
  pinnedAt?: string;
  locked: boolean;
  resolved: boolean;
  resolvedCommentId?: string | null;
  requestHash: string;
}

export interface ThreadComment {
  id: string;
  tenant: string;
  threadId: string;
  author: string;
  authorName: string;
  parentId?: string;
  body: string;
  searchText?: string;
  media: ThreadMedia[];
  status: ContentStatus;
  createdAt: string;
  createdKey: string;
  updatedAt: string;
  requestHash: string;
}

export interface ParaThreadReference {
  id: string;
  tenant: string;
  product: ThreadProduct;
  nodeId: string;
  threadId: string;
  addedBy: string;
  createdAt: string;
}

export const THREAD_TYPES: readonly ThreadType[] = ['announcement', 'question', 'coordination'];

export const THREAD_TAGS: Record<ThreadProduct, Array<{ id: string; vi: string; en: string }>> = {
  city: [
    { id: 'reports', vi: 'Phản ánh', en: 'Service requests' },
    { id: 'infrastructure', vi: 'Hạ tầng', en: 'Infrastructure' },
    { id: 'environment', vi: 'Môi trường', en: 'Environment' },
  ],
  sos: [
    { id: 'field', vi: 'Hiện trường', en: 'Field operations' },
    { id: 'logistics', vi: 'Hậu cần', en: 'Logistics' },
    { id: 'dispatch', vi: 'Điều phối', en: 'Dispatch' },
    { id: 'sitrep', vi: 'SITREP', en: 'SITREP' },
  ],
};

export function normalizeThreadSearch(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function threadSearchFilter(query: string, legacyField: 'titleSearch' | 'body') {
  const normalized = normalizeThreadSearch(query);
  const terms = [...new Set(normalized.split(' ').filter(Boolean))];
  if (!terms.length) return { field: 'searchText', op: 'contains', value: query.toLowerCase() };
  const keywords = terms.length <= 12 ? terms : [normalized];
  return { or: [
    { and: keywords.map(value => ({ field: 'searchText', op: 'contains', value })) },
    { and: [
      { field: 'searchText', op: 'exists', value: false },
      { field: legacyField, op: 'contains', value: legacyField === 'titleSearch' ? query.toLowerCase() : query },
    ] },
  ] };
}

export function isThreadProduct(value: unknown): value is ThreadProduct {
  return value === 'city' || value === 'sos';
}

export function threadTenant(org: string, product: ThreadProduct): string {
  return `${org}:common:${product}`;
}

export function threadHref(product: ThreadProduct, id: string, commentId?: string): string {
  const search = new URLSearchParams({ product, page: `${product}-common-workspace`, section: 'threads', thread: id });
  if (commentId) search.set('comment', commentId);
  return `/workspace?${search}`;
}

export function threadMode(config: ServiceConfig, product: ThreadProduct, org: string): 'off' | 'read-only' | 'enabled' {
  if (!config.threadProducts.includes(product) || !config.threadMediaKey ||
      (config.threadOrganizations.length && !config.threadOrganizations.includes(org))) return 'off';
  return config.threadReadOnlyProducts.includes(product) ? 'read-only' : 'enabled';
}

export function threadHuman(principal: CallerPrincipal): boolean {
  return principal.type === 'jwt' && !principal.isServiceCredential && (!principal.kind || principal.kind === 'user');
}

export async function threadPermissions(client: SynapseOneClient, principal: CallerPrincipal, product: ThreadProduct) {
  if (!threadHuman(principal)) throw apiError(403, 'user_token_required', 'a verified member session is required');
  const identity = principal.userId || principal.subject;
  const org = principal.sourceTenantKey || principal.org || principal.tenantKey;
  const roles = (await workspaceAccess(client, org, { ...principal, subject: identity }))[product] ?? [];
  if (!roles.length) throw apiError(403, 'app_membership_required', 'this account cannot access the app');
  return {
    actor: identity,
    authorName: principal.username || principal.email?.split('@', 1)[0] || identity,
    tenant: threadTenant(org, product),
    canWrite: roles.some(role => role !== 'viewer') || principal.isDxAdmin === true,
    canModerate: roles.includes('admin') || roles.includes('moderator') || principal.isDxAdmin === true,
  };
}

export async function readableThread(
  client: SynapseOneClient, tenant: string, id: string, moderator = false,
) {
  const stored = await getDocumentOrNull<ThreadRecord>(client, COLLECTIONS.threads, id);
  if (!stored || stored.data.tenant !== tenant || stored.data.status === 'deleted' ||
      (!moderator && stored.data.status !== 'visible')) {
    throw apiError(404, 'not_found', 'thread unavailable');
  }
  return stored;
}
