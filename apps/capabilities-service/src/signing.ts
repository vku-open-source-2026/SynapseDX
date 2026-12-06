// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Tier-2 adapter for the Tier-1 detached signing primitive.
 *
 * Tier-2 never owns a private key. It forwards the verified caller credential
 * (so keys and envelopes stay in the caller's organization) or the deployment
 * service credential for scheduled work, and stores only the returned public
 * envelope alongside the business artifact.
 */
import { createHash } from 'node:crypto';
import { Caller, CallerPrincipal } from './auth';
import { ServiceConfig } from './config';
import { apiError } from './errors';

export interface SignatureEnvelope {
  version: 1;
  id: string;
  keyId: string;
  keyName: string;
  keyVersion: number;
  algorithm: string;
  canonicalization: 'JCS';
  payloadType: string;
  payloadHash: string;
  purpose?: string;
  signedAt: string;
  signer: { kind: 'user' | 'service'; orgId: string; userId?: string; accountId?: string };
  keyFingerprint: string;
  signature: string;
  timestamp?: {
    type: 'RFC3161';
    status: 'none' | 'valid' | 'invalid' | 'failed';
    token?: string;
    genTime?: string;
    tsa?: string;
    hashAlgorithm?: string;
    messageImprint?: string;
    verifiedAt?: string;
    error?: string;
    certChainPem?: string;
  };
}

export interface SignatureRecord {
  id: string;
  tenant: string;
  product?: string;
  kind: 'file' | 'dataset-snapshot' | 'report' | 'approval' | 'payload';
  resourceId?: string;
  payloadHash: string;
  payloadType: string;
  purpose?: string;
  /** JSON snapshot for non-file evidence; null for file bytes kept in OCS. */
  payloadSnapshot?: string;
  envelope: SignatureEnvelope;
  signedAt: string;
  signedBy: string;
  signerKind: 'user' | 'service';
  status: 'active' | 'revoked' | 'superseded';
  revokedAt?: string;
  revokedBy?: string;
  revokeReason?: string;
  createdAt: string;
  updatedAt: string;
}

function credentialHeaders(config: ServiceConfig, caller?: Caller): Record<string, string> {
  if (caller?.credential?.kind === 'bearer') {
    return { authorization: `Bearer ${caller.credential.value}` };
  }
  if (caller?.credential?.kind === 'api-key') {
    return { 'x-api-key': caller.credential.value };
  }
  if (config.serviceToken) return { authorization: `Bearer ${config.serviceToken}` };
  if (config.serviceApiKey) return { 'x-api-key': config.serviceApiKey };
  throw apiError(503, 'signing_not_configured', 'no Tier-1 credential is available for signing');
}

async function tier1Request(
  config: ServiceConfig,
  path: string,
  init: { method?: string; body?: unknown; caller?: Caller } = {},
): Promise<any> {
  const url = `${config.tier1BaseUrl.replace(/\/+$/, '')}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method || 'GET',
      headers: {
        accept: 'application/json',
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...credentialHeaders(config, init.caller),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(config.requestTimeoutMs),
    });
  } catch (error: any) {
    throw apiError(503, 'signing_dependency_unavailable', 'the Tier-1 signing service is unavailable', {
      dependency: 'synapseone-iam',
      reason: error?.name === 'TimeoutError' ? 'timeout' : 'network',
    });
  }
  const text = await response.text();
  let data: any = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 500) }; }
  }
  if (!response.ok) {
    const status = response.status === 401 || response.status === 403 ? 403 : response.status;
    throw apiError(status, data?.error || 'signing_failed', data?.message || `Tier-1 signing returned HTTP ${response.status}`, {
      dependency: 'synapseone-iam',
      upstreamStatus: response.status,
    });
  }
  return data;
}

async function provisionSigningKey(config: ServiceConfig): Promise<void> {
  if (!config.signingAutoProvision) {
    throw apiError(503, 'signing_key_missing', 'no active signing key is configured');
  }
  // The deployment process credential may provision a key in its own tenant;
  // the signing retry still uses the original caller and stays in its tenant.
  try {
    await tier1Request(config, '/v1/signing/keys', {
      method: 'POST',
      body: {
        name: config.signingKeyName,
        algorithm: 'ed25519',
        metadata: { product: 'synapsedx', purpose: 'evidence' },
      },
    });
  } catch (error: any) {
    if (error?.code !== 'key_name_conflict') throw error;
  }
}

export async function tier1Sign(config: ServiceConfig, input: {
  keyId?: string;
  keyName?: string;
  payload?: unknown;
  payloadText?: string;
  payloadBase64?: string;
  payloadHash?: string;
  payloadType?: string;
  purpose?: string;
  caller?: Caller;
}): Promise<SignatureEnvelope> {
  const keyId = input.keyId || (input.keyName ? undefined : config.signingKeyId);
  const keyName = input.keyName || (!keyId ? config.signingKeyName : undefined);
  const body: Record<string, unknown> = {
    ...(keyId ? { keyId } : {}),
    ...(keyName ? { keyName } : {}),
    ...(input.payload !== undefined ? { payload: input.payload } : {}),
    ...(input.payloadText !== undefined ? { payloadText: input.payloadText } : {}),
    ...(input.payloadBase64 !== undefined ? { payloadBase64: input.payloadBase64 } : {}),
    ...(input.payloadHash !== undefined ? { payloadHash: input.payloadHash } : {}),
    ...(input.payloadType !== undefined ? { payloadType: input.payloadType } : {}),
    ...(input.purpose ? { purpose: input.purpose } : {}),
  };
  const sign = () => tier1Request(config, '/v1/signing/sign', {
    method: 'POST', body, caller: input.caller,
  });
  let result;
  try {
    result = await sign();
  } catch (error: any) {
    if (!keyName) throw error;
    if (error?.code === 'key_not_found' && !input.keyName) await provisionSigningKey(config);
    else if (error?.code !== 'key_not_active') throw error;
    result = await sign();
  }
  const envelope = result?.envelope ?? result;
  if (!envelope?.id || !envelope?.signature || !envelope?.payloadHash) {
    throw apiError(502, 'signing_invalid_response', 'Tier-1 returned an incomplete signature envelope');
  }
  return envelope as SignatureEnvelope;
}

export async function tier1Verify(
  config: ServiceConfig,
  envelope: SignatureEnvelope,
  payload?: { payloadHash?: string; payloadText?: string; payload?: unknown; payloadBase64?: string },
  caller?: Caller,
): Promise<any> {
  return tier1Request(config, '/v1/signing/verify', {
    method: 'POST',
    caller,
    body: {
      envelope,
      ...(payload?.payloadHash !== undefined ? { payloadHash: payload.payloadHash } : {}),
      ...(payload?.payloadText !== undefined ? { payloadText: payload.payloadText } : {}),
      ...(payload?.payload !== undefined ? { payload: payload.payload } : {}),
      ...(payload?.payloadBase64 !== undefined ? { payloadBase64: payload.payloadBase64 } : {}),
    },
  });
}

export function digestFile(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

export function canonicalPayloadHash(payload: unknown): string {
  // JCS is implemented by Tier-1; for Tier-2 evidence we only need a stable
  // digest of the exact JSON value the caller asked to sign. Tier-1 hashes the
  // same canonical bytes, so the envelope remains independently verifiable.
  return `sha256:${createHash('sha256').update(JSON.stringify(payload)).digest('hex')}`;
}

export function principalLabel(principal: CallerPrincipal): string {
  return principal.userId || principal.subject || principal.email || 'service';
}
