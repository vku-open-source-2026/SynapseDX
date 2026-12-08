// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createHash } from 'node:crypto';

const fixtures = {
  city: {
    name: 'Demo · Vận hành hạ tầng',
    files: [
      ['Giao-ban-ha-tang.md', '# Biên bản mô phỏng\n\nTổ thoát nước kiểm tra hố ga khu Bắc trước 15 giờ. Tổ cơ điện chạy thử máy bơm dự phòng khu Đông. Tổ giao thông kiểm tra biển báo tại điểm ngập.'],
      ['Ban-giao-ca.md', '# Bàn giao mô phỏng\n\nCảm biến mực nước khu Đông đã gửi bản tin kiểm tra. Máy bơm dự phòng cần được kiểm tra trước khi ghi hoàn tất.'],
    ],
  },
  sos: {
    name: 'Demo · Diễn tập ứng phó ngập',
    files: [
      ['Nhat-ky-dien-tap.md', '# Nhật ký mô phỏng\n\nTình huống giả định: nước dâng tại khu Bắc. Tổ sơ tán xác minh tuyến trước 15 giờ. Tổ hậu cần đối soát sức chứa điểm trú khu Đông.'],
      ['Ke-hoach-lien-lac.md', '# Liên lạc diễn tập\n\nTổ thông tin kiểm tra bộ đàm dự phòng. Báo cáo tình trạng tuyến và điểm trú về trực ban sau khi xác minh.'],
    ],
  },
};

const [product] = process.argv.slice(2);
const scenario = Object.hasOwn(fixtures, product) ? fixtures[product] : undefined;
const token = process.env.DX_DEMO_TOKEN;
const base = process.env.DX_DEMO_BASE_URL;

async function main() {
  if (!scenario || !token || !base) {
    throw new Error('Set DX_DEMO_BASE_URL and DX_DEMO_TOKEN for the demo organization, then pass city or sos.');
  }
  const origin = new URL(base).origin;
  const request = async (route, init = {}) => fetch(origin + '/v1/capabilities/' + route, {
    ...init, redirect: 'error',
    headers: { authorization: 'Bearer ' + token, 'x-workspace-app': product, ...init.headers },
  });
  const checked = async (response, action) => {
    if (!response.ok) throw new Error(action + ' returned HTTP ' + response.status);
    return response;
  };
  const json = async (path, method, body) => (await checked(await request(path, {
    method, headers: { 'content-type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  }), method + ' ' + path)).json();

  const tree = await json('para/tree?treeOnly=true', 'GET');
  let folder = tree.nodes.find(node => node.parentId === 'root:resources' && node.name === scenario.name);
  if (!folder) {
    ({ node: folder } = await json('para/nodes', 'POST', {
      name: scenario.name, parentId: 'root:resources', description: 'Tài liệu mô phỏng để thử Agent PARA.',
    }));
  }
  for (const [filename, body] of scenario.files) {
    const id = 'para-demo-' + createHash('sha256').update(JSON.stringify([folder.id, filename])).digest('hex').slice(0, 28);
    const path = 'files/' + id + '/content';
    const found = await request(path);
    if (found.ok) {
      if (await found.text() !== body) throw new Error(filename + ' has been edited in the demo workspace.');
      continue;
    }
    if (found.status !== 404) await checked(found, 'GET ' + filename);
    // A previous attempt may have reserved the file ID before uploading bytes.
    const create = await request('files', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      id, filename, size: Buffer.byteLength(body), contentType: 'text/markdown', para: 'resources', paraNodeId: folder.id,
    }) });
    if (create.status !== 409) await checked(create, 'POST ' + filename);
    if (create.status === 409 && (await create.json()).error !== 'file_already_exists') throw new Error('File reservation conflict for ' + filename);
    await checked(await request(path, { method: 'PUT', headers: { 'content-type': 'text/markdown' }, body }), 'PUT ' + filename);
  }

  console.log(origin + '/workspace?' + new URLSearchParams({ product, section: 'drive', folder: folder.id }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
