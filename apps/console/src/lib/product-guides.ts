// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

export type GuideProduct = 'city' | 'sos';
type Copy = readonly [vi: string, en: string];

interface RoleGuide {
  id: string;
  title: Copy;
  steps: Copy[];
}

interface ProductGuide {
  name: string;
  description: Copy;
  repo: string;
  publicMap: string;
  roles: RoleGuide[];
  images: Array<{ id: string; caption: Copy }>;
}

const guest: RoleGuide = {
  id: 'guest',
  title: ['Khách và người xem', 'Guests and viewers'],
  steps: [
    ['Mở bản đồ công khai, chọn một điểm hoặc cảnh báo để xem thông tin đã được công bố.', 'Open the public map and select a feature or warning to see the published information.'],
    ['Nếu có tài khoản chỉ đọc, vào không gian làm việc và chọn trang được cấp cho mình. Dùng bộ lọc để thu hẹp danh sách, rồi mở bản ghi để xem chi tiết.', 'If you have a read-only account, open an assigned workspace page. Filter the list and open a record to see its details.'],
  ],
};

export const productGuides: Record<GuideProduct, ProductGuide> = {
  city: {
    name: 'SynapseCity',
    description: [
      'Quản lý tài sản hạ tầng, sự cố đô thị, lệnh bảo trì và công việc hiện trường trong một không gian làm việc.',
      'Manage infrastructure assets, city incidents, maintenance orders, and field work in one workspace.',
    ],
    repo: 'https://github.com/vku-open-source-2026/SynapseCity',
    publicMap: 'https://synapsecity.sbs/map',
    images: [
      { id: 'overview', caption: ['Tổng quan và thanh điều hướng của SynapseCity', 'SynapseCity overview and navigation'] },
      { id: 'incidents', caption: ['Hàng đợi sự cố trong không gian vận hành', 'Incident queue in the operations workspace'] },
      { id: 'technician', caption: ['Trang công việc dành cho kỹ thuật viên', 'Work page for technicians'] },
    ],
    roles: [
      guest,
      {
        id: 'volunteer',
        title: ['Tình nguyện viên', 'Volunteer'],
        steps: [
          ['Mở Bàn tình nguyện viên và chọn Báo sự cố hạ tầng. Nhập mô tả có thể kiểm chứng, chọn vị trí và gửi biểu mẫu.', 'Open the Volunteer Desk and choose Report an infrastructure issue. Provide verifiable details, choose the location, and submit.'],
          ['Quay lại danh sách để theo dõi báo cáo. Nếu có thông tin mới, bổ sung vào báo cáo hiện có khi được phép.', 'Return to the list to follow the report. Add new information to the existing report when you have permission.'],
        ],
      },
      {
        id: 'technician',
        title: ['Kỹ thuật viên', 'Technician'],
        steps: [
          ['Mở Công việc kỹ thuật viên. Chọn lệnh được phân công để xem tài sản, vị trí, mức ưu tiên và ghi chú hiện trường.', 'Open Technician Work. Select an assigned order to review the asset, location, priority, and field notes.'],
          ['Chọn Bắt đầu lệnh bảo trì khi nhận việc. Trong ca, ghi nhật ký hiện trường và đính kèm bằng chứng nếu biểu mẫu cho phép.', 'Choose Start a work order when work begins. Log field updates and attach supporting evidence when the form allows it.'],
          ['Chọn Hoàn thành lệnh bảo trì sau khi cập nhật kết quả. Kiểm tra lại trạng thái trên bảng công việc.', 'Choose Complete a work order after recording the outcome. Check the updated status on the work board.'],
        ],
      },
      {
        id: 'operator',
        title: ['Điều hành viên', 'Operator'],
        steps: [
          ['Mở Mạng IoT và kiểm tra thiết bị, số đo gần nhất và trạng thái kết nối.', 'Open IoT Network to check devices, recent readings, and connectivity.'],
          ['Khi được cấp quyền, đăng ký hoặc cập nhật cảm biến gắn với đúng tài sản. Kiểm tra số đo xuất hiện ở thiết bị sau khi lưu.', 'When authorized, register or update a sensor for the correct asset. Verify that readings appear for the device after saving.'],
        ],
      },
      {
        id: 'manager',
        title: ['Quản lý', 'Manager'],
        steps: [
          ['Mở Bàn xử lý sự cố, lọc hàng đợi theo trạng thái hoặc mức ưu tiên và mở sự cố để xác định người phụ trách.', 'Open the Incident Desk, filter the queue by status or priority, and open an incident to identify its owner.'],
          ['Phân công hoặc chuyển giao sự cố. Kiểm tra nhật ký và bằng chứng trước khi nghiệm thu, yêu cầu bổ sung hoặc đóng.', 'Assign or transfer the incident. Review the timeline and evidence before accepting, requesting follow-up, or closing it.'],
          ['Dùng Xét duyệt của quản lý và Điều hành DSS để theo dõi việc tồn đọng; đối chiếu số tổng hợp với bản ghi nguồn trước khi ra quyết định.', 'Use Manager Review and the DSS view to track backlogs. Compare aggregate numbers with source records before making decisions.'],
        ],
      },
      {
        id: 'admin',
        title: ['Quản trị viên', 'Administrator'],
        steps: [
          ['Trong Quản trị → Không gian làm việc, cài các trang SynapseCity dành cho tổ chức rồi chọn đúng vai trò có thể sử dụng từng trang.', 'In Administration → Workspaces, install the SynapseCity pages for the organization and assign the roles that can use each page.'],
          ['Cấp tư cách thành viên và vai trò theo nhiệm vụ. Kiểm thử bằng tài khoản của từng vai trò trên trang và thao tác tương ứng.', 'Grant membership and roles based on responsibilities. Verify the relevant pages and actions with an account for each role.'],
          ['Dùng Danh bạ nhân sự và màn hình quản trị để rà soát người phụ trách, cấu hình trang và thay đổi quyền khi có bàn giao.', 'Use the People Directory and administration screens to check ownership, workspace configuration, and access changes during handovers.'],
        ],
      },
    ],
  },
  sos: {
    name: 'SynapseCity SOS',
    description: [
      'Theo dõi cảnh báo, quản lý sự kiện, lập phương án ứng phó, điều phối nguồn lực và tổng kết sau sự kiện.',
      'Monitor warnings, manage events, prepare response plans, dispatch resources, and review outcomes after an event.',
    ],
    repo: 'https://github.com/vku-open-source-2026/SynapseCitySOS',
    publicMap: 'https://sos.synapsecity.sbs/map',
    images: [
      { id: 'overview', caption: ['Tổng quan chỉ huy và các khu vực làm việc trong SOS', 'SOS command overview and workspace navigation'] },
      { id: 'events', caption: ['Danh sách sự kiện và các thao tác chỉ huy', 'Event list and command actions'] },
      { id: 'dispatch', caption: ['Hàng đợi điều phối và trạng thái lệnh', 'Dispatch queue and order status'] },
      { id: 'responder', caption: ['Bảng nhận nhiệm vụ dành cho lực lượng ứng cứu', 'Assignment board for responders'] },
    ],
    roles: [
      guest,
      {
        id: 'volunteer',
        title: ['Tình nguyện viên', 'Volunteer'],
        steps: [
          ['Mở Bàn tình nguyện viên. Đọc thông báo và danh sách việc được chia sẻ; kiểm tra sự kiện và khu vực liên quan trước khi phối hợp.', 'Open the Volunteer Desk. Read notices and shared tasks, then check the associated event and area before coordinating.'],
          ['Dùng Hộp thư hoặc Thảo luận nếu tổ chức đã bật để báo tiến độ. Chỉ chia sẻ vị trí và thông tin cá nhân vào đúng kênh được phép.', 'Use Inbox or Discussions, if enabled by your organization, to report progress. Share location and personal information only in the authorized channel.'],
        ],
      },
      {
        id: 'responder',
        title: ['Lực lượng ứng cứu', 'Responder'],
        steps: [
          ['Mở Bảng ứng cứu và chọn lệnh đã giao cho đơn vị của mình. Xác nhận sự kiện, địa điểm và nội dung nhiệm vụ.', 'Open the Responder Board and select an order assigned to your unit. Check the event, location, and task details.'],
          ['Chọn Bắt đầu nhiệm vụ khi xuất phát và Đã đến hiện trường khi tới nơi. Dùng các thao tác được cấp để cập nhật công việc và xác nhận kết quả.', 'Choose Start my task when departing and Mark on scene when you arrive. Use your available actions to update progress and report the outcome.'],
        ],
      },
      {
        id: 'operator',
        title: ['Điều hành viên', 'Operator'],
        steps: [
          ['Kiểm tra Giám sát cảnh báo. Đối chiếu nguồn, thời điểm phát hành và khu vực ảnh hưởng; nếu cần mở sự kiện trong Chỉ huy sự kiện.', 'Check Hazard Watch. Verify the source, publication time, and affected area, then open an event in Event Command if needed.'],
          ['Trong Phương án ứng phó (EOP), soạn bản nháp và kiểm tra sự kiện, mục tiêu, nhiệm vụ và nguồn lực. Chuyển phương án qua luồng duyệt trước khi điều phối.', 'In Emergency Operations Plans (EOP), draft a plan and check its event, goals, tasks, and resources. Route the plan for review before dispatch.'],
          ['Mở Bảng điều phối để tạo lệnh, chọn đơn vị nguồn lực và theo dõi trạng thái. Dùng Bàn báo cáo tình hình (SITREP) để ghi nhận các thay đổi có thời điểm và nguồn.', 'Open the Dispatch Board to create orders, choose resource units, and track status. Use the Situation Report Desk (SITREP) to record changes with timestamps and sources.'],
        ],
      },
      {
        id: 'manager',
        title: ['Quản lý', 'Manager'],
        steps: [
          ['Mở Tổng quan chỉ huy và kiểm tra sự kiện đang hoạt động, nguồn lực và lệnh chưa hoàn tất.', 'Open Command Overview and check active events, resources, and outstanding orders.'],
          ['Đọc phạm vi, nhiệm vụ và nguồn lực của phương án trước khi duyệt. Với bước duyệt hai người, sử dụng người duyệt có quyền theo quy trình hiển thị.', 'Review the plan scope, tasks, and resources before approval. For four-eyes steps, use an authorized reviewer as shown in the workflow.'],
          ['Khi kết thúc, kiểm tra lệnh và cập nhật SITREP rồi mở Tổng kết sau sự kiện (AAR) để ghi bài học và việc cần theo dõi.', 'At closure, review dispatch orders and SITREP updates, then open After-Action Review (AAR) to record lessons and follow-up work.'],
        ],
      },
      {
        id: 'admin',
        title: ['Quản trị viên', 'Administrator'],
        steps: [
          ['Trong Quản trị → Không gian làm việc, cài các trang SOS của tổ chức và gán vai trò tương ứng cho từng trang.', 'In Administration → Workspaces, install the organization’s SOS pages and assign the appropriate role to each page.'],
          ['Kiểm thử tài khoản điều hành, ứng cứu, tình nguyện viên và quản lý. Xác nhận vai trò chỉ thấy dữ liệu và thao tác cần cho nhiệm vụ.', 'Test operator, responder, volunteer, and manager accounts. Verify that each role sees the data and actions it needs.'],
          ['Kiểm tra nguồn cảnh báo, khả năng truy cập tài liệu PARA, danh mục nguồn lực và quy trình duyệt trước khi diễn tập hoặc trực vận hành.', 'Before an exercise or shift, check warning sources, PARA access, the resource registry, and the approval workflow.'],
        ],
      },
    ],
  },
};
