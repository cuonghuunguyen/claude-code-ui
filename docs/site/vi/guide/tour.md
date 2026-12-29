# Tham quan nhanh

Màn hình có bốn phần. Mỗi phần liên kết tới trang riêng.

![Màn hình chính: thanh bên, tab, phiên và bảng bên](/screenshots/workspace-light.png)

| Phần | Vị trí | Là gì |
| --- | --- | --- |
| **Thanh bên** | Trái | [Dự án](../features/projects) và các [phiên](../features/sessions) của chúng. Tìm kiếm, Focus, [Lịch chạy](../features/scheduled-tasks), [Trợ lý](../features/assistant), [không gian làm việc](../features/projects#workspaces) và Cài đặt cũng nằm ở đây. |
| **Thanh tab** | Trên | Các phiên đang mở dưới dạng [tab](../features/sessions#tabs), nhóm theo dự án. |
| **Phiên** | Giữa | Cuộc trò chuyện với Claude: [dòng thời gian](../features/timeline) và [hộp prompt](../features/prompt-box) ở dưới cùng. |
| **Bảng bên** | Phải | [Tệp](../features/files), [Thay đổi](../features/changes), [Đồ thị](../features/git-graph) và [terminal](../features/terminal). |

## Các từ bạn sẽ gặp {#words-you-will-see}

- **Daemon:** máy chủ nhỏ mà claude-code-ui chạy trên máy tính của bạn. Nó quản lý mọi phiên.
- **Dự án:** thư mục bạn đã mở bằng **Mở dự án**.
- **Phiên:** một cuộc trò chuyện với Claude trong một thư mục.
- **Lượt:** một prompt và mọi việc Claude làm cho prompt đó.
- **Thẻ công cụ:** một việc Claude đã làm, như chạy lệnh hoặc sửa tệp.
- **Yêu cầu cấp quyền:** Claude hỏi trước khi chạy một công cụ. Xem [Quyền và chế độ](../features/permissions).

## Nút ở góc trên bên phải {#top-right-buttons}

| Nút | Chức năng |
| --- | --- |
| Vòng mức dùng | Mức dùng gói của bạn. Nhấn để xem chi tiết. Xem [Mức dùng và ngữ cảnh](../features/usage). |
| Tìm kiếm | Mở [bảng lệnh](../features/palette). |
| Chủ đề | Chuyển lần lượt Hệ thống → Sáng → Tối. |
| Bảng | Hiện hoặc ẩn bảng bên. |

## Cần biết {#good-to-know}

- Bấm ↗ để mở một phiên hoặc khung trong [cửa sổ nổi](../features/panes#a-popup-window) riêng. Bấm **Thảo luận** dưới một câu trả lời để [trao đổi về từng phần của nó](../features/discussion).
- Nhấn <kbd>Ctrl</kbd>+<kbd>/</kbd> để xem mọi [phím tắt](../reference/shortcuts).
- Chạy lại chuyến tham quan có hướng dẫn bất cứ lúc nào: **Cài đặt › Trợ giúp & chẩn đoán › Hướng dẫn**, hoặc “Xem hướng dẫn” trong bảng lệnh.
- Trên điện thoại, bố cục thay đổi: thanh bên thành ngăn kéo và bạn thấy một khung mỗi lần.
