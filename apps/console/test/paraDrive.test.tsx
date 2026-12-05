// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
// @vitest-environment jsdom
import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api';
import { httpClient } from '../src/lib/httpClient';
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

function personalFixture() {
  const mine = 'personal:mine', pins = 'personal:pins', memberShares = 'res:member-shares';
  const ownFile = { id: 'own-1', kind: 'file', title: 'Thông tin riêng.txt', para: 'resources', paraNodeId: mine,
    storageKind: 'personal', canShare: true, canPin: true };
  const personalNodes = [
    ...nodes,
    { id: mine, name: 'Tệp của tôi', source: 'personal', para: 'resources', count: 1 },
    { id: pins, name: 'Đã ghim', source: 'personal', para: 'resources', count: 0 },
    { id: memberShares, name: 'Tệp thành viên chia sẻ', source: 'system', parentId: 'root:resources', para: 'resources',
      count: 0, canDeposit: false, canReceiveShare: true },
  ];
  let pinned = false;
  let shared = false;
  vi.spyOn(api, 'get').mockImplementation(async path => {
    if (path.endsWith('/files/own-1/shares')) return { items: shared ? [{ id: 'alias-1', nodeId: memberShares }] : [] };
    const q = new URL(path, 'http://example.test').searchParams;
    const folder = q.get('nodeId');
    const item = { ...ownFile, pinned };
    const items = q.get('assetId') === item.id || folder === mine || (folder === pins && pinned) ? [item] : [];
    return { nodes: personalNodes, items, total: items.length, permissions: { manageFolders: false, upload: false, personalUpload: true } };
  });
  const post = vi.spyOn(api, 'post').mockImplementation(async path => {
    if (path === '/v1/capabilities/para/shares') shared = true;
    if (path === '/v1/capabilities/para/personal/files') {
      return { id: 'own-1', upload: { url: '/v1/capabilities/para/personal/files/own-1/content', contentType: 'text/plain' } };
    }
    return {};
  });
  const put = vi.spyOn(api, 'put').mockImplementation(async path => {
    if (path.endsWith('/pins/file/own-1')) pinned = true;
    return {};
  });
  const del = vi.spyOn(api, 'del').mockImplementation(async path => {
    if (path.endsWith('/pins/file/own-1')) pinned = false;
    if (path.endsWith('/shares/alias-1')) shared = false;
    return {};
  });
  return { post, put, del };
}

it('lets a read-only member upload within the private shelf without exposing a common-folder picker', async () => {
  const { post } = personalFixture();
  const uploadRequest = vi.spyOn(httpClient, 'put').mockResolvedValue({} as never);
  show({ initialFolder: 'personal:mine' });
  const uploadButton = await screen.findByRole('button', { name: 'Tải tệp riêng lên' });
  expect(screen.queryByRole('button', { name: 'Tải tệp lên', exact: true })).toBeNull();
  fireEvent.click(uploadButton);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByText('Thư mục đích')).toBeNull();
  const input = dialog.getByLabelText(/Tệp cần tải lên/);
  expect(screen.queryByRole('button', { name: 'Tạo thư mục' })).toBeNull();
  const file = new File(['one'], 'Thông tin riêng.txt', { type: 'text/plain' });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.submit(input.closest('form')!);
  await screen.findByText('Source preview own-1');
  expect(post).toHaveBeenCalledWith('/v1/capabilities/para/personal/files', {
    filename: 'Thông tin riêng.txt', contentType: 'text/plain', size: 3,
  });
  expect(uploadRequest).toHaveBeenCalledWith('/v1/capabilities/para/personal/files/own-1/content', file, {
    headers: { 'Content-Type': 'text/plain' },
  });
});

it('shares with the dedicated folder, copies the recipient alias, and confirms revocation', async () => {
  const { post, del } = personalFixture();
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  show({ initialFolder: 'personal:mine', initialAsset: 'file:own-1' });
  expect(await screen.findByText('Chỉ mình tôi')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sao chép liên kết' })).toBeNull();
  const share = 'Chia sẻ vào thư mục';
  fireEvent.click(screen.getByRole('button', { name: share }));
  const dialog = within(screen.getByRole('dialog'));
  await dialog.findByText('Chưa chia sẻ tệp này.');
  fireEvent.click(dialog.getByRole('button', { name: share }));
  await dialog.findByRole('button', { name: 'Sao chép liên kết chia sẻ' });
  expect(post).toHaveBeenCalledWith('/v1/capabilities/para/shares', { fileId: 'own-1', nodeId: 'res:member-shares' });
  fireEvent.click(dialog.getByRole('button', { name: 'Sao chép liên kết chia sẻ' }));
  expect(writeText.mock.calls.flat().join()).toContain('asset=file%3Aalias-1');
  fireEvent.click(dialog.getByRole('button', { name: 'Thu hồi chia sẻ' }));
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận thu hồi' }));
  await dialog.findByText('Chưa chia sẻ tệp này.');
  expect(del).toHaveBeenCalledWith('/v1/capabilities/para/shares/alias-1');
  Reflect.deleteProperty(navigator, 'clipboard');
});

it('pins a private file using server state and removes it from the pinned shelf', async () => {
  const { put, del } = personalFixture();
  show({ initialFolder: 'personal:mine', initialAsset: 'file:own-1' });
  fireEvent.click(await screen.findByRole('button', { name: 'Ghim tệp' }));
  await screen.findByRole('button', { name: 'Bỏ ghim', exact: true });
  expect(put).toHaveBeenCalledWith('/v1/capabilities/para/pins/file/own-1', {});
  const nav = within(screen.getByRole('navigation', { name: 'Kho cá nhân' }));
  fireEvent.click(nav.getByRole('link', { name: /Đã ghim/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Bỏ ghim Thông tin riêng.txt' }));
  await screen.findByText('Chưa có tài liệu trong thư mục này');
  expect(del).toHaveBeenCalledWith('/v1/capabilities/para/pins/file/own-1');
});
