// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
export interface PublicEntry { id: string; title: string; detail?: string }
export interface Snapshot { summary: string; entries: PublicEntry[]; updatedAt: number }
const maxAge = 7 * 24 * 60 * 60_000;

export function readSnapshot(raw: string | null, now = Date.now()): Snapshot | null {
  if (!raw || raw.length > 150_000) return null;
  try {
    const item = JSON.parse(raw) as Partial<Snapshot>;
    if (typeof item.updatedAt !== 'number' || !Number.isSafeInteger(item.updatedAt) || item.updatedAt > now ||
        now - item.updatedAt > maxAge || typeof item.summary !== 'string' || !Array.isArray(item.entries)) return null;
    return item as Snapshot;
  } catch {
    return null;
  }
}

export function snapshotStatus(snapshot: Snapshot | null, offline: boolean, failed: boolean, checkedAt: number | null) {
  const stale = Boolean(snapshot && (offline || failed || !checkedAt));
  if (stale) return { stale, label: offline ? 'Ngoại tuyến · Dữ liệu đã lưu' : 'Dữ liệu đã lưu' };
  if (offline) return { stale: false, label: 'Ngoại tuyến · Chưa có dữ liệu đã lưu' };
  if (failed) return { stale: false, label: 'Dịch vụ không khả dụng' };
  return { stale: false, label: snapshot ? 'Đã cập nhật' : 'Đang kiểm tra' };
}
