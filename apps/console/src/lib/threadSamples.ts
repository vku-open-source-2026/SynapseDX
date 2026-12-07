// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import type { Discussion, DiscussionComment, ThreadApp, ThreadImage, ThreadType } from './threadsApi';

type Reply = { by: string; body: string; parent?: number; age?: number };
type Sample = {
  id: string; title: string; body: string; by: string; type: ThreadType; tags: string[];
  age: number; helpful: number; pinned?: boolean; locked?: boolean; accepted?: number;
  photo?: string; replies?: Reply[];
};

const fixtures: Record<ThreadApp, Sample[]> = {
  city: [
    { id: 'city-roadworks', title: 'Lịch kiểm tra tủ điện và đèn chiếu sáng tuần này',
      body: 'Đội Hạ tầng kiểm tra tuyến ven sông vào sáng thứ Tư. Mỗi nhóm chụp ảnh hiện trạng trước khi bàn giao và ghi lại thiết bị cần thay.\n\nNếu gặp tủ điện hở, báo lại vị trí để nhóm kỹ thuật tiếp nhận.',
      by: 'Mai An', type: 'announcement', tags: ['infrastructure'], age: 310, helpful: 18, pinned: true, photo: 'city-maintenance',
      replies: [{ by: 'Khánh Duy', body: 'Đã kiểm tra dụng cụ và bố trí hai người cho ca sáng.' },
        { by: 'Mai An', body: 'Cảm ơn Duy. Nhờ bạn cập nhật ảnh hiện trạng ở đây sau khi bàn giao.', parent: 0 },
        { by: 'Thu Linh', body: 'Mình đã chuẩn bị danh sách các điểm cần đối chiếu. Mã bàn giao mẫu CITY-042.' }] },
    { id: 'city-duplicate', title: 'Gộp hai phản ánh trùng vị trí sau khi đã phân công?',
      body: 'Hai người dân gửi ảnh cùng một điểm đọng nước, nhưng một phản ánh đã có đội xử lý. Mình nên giữ hồ sơ nào để lịch sử phân công vẫn đầy đủ?',
      by: 'Thu Linh', type: 'question', tags: ['reports', 'environment'], age: 185, helpful: 12, accepted: 0,
      replies: [{ by: 'Khánh Duy', body: 'Giữ hồ sơ đã phân công. Liên kết phản ánh đến sau vào hồ sơ chính và giữ cả hai ảnh để đối chiếu.' },
        { by: 'Thu Linh', body: 'Đã làm theo, lịch sử phân công vẫn đủ. Cảm ơn Duy!', parent: 0, age: 18 }] },
    { id: 'city-rain', title: 'Tổng hợp các điểm cần kiểm tra sau mưa',
      body: 'Ca chiều giúp đối chiếu các miệng thu thoát nước đã ghi nhận từ vòng trước. Nhắn lại khu vực đã kiểm tra và thời gian có thể bàn giao.',
      by: 'Gia Hân', type: 'coordination', tags: ['environment'], age: 96, helpful: 7,
      replies: [{ by: 'Minh Nhật', body: 'Đội mình phụ trách đoạn gần công viên. Dự kiến xong trước 16 giờ.' }] },
    { id: 'city-handover', title: 'Mẫu ghi chú bàn giao ca trực',
      body: 'Khi bàn giao, ghi rõ việc đang xử lý, việc cần theo dõi và người đã nhận nhiệm vụ. Dùng chung một bản để ca sau tra cứu nhanh.',
      by: 'Mai An', type: 'announcement', tags: ['reports'], age: 400, helpful: 9, locked: true },
    { id: 'city-photo', title: 'Ảnh phản ánh nên chụp góc nào để định vị dễ hơn?',
      body: 'Đội hiện trường đề xuất một ảnh toàn cảnh có mốc nhận biết và một ảnh cận cảnh. Có trường hợp nào cần thêm góc chụp không?',
      by: 'Minh Nhật', type: 'question', tags: ['infrastructure'], age: 44, helpful: 3 },
  ],
  sos: [
    { id: 'sos-radio', title: 'Kiểm đếm thiết bị liên lạc cho buổi diễn tập',
      body: 'Tổ hậu cần đã chuẩn bị bộ đàm và túi chống nước cho ba tổ. Khi nhận thiết bị, thử liên lạc với bàn điều phối và ký xác nhận trước khi rời điểm tập kết.',
      by: 'Hải Nguyên', type: 'announcement', tags: ['logistics', 'dispatch'], age: 315, helpful: 22, pinned: true, photo: 'sos-logistics',
      replies: [{ by: 'Bảo Trâm', body: 'Tổ 2 đã nhận đủ bộ đàm. Mình sẽ gửi lại kết quả thử liên lạc sau khi kiểm tra.' },
        { by: 'Hải Nguyên', body: 'Đã ghi nhận. Nhờ bạn báo cả tình trạng pin dự phòng nhé. Mã kiểm kê mẫu SOS-024.', parent: 0 },
        { by: 'Hữu Phúc', body: 'Tổ 3 sẽ nhận thiết bị ở lượt tiếp theo.' }] },
    { id: 'sos-sitrep', title: 'Cách cập nhật SITREP nếu hiện trường mất kết nối?',
      body: 'Trong buổi diễn tập, một tổ cần tiếp tục ghi nhận thông tin trong lúc mất mạng. Nên ghi lại nội dung nào để điều phối đối chiếu sau khi kết nối trở lại?',
      by: 'Hữu Phúc', type: 'question', tags: ['sitrep', 'field'], age: 190, helpful: 14, accepted: 0,
      replies: [{ by: 'Bảo Trâm', body: 'Ghi thời điểm quan sát, vị trí, thông tin đã xác minh và đầu mối. Khi gửi lại, giữ nguyên thời điểm quan sát.' },
        { by: 'Hữu Phúc', body: 'Mình đã cập nhật biểu mẫu diễn tập theo gợi ý này.', parent: 0, age: 25 }] },
    { id: 'sos-shift', title: 'Phân công tiếp nhận báo cáo cho ca chiều',
      body: 'Tổ điều phối cần thêm một người đối chiếu báo cáo và cập nhật việc còn chờ xác minh trong ca chiều. Ai có thể nhận phần này?',
      by: 'Quỳnh Giang', type: 'coordination', tags: ['dispatch'], age: 110, helpful: 7,
      replies: [{ by: 'Hải Nguyên', body: 'Mình có thể nhận từ 14 giờ và bàn giao lại cuối ca.' }] },
    { id: 'sos-field', title: 'Checklist bàn giao sau diễn tập hiện trường',
      body: 'Các tổ kiểm lại thiết bị, ghi đủ vấn đề phát sinh và gửi ghi chú bàn giao cho điều phối để tổng hợp lần diễn tập sau.',
      by: 'Bảo Trâm', type: 'announcement', tags: ['field'], age: 420, helpful: 11, locked: true },
    { id: 'sos-supply', title: 'Đề xuất bổ sung vật tư cho tổ dự phòng',
      body: 'Có thể gom vật tư dùng chung vào một hộp có danh mục bên ngoài để ca sau kiểm kê nhanh hơn. Mời tổ hậu cần góp ý trước khi chốt.',
      by: 'Quỳnh Giang', type: 'coordination', tags: ['logistics'], age: 52, helpful: 5 },
  ],
};

export function getThreadSamples(product: ThreadApp) {
  const now = Date.now();
  const comments: Record<string, DiscussionComment[]> = {};
  const posts = fixtures[product].map((item): Discussion => {
    const createdAt = new Date(now - item.age * 60000).toISOString();
    const replies = (item.replies ?? []).map((reply, index): DiscussionComment => {
      const at = new Date(now - (reply.age ?? item.age - (index + 1) * 20) * 60000).toISOString();
      return { id: item.id + '-' + index, threadId: item.id,
        parentId: reply.parent === undefined ? undefined : item.id + '-' + reply.parent,
        authorName: reply.by, body: reply.body, status: 'visible', createdAt: at, updatedAt: at,
        version: 1, canEdit: false, imagePaths: [] };
    });
    comments[item.id] = replies;
    const imagePaths: ThreadImage[] = item.photo ? [{
      id: item.photo, width: 680, height: 700,
      path: '/discussion-samples/' + item.photo + '.webp', thumbnail: '/discussion-samples/' + item.photo + '.webp',
    }] : [];
    return { id: item.id, title: item.title, body: item.body, authorName: item.by, type: item.type,
      tags: item.tags, status: 'visible', pinned: !!item.pinned, locked: !!item.locked,
      resolved: item.accepted !== undefined, resolvedCommentId: item.accepted === undefined ? undefined : replies[item.accepted]?.id,
      createdAt, updatedAt: createdAt, activityAt: replies.at(-1)?.createdAt ?? createdAt,
      imagePaths, canEdit: false, comments: replies.length, helpful: item.helpful, markedHelpful: false, version: 1 };
  });
  return { posts, comments };
}

function cleanSearchText(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function matchesThreadSample(value: string, query: string) {
  const words = cleanSearchText(query).split(' ').filter(Boolean);
  if (!query) return true;
  const content = cleanSearchText(value);
  if (!words.length) return false;
  return (words.length <= 12 ? words : [words.join(' ')]).every(word => content.includes(word));
}
