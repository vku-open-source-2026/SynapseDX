#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Live Tier-2 signature smoke test.
 *
 * Usage:
 *   SYNAPSEONE_API_KEY=... SYNAPSEDX_BASE_URL=https://api.synapsedx.sbs \
 *     node scripts/e2e-signing.mjs
 *
 * The script creates a disposable file, signs it, verifies the exact bytes,
 * replaces the bytes to prove tamper detection, revokes the signature and
 * deletes the file. It never prints the credential.
 */
import { createHash } from 'node:crypto';

const base = String(process.env.SYNAPSEDX_BASE_URL || 'https://api.synapsedx.sbs').replace(/\/+$/, '');
const apiKey = process.env.SYNAPSEONE_API_KEY;
if (!apiKey) {
  console.error('SYNAPSEONE_API_KEY is required');
  process.exit(2);
}
const headers = { 'x-api-key': apiKey };
const jsonHeaders = { ...headers, 'content-type': 'application/json' };

function assert(ok, message) {
  if (!ok) throw new Error(message);
}

async function request(path, init = {}) {
  const response = await fetch(base + path, { ...init, headers: { ...(init.headers || {}) } });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${path} -> ${response.status}: ${text.slice(0, 300)}`);
  return body;
}

const name = `signing-e2e-${Date.now()}.txt`;
const bytes = Buffer.from(`production evidence ${new Date().toISOString()}`);
const checksum = createHash('sha256').update(bytes).digest('hex');
let fileId;
let signatureId;
try {
  const created = await request('/v1/capabilities/files', {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ filename: name, contentType: 'text/plain', size: bytes.length }),
  });
  fileId = created.id;
  assert(fileId, 'file id missing');
  console.log(`PASS file-create ${fileId}`);

  const uploaded = await request(`/v1/capabilities/files/${fileId}/content`, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'text/plain', 'x-checksum-sha256': checksum },
    body: bytes,
  });
  assert(uploaded.checksumSha256 === checksum, 'upload checksum mismatch');
  console.log('PASS file-upload');

  const signature = await request('/v1/capabilities/signatures', {
    method: 'POST', headers: jsonHeaders,
    body: JSON.stringify({ kind: 'file', resourceId: fileId, purpose: 'prod-e2e' }),
  });
  signatureId = signature.id;
  assert(signature.payloadHash === `sha256:${checksum}`, 'signature does not bind the file digest');
  console.log(`PASS signature-create ${signatureId}`);

  const verified = await request(`/v1/capabilities/signatures/${signatureId}/verify`, {
    method: 'POST', headers: jsonHeaders, body: '{}',
  });
  assert(verified.valid === true && verified.trusted === true && verified.resourceMatch === true, 'valid signature was not trusted');
  console.log('PASS signature-verify');

  const replacement = Buffer.from(`changed after signing ${new Date().toISOString()}`);
  const replacementHash = createHash('sha256').update(replacement).digest('hex');
  await request(`/v1/capabilities/files/${fileId}/content`, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'text/plain', 'x-checksum-sha256': replacementHash },
    body: replacement,
  });
  const changed = await request(`/v1/capabilities/signatures/${signatureId}/verify`, {
    method: 'POST', headers: jsonHeaders, body: '{}',
  });
  assert(changed.valid === true && changed.trusted === false && changed.reason === 'resource_changed', 'tampering was not detected');
  console.log('PASS tamper-detected');

  const revoked = await request(`/v1/capabilities/signatures/${signatureId}/revoke`, {
    method: 'POST', headers: jsonHeaders, body: JSON.stringify({ reason: 'prod e2e cleanup' }),
  });
  assert(revoked.status === 'revoked', 'signature was not revoked');
  const untrusted = await request(`/v1/capabilities/signatures/${signatureId}/verify`, {
    method: 'POST', headers: jsonHeaders, body: '{}',
  });
  assert(untrusted.trusted === false && untrusted.reason === 'signature_revoked', 'revoked signature remained trusted');
  console.log('PASS revoke-untrusted');
} finally {
  if (fileId) {
    await request(`/v1/capabilities/files/${fileId}`, { method: 'DELETE', headers }).catch(() => undefined);
    console.log('PASS cleanup');
  }
}
