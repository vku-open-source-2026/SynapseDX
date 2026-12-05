// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api';
import { DriveModule, type ParaTreeNode } from '../src/pages/admin/modules/DriveModule';

vi.mock('@tanstack/react-router', () => ({
  useLocation: () => ({ pathname: '/workspace', searchStr: '?section=drive' }),
  useNavigate: () => vi.fn(),
}));
vi.mock('../src/components/workspaces/ParaItemPreview', () => ({
  ParaItemPreview: ({ item }: { item: { id: string } }) => <p>Source preview {item.id}</p>,
  downloadParaItem: vi.fn(async () => undefined),
}));

const nodes: ParaTreeNode[] = [
  { id: 'root:resources', name: 'Resources', para: 'resources', source: 'system', count: 2, canDeposit: true },
  { id: 'folder:guides', name: 'Hướng dẫn', para: 'resources', source: 'custom', count: 1, parentId: 'root:resources', canDeposit: true },
  { id: 'folder:wiki', name: 'Wiki nội bộ', para: 'resources', source: 'system', count: 1, parentId: 'folder:guides', canDeposit: false },
  { id: 'folder:forms', name: 'Biểu mẫu', para: 'resources', source: 'custom', count: 1, parentId: 'root:resources', canDeposit: true },
];
const wiki = { id: 'page:x', title: 'Hướng dẫn đặt lịch', kind: 'wiki', para: 'resources', paraNodeId: 'folder:wiki', canMove: true };

function Explorer({ initialFolder, initialAsset }: { initialFolder?: string; initialAsset?: string }) {
  const [location, setLocation] = React.useState({ folder: initialFolder, asset: initialAsset });
  return <DriveModule mode="member" {...location} navigateTo={(folder, asset) => setLocation({ folder, asset })} />;
}

function show(props: React.ComponentProps<typeof Explorer>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><Explorer {...props} /></QueryClientProvider>);
}

function fixture(manage = true) {
  return vi.spyOn(api, 'get').mockImplementation(async path => {
    const q = new URL(path, 'http://example.test').searchParams;
    const items = (q.get('nodeId') === wiki.paraNodeId || q.get('assetId') === wiki.id || q.has('q')) ? [wiki] : [];
    return { nodes, items, total: items.length, permissions: { manageFolders: manage, upload: manage } };
  });
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('browses nested folders and opens the exact Wiki page using a shareable link', async () => {
  const read = fixture();
  show({});
  const children = () => within(screen.getByRole('list', { name: 'Thư mục con' }));
  await screen.findByRole('list', { name: 'Thư mục con' });
  fireEvent.click(children().getByRole('link', { name: /Tài nguyên/ }));
  fireEvent.click(children().getByRole('link', { name: /Hướng dẫn/ }));
  fireEvent.click(children().getByRole('link', { name: /Wiki nội bộ/ }));
  const file = await screen.findByRole('link', { name: /Hướng dẫn đặt lịch/ });
  expect(file.getAttribute('href')).toContain('asset=wiki%3Apage%3Ax');
  expect(file.getAttribute('href')).toContain('folder=folder%3Awiki');
  fireEvent.click(file);
  expect(await screen.findByText('Source preview page:x')).toBeTruthy();
  expect(read.mock.calls.map(([path]) => path).some(path => path.includes('assetKind=wiki&assetId=page%3Ax'))).toBe(true);
  const crumbs = within(screen.getByRole('navigation', { name: 'Đường dẫn thư mục' }));
  expect(crumbs.getByRole('link', { name: 'Hướng dẫn' })).toBeTruthy();
  expect(crumbs.getByRole('link', { name: 'Wiki nội bộ' })).toBeTruthy();
});

it('moves a document into a chosen writable folder instead of a free-text bucket', async () => {
  fixture();
  const move = vi.spyOn(api, 'patch').mockResolvedValue({});
  show({ initialFolder: 'folder:wiki', initialAsset: 'wiki:page:x' });
  fireEvent.click(await screen.findByRole('button', { name: 'Di chuyển', exact: true }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: /Biểu mẫu/ }));
  fireEvent.click(dialog.getByRole('button', { name: 'Di chuyển tài liệu', exact: true }));
  await waitFor(() => expect(move).toHaveBeenCalledWith('/v1/capabilities/para/items/wiki/page%3Ax', {
    para: 'resources', paraNodeId: 'folder:forms',
  }));
});

it('shows recovery copy for inaccessible bookmarks and hides creation actions for readers', async () => {
  fixture(false);
  show({ initialAsset: 'wiki:missing' });
  expect(await screen.findByText('Tài liệu không còn khả dụng')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo thư mục' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tải tệp lên' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Về thư mục' }));
  await screen.findByRole('list', { name: 'Thư mục con' });
  expect(within(screen.getByRole('list', { name: 'Thư mục con' })).getByRole('link', { name: /Tài nguyên/ })).toBeTruthy();
});
