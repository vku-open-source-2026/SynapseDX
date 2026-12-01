// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Governance for DX-issued workspace-admin API keys. Secrets stay in Tier-1 IAM. */
import type { SynapseOneClient } from '@synapseone/sdk';
import { hasWorkspaceAdminApiKeyScope, type CallerPrincipal } from './auth';
import { apiError } from './errors';
import { COLLECTIONS, getDocumentOrNull } from './platform';

export async function governWorkspaceAdminApiKey(
  client: SynapseOneClient,
  principal: CallerPrincipal,
): Promise<void> {
  if (principal.type !== 'apikey') return;
  if (!hasWorkspaceAdminApiKeyScope(principal)) {
    throw apiError(
      403,
      'user_token_required',
      'workspace access requires a verified user session or a workspace-admin API key',
    );
  }
  const governed = await getDocumentOrNull<{
    tenant: string; org: string; account: string; revokedAt: string | null; expiresAt: string | null;
  }>(client, COLLECTIONS.workspaceAdminApiKeys, principal.apiKeyId!);
  if (!governed
    || governed.data.tenant !== principal.tenantKey
    || governed.data.org !== principal.org
    || governed.data.account !== principal.account
    || governed.data.revokedAt
    || (governed.data.expiresAt && Date.parse(governed.data.expiresAt) <= Date.now())) {
    throw apiError(
      403,
      'workspace_api_key_required',
      'this API key was not issued by SynapseDX workspace management or is no longer active',
    );
  }
  // Server-derived preview authority only; never persisted as a membership.
  principal.workspaceAdminApiKey = true;
}
