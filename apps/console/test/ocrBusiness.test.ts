// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { describe, expect, it } from 'vitest';
import {
  analyzeOcrJob,
  formatVnd,
  OCR_DEMO_PRESETS,
  parseMoneyVnd,
  type OcrJobLike,
} from '../src/lib/ocrBusiness';

function extractTestFields(text: string): OcrJobLike['fields'] {
  return text
    .split(/\r?\n/)
    .map((line) => line.match(/^([\p{L}][\p{L}\p{N} ./_-]{1,60}?)\s*:\s*(.+)$/u))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => ({
      name: m[1].trim(),
      value: m[2].trim(),
      confidence: /\?\?/.test(m[2]) ? 0.54 : 0.94,
      status: /\?\?/.test(m[2]) ? 'pending' : 'auto',
    }));
}

describe('ocrBusiness engine', () => {
  it('parses Vietnamese money formats reliably', () => {
    expect(parseMoneyVnd('48.500.000 VNĐ')).toBe(48_500_000);
    expect(parseMoneyVnd('12,500,000 đ')).toBe(12_500_000);
    expect(parseMoneyVnd('14.5 triệu')).toBe(14_500_000);
    expect(formatVnd(48_500_000)).toContain('48.500.000');
  });

  it('classifies Công điện preset and parses 3 operational tasks', () => {
    const preset = OCR_DEMO_PRESETS.find((p) => p.id === 'directive-storm-hue')!;
    const analysis = analyzeOcrJob(
      {
        id: 'job-directive',
        fileId: preset.filename,
        status: 'needs_correction',
        pages: [{ page: 1, text: preset.text }],
        fields: extractTestFields(preset.text),
      },
      preset.filename,
    );

    expect(analysis.kind).toBe('directive_tasks');
    expect(analysis.parsedTasks).toHaveLength(3);
    expect(analysis.parsedTasks[0].title).toContain('Chợ Đông Ba');
    expect(analysis.parsedTasks[0].estimateHours).toBe(6);
    expect(analysis.parsedTasks[0].dueDate).toBe('2026-12-04');
  });

  it('classifies Hóa đơn preset, parses 3 line items and reconciles 48.5M VND', () => {
    const preset = OCR_DEMO_PRESETS.find((p) => p.id === 'invoice-pump-repair')!;
    const analysis = analyzeOcrJob(
      {
        id: 'job-invoice',
        fileId: preset.filename,
        status: 'needs_correction',
        pages: [{ page: 1, text: preset.text }],
        fields: extractTestFields(preset.text),
      },
      preset.filename,
    );

    expect(analysis.kind).toBe('invoice_budget');
    expect(analysis.lineItems).toHaveLength(3);
    expect(analysis.invoiceSummary.computedTotal).toBe(48_500_000);
    expect(analysis.invoiceSummary.declaredTotal).toBe(48_500_000);
    expect(analysis.invoiceSummary.reconciled).toBe(true);
    expect(analysis.budgetTransactionPrefill.amount).toBe(48_500_000);
  });

  it('classifies Bảng kê mua sắm preset and maps 3 City Asset Registry payloads', () => {
    const preset = OCR_DEMO_PRESETS.find((p) => p.id === 'procurement-city-assets')!;
    const analysis = analyzeOcrJob(
      {
        id: 'job-proc',
        fileId: preset.filename,
        status: 'approved',
        pages: [{ page: 1, text: preset.text }],
        fields: extractTestFields(preset.text),
      },
      preset.filename,
    );

    expect(analysis.kind).toBe('procurement_assets');
    expect(analysis.parsedAssets).toHaveLength(3);
    expect(analysis.parsedAssets[0].asset_code).toBe('AST-PUMP-2026-01');
    expect(analysis.parsedAssets[1].feature_type).toBe('water_sensor');
    expect(analysis.parsedAssets[2].address).toContain('IOC Huế');
  });

  it('detects PII in Biên bản hiện trường before redact and clears after redact', () => {
    const preset = OCR_DEMO_PRESETS.find((p) => p.id === 'incident-field-pii')!;
    const fields = extractTestFields(preset.text);
    const unredacted = analyzeOcrJob(
      {
        id: 'job-inc-1',
        fileId: preset.filename,
        status: 'approved',
        redacted: false,
        pages: [{ page: 1, text: preset.text }],
        fields,
      },
      preset.filename,
    );

    expect(unredacted.kind).toBe('incident_maintenance');
    expect(unredacted.piiFindings.some((f) => f.kind === 'phone')).toBe(true);
    expect(unredacted.piiFindings.some((f) => f.kind === 'id')).toBe(true);
    expect(unredacted.piiFindings.some((f) => f.kind === 'email')).toBe(true);
    expect(unredacted.incidentPrefill.latitude).toBeCloseTo(16.4637, 3);
    expect(unredacted.incidentPrefill.severity).toBe('high');

    const redacted = analyzeOcrJob(
      {
        id: 'job-inc-2',
        fileId: preset.filename,
        status: 'approved',
        redacted: true,
        pages: [{ page: 1, text: '[REDACTED]' }],
        fields,
      },
      preset.filename,
    );
    expect(redacted.piiFindings).toHaveLength(0);
  });
});
