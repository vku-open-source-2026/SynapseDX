// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'crypto';
import { SynapseOneError } from '@synapseone/sdk';
import { ServiceConfig } from '../config';
import { apiError } from '../errors';
import { COLLECTIONS, getDocumentOrNull, recordAudit } from '../platform';
import { fontObjects, glyphCodes } from './dss-pdf-font';
import { csvCell, parseCsv } from '../tabular';
import { WriteContext } from './shared';

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function attestationPdf(lines: string[]) {
  // Font objects 1 and 2 reference embedded single-byte and CID subsets.
  const objects = fontObjects.map(encoded => Buffer.from(encoded, 'base64').toString('latin1'));
  const add = (object: string) => objects.push(object);
  const catalog = add('');
  const pages = add('');
  const pageIds: number[] = [];
  const wrapped = lines.flatMap(line => line.normalize('NFC').replace(/[\r\n\t]/g, ' ').match(/.{1,82}/gu) || ['']);
  for (let start = 0; start < wrapped.length; start += 42) {
    const commands = ['BT 42 750 Td 16 TL'];
    for (const line of wrapped.slice(start, start + 42)) {
      let run = '', font = 0;
      for (const char of line) {
        const code = glyphCodes[char] || glyphCodes['?'];
        const next = code.length === 2 ? 1 : 2;
        if (next !== font) {
          if (run) commands.push('<' + run + '> Tj');
          commands.push('/F' + next + ' 10 Tf');
          run = '';
          font = next;
        }
        run += code;
      }
      if (run) commands.push('<' + run + '> Tj');
      commands.push('T*');
    }
    const stream = [...commands, 'ET'].join('\n');
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 1 0 R /F2 2 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => id + ' 0 R').join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  objects.forEach((object, index) => {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n \n');
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

type Selection = { period: string; datasetId: string; slaHours: number; rowScope?: string } & Record<string, unknown>;
type CloseOptions = { previewFingerprint?: string; supersedesFileId?: string; correctionReason?: string };

export function dssPreviewFingerprint(tenant: string, selection: Selection, rows: Record<string, unknown>[]) {
  const entries = rows.map(row => JSON.stringify(row)).sort();
  return digest(JSON.stringify([tenant, selection, entries]));
}

function reportMetrics(rows: Record<string, unknown>[], slaHours: number) {
  const completed = rows.filter(row => row.status === 'done');
  const open = rows.filter(row => row.status !== 'done');
  const hours = (group: Record<string, unknown>[]) => group.map(row => row.currentLagHours)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const avg = (values: number[]) => values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : '—';
  const percent = (n: number, total: number) => total ? Math.round(100 * n / total) + '%' : '—';
  const cycle = hours(completed);
  return [
    'Tổng số: ' + rows.length, 'Hoàn thành: ' + completed.length,
    'Tỷ lệ hoàn thành: ' + percent(completed.length, rows.length), 'Tồn đọng: ' + open.length,
    'Quá hạn: ' + open.filter(row => row.slaBreached === true).length,
    'Chu kỳ trung bình (giờ): ' + avg(cycle), 'Thời gian chờ trung bình (giờ): ' + avg(hours(open)),
    'Đạt SLA: ' + percent(cycle.filter(n => n <= slaHours).length, cycle.length),
  ];
}

type DssStoredFile = { ocsBucket: string; storageKey: string; checksumSha256: string };

async function verifiedDssBytes(client: WriteContext['client'], file: DssStoredFile, label: string) {
  const bytes = Buffer.from(await client.ocs.getObject(file.ocsBucket, file.storageKey));
  if (digest(bytes) !== file.checksumSha256) {
    throw apiError(502, 'dependency_unavailable', `Stored DSS ${label} failed verification`);
  }
  return bytes;
}

export async function closeDssPeriod(context: WriteContext, config: ServiceConfig,
  selection: Selection, rows: Record<string, unknown>[], correlationId: string,
  note = 'Chốt kỳ dữ liệu chuẩn DX-OS Chương 7.2.4', options: CloseOptions = {}) {
  const { client, principal } = context;
  const tenant = principal.tenantKey;
  const { previewFingerprint, supersedesFileId, correctionReason } = options;
  const scope = JSON.stringify([tenant, selection]);
  const originalKey = digest(scope);
  const key = supersedesFileId ? digest(JSON.stringify([scope, supersedesFileId])) : originalKey;
  const base = `Snapshot_DSS_${selection.period}${supersedesFileId ? '-dinh-chinh-' + key.slice(0, 10) : ''}`;
  const csvId = 'dss-' + key + '-csv';
  const sealed = await getDocumentOrNull<any>(client, COLLECTIONS.files, csvId);
  const preview = dssPreviewFingerprint(tenant, selection, rows);
  if (!sealed && previewFingerprint && previewFingerprint !== preview) {
    throw apiError(409, 'version_conflict', 'Dữ liệu đã thay đổi. Làm mới bản xem trước và đối chiếu trước khi chốt.');
  }
  if (sealed && supersedesFileId && sealed.data.correctionReason !== correctionReason) {
    throw apiError(409, 'version_conflict', 'A correction of this attestation is already sealed');
  }
  if (supersedesFileId && !sealed) {
    const [priorCsv, priorPdf] = await Promise.all([
      getDocumentOrNull<any>(client, COLLECTIONS.files, supersedesFileId),
      getDocumentOrNull<any>(client, COLLECTIONS.files, supersedesFileId.replace(/-csv$/, '-pdf')),
    ]);
    if (!priorCsv || !priorPdf || [priorCsv, priorPdf].some(({ data }) => data.tenant !== tenant ||
      !data.immutable || !data.attestedBy || !data.selection || Object.keys(data.selection).length !== Object.keys(selection).length ||
      Object.entries(selection).some(([name, value]) => data.selection[name] !== value))) {
      throw apiError(404, 'not_found', 'No sealed DSS attestation for this selection was found');
    }
    await Promise.all([
      verifiedDssBytes(client, priorCsv.data, 'prior CSV'),
      verifiedDssBytes(client, priorPdf.data, 'prior PDF'),
    ]);
  }
  const attestedAt = new Date().toISOString();
  const correction = supersedesFileId ? { supersedesFileId, correctionReason } : {};
  const stamp = { report: reportMetrics(rows, selection.slaHours), note, rowCount: rows.length,
    attestedAt, attestedBy: principal.subject, previewFingerprint: preview, ...correction };
  async function artifact(ext: 'csv' | 'pdf', content: () => Buffer, seal: typeof stamp) {
    const id = 'dss-' + key + '-' + ext;
    const existing = await getDocumentOrNull<any>(client, COLLECTIONS.files, id);
    if (existing) return { file: existing.data, replayed: true };
    const bytes = content();
    if (bytes.length > config.filesMaxBytes) throw apiError(413, 'file_too_large', 'DSS artifact exceeds the file limit');
    const checksumSha256 = digest(bytes);
    const filename = base + '.' + ext;
    const contentType = ext === 'csv' ? 'text/csv' : 'application/pdf';
    // Different candidate bytes can never overwrite the published object's key.
    const storageKey = `${config.filesPrefix}/${tenant}/${id}/${checksumSha256}/${filename}`;
    try {
      await client.ocs.createBucket(config.filesBucket);
    } catch (error) {
      if (!(error instanceof SynapseOneError && [400, 409].includes(error.status ?? 0))) throw error;
    }
    await client.ocs.putObject(config.filesBucket, storageKey, bytes, { contentType, checksumSha256 });
    const file = { id, filename, tenant, storageKey, contentType, checksumSha256, size: bytes.length,
      ocsBucket: config.filesBucket, immutable: true, owner: seal.attestedBy, createdBy: seal.attestedBy,
      createdAt: seal.attestedAt, updatedAt: seal.attestedAt, lockedAt: seal.attestedAt, lockedBy: seal.attestedBy,
      para: 'resources', paraNodeId: 'res:open-data', folderPath: '40-assets/41-structured-data',
      tags: ['dss', 'period-close', 'structured-data', selection.period], legalHoldReason: 'DSS period close', selection, ...seal };
    try {
      await client.base.createDocument(COLLECTIONS.files, { id, data: file });
      return { file, replayed: false };
    } catch (error) {
      const winner = await getDocumentOrNull<any>(client, COLLECTIONS.files, id);
      if (!winner) throw error;
      if (winner.data.storageKey !== storageKey) await client.ocs.deleteObject(config.filesBucket, storageKey);
      return { file: winner.data, replayed: true };
    }
  }
  const csv = await artifact('csv', () => {
    const cols = ['id','title','category','assignee','priority','status','createdAt','currentLagHours','slaBreached','handlingNote','closedAt'];
    const lines = rows.map(row => cols.map(k => csvCell(typeof row[k] === 'number' && !Number.isFinite(row[k]) ? '' : row[k])).join(','));
    return Buffer.from([cols.join(','), ...lines, ''].join('\n'));
  }, stamp);
  const f = csv.file;
  if (supersedesFileId && f.correctionReason !== correctionReason) {
    throw apiError(409, 'version_conflict', 'A correction of this attestation is already sealed');
  }
  const csvBytes = await verifiedDssBytes(client, f, 'CSV');
  const pdf = await artifact('pdf', () => {
    // Older CSV seals may predate the metrics stored alongside new seals.
    const report = f.report ?? (() => {
      const { headers, rows } = parseCsv(csvBytes.toString('utf8'));
      return reportMetrics(rows.map(row => ({
        status: row[headers.indexOf('status')],
        currentLagHours: Number.parseFloat(row[headers.indexOf('currentlaghours')]),
        slaBreached: row[headers.indexOf('slabreached')] === 'true',
      })), selection.slaHours);
    })();
    return attestationPdf([
      'Báo cáo chốt kỳ DSS', 'Kỳ (UTC): ' + selection.period, 'Nguồn: ' + selection.datasetId,
      ...Object.entries(selection).filter(([key, value]) => !['period', 'datasetId'].includes(key) && value !== '')
        .map(([key, value]) => key + ': ' + value),
      ...report,
      ...(f.supersedesFileId ? ['Đính chính cho: ' + f.supersedesFileId, 'Lý do: ' + f.correctionReason] : []),
      'Niêm phong: ' + f.attestedAt, 'Người xác thực: ' + f.attestedBy, 'CSV SHA-256: ' + f.checksumSha256,
    ]);
  }, { report: f.report, note: f.note, rowCount: f.rowCount, attestedAt: f.attestedAt, attestedBy: f.attestedBy,
    previewFingerprint: f.previewFingerprint, ...(f.supersedesFileId ? { supersedesFileId: f.supersedesFileId, correctionReason: f.correctionReason } : {}) });
  await verifiedDssBytes(client, pdf.file, 'PDF');
  await recordAudit(client, config, { tenant, actor: f.attestedBy, action: 'dss.period_close', correlationId,
    details: { ...selection, fileId: f.id, filename: f.filename, pdfFileId: pdf.file.id, sha256: f.checksumSha256,
      pdfSha256: pdf.file.checksumSha256, rowCount: f.rowCount, attestedBy: f.attestedBy, note: f.note,
      ...(f.previewFingerprint ? { previewFingerprint: f.previewFingerprint } : {}), ...correction } }, 'dss-' + key);
  const signatures: Array<{ fileId: string; signatureId: string; keyId?: string }> = [];
  if (config.signingEnabled) {
    const { createSignatureRecord } = await import('./signatures');
    for (const artifact of [f, pdf.file]) {
      try {
        const signed = await createSignatureRecord(context, config, {
          kind: 'file',
          target: {
            payloadHash: `sha256:${String(artifact.checksumSha256).toLowerCase()}`,
            resourceId: artifact.id,
            label: artifact.filename,
          },
          purpose: `dss-period-close:${selection.period}`,
          idempotencyKey: `dss-close:${artifact.id}`,
        });
        signatures.push({ fileId: artifact.id, signatureId: signed.record.id, keyId: signed.record.envelope.keyId });
      } catch (error) {
        if (config.signingRequired) throw error;
        console.warn(`[synapsedx] DSS artifact ${artifact.id} was sealed without a signature: ${(error as Error).message}`);
      }
    }
  }
  return { fileId: f.id, filename: f.filename, sha256: f.checksumSha256, csvContent: csvBytes.toString('utf8'),
    pdfFileId: pdf.file.id, pdfFilename: pdf.file.filename, pdfSha256: pdf.file.checksumSha256, period: selection.period,
    paraNodeId: f.paraNodeId, rowCount: f.rowCount, attestedBy: f.attestedBy, attestedAt: f.attestedAt, replayed: csv.replayed,
    ...(signatures.length ? { signatures } : {}), ...correction };
}
