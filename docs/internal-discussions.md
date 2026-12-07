# Thảo luận nội bộ trong Common workspace

Người dùng mở SynapseCity hoặc SynapseCity SOS trong SynapseDX rồi chọn **Common workspace → Thảo luận**. Thanh điều hướng ứng dụng và thanh điều hướng workspace sử dụng cùng bố cục với những tính năng khác. Trên màn hình nhỏ, giao diện ưu tiên một cột, biểu mẫu hỗ trợ bàn phím và trạng thái tải, rỗng hoặc lỗi có thông báo riêng. Nội dung và liên kết đi theo phạm vi tổ chức và ứng dụng.

## Luồng bài đăng và bình luận

1. Chọn **Viết bài**, chọn loại bài và tối đa ba nhãn, điền tiêu đề, nội dung và ảnh nếu cần. Bài đăng có thể dẫn đến một hồ sơ nghiệp vụ được phép đọc trong cùng ứng dụng.
2. Bảng tin mặc định sắp xếp theo ngày đăng giảm dần. Chế độ **Có cập nhật** lấy hoạt động từ bình luận còn hiển thị gần nhất. Tối đa ba bài ghim nằm đầu kết quả phù hợp bộ lọc. Người dùng có thể tìm theo tiêu đề và nội dung ở tab **Bài viết**, hoặc chọn **Bình luận** để tìm và mở đúng phản hồi. Tìm kiếm hỗ trợ tiếng Việt có dấu và không dấu, lọc theo loại và nhãn.
3. Mở bài để đọc, đánh dấu hữu ích, sao chép liên kết bài hoặc viết bình luận. Bình luận có tối đa một cấp trả lời. Liên kết tới bình luận mở đúng cuộc thảo luận và cuộn tới bình luận nếu còn hiển thị. Hộp **Thông báo** nhận phản hồi mới và thay đổi kiểm duyệt liên quan.
4. Tác giả có thể sửa hoặc xóa nội dung của mình. Với câu hỏi, tác giả có thể chọn câu trả lời phù hợp, đánh dấu đã giải quyết hoặc mở lại. Khi máy chủ từ chối lưu bài, biểu mẫu giữ nội dung trong phiên làm việc hiện tại để người dùng sửa hoặc thử lại.

| Loại bài | Cách sử dụng |
| --- | --- |
| Thông báo | Quản trị viên hoặc kiểm duyệt viên đăng thay đổi cần phổ biến cho nhóm |
| Câu hỏi | Thành viên hỏi cách xử lý và đánh dấu câu trả lời khi có kết quả |
| Điều phối | Thành viên trao đổi tình hình, kế hoạch, tiến độ và bàn giao |

City bắt đầu với các nhãn **Phản ánh**, **Hạ tầng** và **Môi trường**. SOS bắt đầu với **Hiện trường**, **Hậu cần**, **Điều phối** và **SITREP**. Người kiểm duyệt có thể đổi tên hoặc ngừng nhận bài mới cho nhãn. Các bài cũ vẫn giữ nhãn đã gắn.

## Bố cục bảng tin và bộ dữ liệu mẫu

Bảng tin dùng một danh sách liền, mỗi bài có tác giả, thời gian, nhãn, trạng thái và ảnh thu nhỏ. Thao tác bình luận, đánh dấu hữu ích và sao chép liên kết đặt ngay dưới bài. Nút **Thu gọn** giảm chiều cao bảng tin khi cần lướt nhiều bài. Trên màn hình rộng có danh sách chủ đề bên cạnh, còn màn hình nhỏ dùng nút **Lọc**.

Trang chi tiết đặt phản hồi dưới bình luận gốc và cho phép thu gọn nhánh. Liên kết tới phản hồi mở nhánh chứa phản hồi đó. Thao tác ít dùng nằm trong **Tùy chọn**, còn bình luận và tham chiếu PARA xuất hiện trực tiếp trên bài.

**Xem dữ liệu mẫu** mở năm bài giả lập cho mỗi ứng dụng, có ảnh minh họa, bài ghim, bài đã khóa và câu hỏi đã chọn câu trả lời. Chế độ này kiểm tra quyền mở Thảo luận nhưng đọc nội dung mẫu tại trình duyệt. Các lượt đánh dấu hữu ích chỉ dùng trong phiên xem mẫu. Bảng tin chính của tổ chức được triển khai cũng có các bài được gắn nhãn **Dữ liệu mẫu** lưu trong SynapseBase. Có thể tìm thử `tu dien` hoặc `tui chong nuoc` trong bài, và `CITY-042` hoặc `SOS-024` trong bình luận.

Quyết định giao diện tham khảo cách Reddit tách sắp xếp và chế độ xem thu gọn, cùng cách X đặt nút phản hồi và nhóm các cuộc hội thoại. [Sắp xếp trên Reddit](https://support.reddithelp.com/hc/en-us/articles/19695706914196-What-filters-and-sorts-are-available) · [Chế độ thu gọn trên Reddit](https://support.reddithelp.com/hc/en-us/articles/38922264026260-Changelog-July-1-2025) · [Hội thoại trên X](https://help.x.com/en/using-x/x-conversations)

## Phân quyền và kiểm duyệt

| Quyền trên ứng dụng | Hành động |
| --- | --- |
| Viewer | Đọc bài, đọc bình luận, mở ảnh và tham chiếu PARA được cấp quyền |
| Thành viên tác nghiệp | Đăng bài, bình luận, báo cáo, đánh dấu hữu ích; lưu tham chiếu vào thư mục có quyền thêm |
| Moderator hoặc admin | Thêm quyền đăng thông báo, ghim, khóa bình luận, xử lý báo cáo, ẩn và khôi phục |

Báo cáo cùng một bài hoặc bình luận được gom vào một mục. Hàng đợi có mục chờ xử lý và mục đã xử lý. Khi ẩn hoặc khôi phục, người kiểm duyệt phải nhập lý do. Nhật ký quản trị ghi người thao tác, thời điểm và đối tượng. Nội dung đã ẩn sẽ biến mất khỏi bảng tin, khỏi kết quả PARA và khỏi đường dẫn ảnh. Báo cáo và bình luận đã xóa có thể được xử lý mà không khôi phục nội dung.

## Tham chiếu trong P.A.R.A

- Từ bài đăng, mở **Tham chiếu PARA** để xem thư mục đã dẫn tới bài và thêm một thư mục đích.
- Từ thư mục có quyền thêm tài liệu, chọn **Dán liên kết thảo luận**. Liên kết phải thuộc cùng workspace City hoặc SOS. Mỗi bài chỉ có một tham chiếu trong cùng thư mục.
- Tham chiếu xuất hiện với loại **Thảo luận**. Mở mục để tới bài gốc. Có thể dẫn cùng bài từ nhiều thư mục. Di chuyển sang thư mục khác, chuyển vào nhánh Lưu trữ hoặc gỡ một tham chiếu chỉ tác động đến mục PARA. Đường dẫn vẫn kiểm tra quyền trên cả thư mục lẫn bài gốc.

## Vận hành

- Bật theo ứng dụng bằng `SYNAPSEDX_THREADS_PRODUCTS=city,sos`. Đặt danh sách tổ chức trong `SYNAPSEDX_THREADS_ORGANIZATIONS` để triển khai thử. Đặt ứng dụng vào `SYNAPSEDX_THREADS_READ_ONLY_PRODUCTS` để tạm ngưng ghi. Để danh sách ứng dụng trống khi cần tắt.
- Lưu `SYNAPSEDX_THREAD_MEDIA_KEY` trong kho bí mật và sao lưu cùng dữ liệu. Khóa 32 byte ở dạng hex phải giữ ổn định qua các lần triển khai và khôi phục. Ảnh được mã hóa trong SynapseOCS và chỉ giải mã qua API kiểm tra quyền. Máy chủ xử lý JPEG, PNG và WebP tối đa 5 MiB và 20 megapixel, tối đa bốn ảnh mỗi bài và một ảnh mỗi bình luận. Bản lưu WebP và ảnh thu nhỏ được tạo với metadata bị loại bỏ.
- Cài WebP tools (`cwebp`) khi chạy dịch vụ ngoài Docker. Xác minh phiên bản qua `/ready`, phiên đăng nhập, cả hai sidebar, quyền Viewer, thao tác đăng ảnh, đường dẫn bình luận, kiểm duyệt và tham chiếu PARA ở cả City lẫn SOS. Giữ bản sao cấu hình và image trước khi đổi phiên bản.
