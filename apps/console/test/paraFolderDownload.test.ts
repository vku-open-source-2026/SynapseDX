// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { afterEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildParaFolderZip } from '../src/lib/para-folder-download';
import { api } from '../src/lib/api';
import { readParaDownload } from '../src/components/workspaces/ParaItemPreview';

vi.mock('../src/lib/api', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/components/workspaces/ParaItemPreview', () => ({ readParaDownload: vi.fn() }));

describe('folder ZIP', () => {
  afterEach(() => vi.unstubAllGlobals());
  const nodes = [{ id: 'root', name: 'Nguồn' }, { id: 'child', parentId: 'root', name: 'Wiki' },
    { id: 'empty', parentId: 'root', name: 'Trống' }];
  const items = [{ kind: 'wiki', id: 'w1', title: 'SOP', paraNodeId: 'child' },
    { kind: 'wiki', id: 'w2', title: 'SOP', paraNodeId: 'child' },
    { kind: 'form', id: 'f:1', title: '../Biểu mẫu', paraNodeId: 'root' }];
  it('keeps empty and nested folders, Unicode names, both duplicate filenames and a scoped source link', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://synapsedx.sbs' } });
    vi.mocked(api.get).mockResolvedValue({ nodes, items, total: 3 });
    vi.mocked(readParaDownload).mockImplementation(async item => ({ filename: 'SOP.md', blob: new Blob([item.id]) }));
    const result = await buildParaFolderZip('root', 'sos');
    const archive = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    expect(result.filename).toBe('Nguồn.zip');
    expect(strFromU8(archive['Wiki/SOP.md'])).toBe('w1');
    expect(strFromU8(archive['Wiki/SOP (2).md'])).toBe('w2');
    expect(archive['Trống/']).toHaveLength(0);
    const link = Object.keys(archive).find(key => key.endsWith('.url'))!;
    expect(link).not.toContain('/');
    expect(strFromU8(archive[link])).toContain('product=sos&section=drive&asset=form%3Af%3A1');
  });
  it('fails the download if the inventory is incomplete or source access is denied', async () => {
    vi.mocked(api.get).mockResolvedValue({ nodes, items, total: 4 });
    await expect(buildParaFolderZip('root', 'dx')).rejects.toThrow('đủ danh sách');
    vi.mocked(api.get).mockResolvedValue({ nodes, items, total: 3 });
    vi.mocked(readParaDownload).mockRejectedValue(new Error('forbidden'));
    await expect(buildParaFolderZip('root', 'dx')).rejects.toThrow('forbidden');
  });
});
