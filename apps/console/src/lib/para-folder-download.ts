// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { api } from './api';
import { paraWorkspaceHref } from './para-search';
import type { ParaSourceItem } from '../components/workspaces/ParaItemPreview';

interface Folder { id: string; name: string; parentId?: string }
interface FolderItem extends ParaSourceItem { paraNodeId: string }
interface Directory { nodes: Folder[]; items: FolderItem[]; total: number }

const portableName = (s: string) => {
  const name = s.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().replace(/[. ]+$/g, '').slice(0, 160);
  return !name || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name) ? '_' + name : name;
};

export async function buildParaFolderZip(folderId: string, product: string, onProgress?: (done: number, total: number) => void) {
  const { Zip, ZipPassThrough, strToU8 } = await import('fflate');
  const { readParaDownload } = await import('../components/workspaces/ParaItemPreview');
  // One inventory response fixes the membership and hierarchy for this export.
  const listing = await api.get<Directory>('/v1/capabilities/para/tree?' + new URLSearchParams({ nodeId: folderId }));
  const root = listing.nodes.find(n => n.id === folderId);
  if (!root || listing.total !== listing.items.length) throw Error('Không thể đọc đủ danh sách thư mục. Hãy tải lại.');
  const parts: BlobPart[] = [];
  const zip = new Zip((error, bytes) => {
    if (error) throw error;
    parts.push(new Uint8Array(bytes).buffer);
  });
  const used = new Set<string>();
  function unique(parent: string, rawName: string) {
    const name = portableName(rawName);
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let path = parent + name;
    for (let copy = 2; used.has(path.toLowerCase()); copy++) path = parent + stem + ' (' + copy + ')' + ext;
    used.add(path.toLowerCase());
    return path;
  }
  const paths = new Map([[folderId, '']]);
  const children = new Map<string, Folder[]>();
  for (const node of listing.nodes) {
    if (!node.parentId) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  for (const [id, parentPath] of paths) {
    for (const node of children.get(id) ?? []) {
      if (paths.has(node.id)) throw Error('Cây thư mục có liên kết lặp.');
      const path = unique(parentPath, node.name) + '/';
      paths.set(node.id, path);
      const entry = new ZipPassThrough(path);
      zip.add(entry);
      entry.push(new Uint8Array(), true);
    }
  }
  onProgress?.(0, listing.items.length);
  for (const [index, item] of listing.items.entries()) {
    const parent = folderId === 'personal:pins' ? '' : paths.get(item.paraNodeId);
    if (parent === undefined) throw Error('Không tìm thấy vị trí của tài liệu trong thư mục.');
    if (['wiki', 'dataset', 'file', 'snapshot'].includes(item.kind) && item.downloadable !== false) {
      const file = await readParaDownload(item);
      const entry = new ZipPassThrough(unique(parent, file.filename));
      zip.add(entry);
      const reader = file.blob.stream().getReader();
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          entry.push(chunk.value);
        }
        entry.push(new Uint8Array(), true);
      } finally { reader.releaseLock(); }
    } else {
      const url = new URL(paraWorkspaceHref(product, undefined, item.kind + ':' + item.id), window.location.origin);
      const shortcut = new ZipPassThrough(unique(parent, item.title + '.url'));
      zip.add(shortcut);
      shortcut.push(strToU8('[InternetShortcut]\r\nURL=' + url.href + '\r\n'), true);
    }
    onProgress?.(index + 1, listing.items.length);
  }
  zip.end();
  return { blob: new Blob(parts, { type: 'application/zip' }), filename: portableName(root.name) + '.zip' };
}

export async function downloadParaFolder(folderId: string, product: string, onProgress?: (done: number, total: number) => void) {
  const { blob, filename } = await buildParaFolderZip(folderId, product, onProgress);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
