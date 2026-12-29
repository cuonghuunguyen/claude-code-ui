# Bảng lệnh {#command-palette}

Một ô tìm kiếm cho lệnh, phiên, tệp và nội dung tin nhắn.

![Bảng lệnh](/screenshots/palette.png)

## Cách dùng {#how-to-use}

1. Nhấn <kbd>Ctrl</kbd>+<kbd>K</kbd> (<kbd>⌘</kbd> <kbd>K</kbd> trên Mac), hoặc <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, hoặc bấm biểu tượng tìm kiếm ở góc trên bên phải.
2. Nhập vài chữ cái.
3. Chọn một hàng bằng phím mũi tên và nhấn <kbd>Enter</kbd>.

## Tìm được gì {#what-it-finds}

| Nhóm | Ví dụ |
| --- | --- |
| **Lệnh** | Phiên mới, Worktree mới…, Bật/tắt terminal, Hiện đồ thị git, Bật/tắt chỉ tín hiệu, Mở cài đặt, Hiện hướng dẫn, Mở Focus, Dừng, Đổi model, Đổi mức suy nghĩ, Đổi chế độ quyền, Tua lại, Đổi tài khoản Claude…, Mở trong trình quản lý tệp, Thêm tệp vào prompt, Thêm phần chọn vào chat, Mở tệp theo đường dẫn…, Dự án mới…, Sao chép kho mã…, Đổi không gian làm việc…, Không gian làm việc mới…, Sửa không gian làm việc…, Mở Lịch chạy, Tác vụ theo lịch mới, Bật/tắt Trợ lý, Hỏi bên lề, Nhảy tới tin nhắn, Tách nhánh từ tin nhắn (Claude: Tách phiên), Đổi tên phiên, Nén nhanh, Xuất bản ghi phiên, Mở phiên trong cửa sổ nổi, Chuyển tệp sang cửa sổ nổi, Hiện phần suy nghĩ, Hiện thời gian, Tệp hướng dẫn, Trạng thái, Mức sử dụng |
| **Git** | Git: Commit, Git: Push, Git: Rollback…, Git: Nhánh mới…, Git: Checkout…, Git: Smart checkout…, Git: Stash…, Git: Chú thích (Blame), Git: Merge…, Git: Rebase… |
| **Tùy chỉnh** | Máy chủ MCP, Lệnh slash, Quản lý plugin, Quản lý addon |
| **Phiên** | Các phiên của bạn, mới nhất trước |
| **Tệp** | Các tệp của dự án hiện tại |
| **Tin nhắn** | Văn bản bên trong các phiên của bạn, mới nhất trước |

## Cần biết {#good-to-know}

- Chỉ các lệnh phù hợp ở thời điểm hiện tại mới được liệt kê. Ví dụ, Tua lại bị ẩn khi Claude đang làm việc. Lệnh của phiên chỉ hiện khi đang mở một phiên, và chỉ khi engine của phiên có lệnh đó. **Tệp hướng dẫn** và **Mức sử dụng** cũng có thể hiện ở tab phiên mới.
- Các lệnh git hiện trong kho git. Rollback, Checkout, Merge và Rebase mở hộp thoại tương ứng hoặc danh sách nhánh trong Đồ thị git, để bạn chọn nhánh ở đó. **Thêm phần chọn vào chat** hiện khi có dòng diff được chọn trong Thay đổi, và **Đổi tài khoản Claude…** hiện khi có từ hai tài khoản.
- Nhiều lệnh không có phím tắt mặc định; trang [Phím tắt](../reference/shortcuts#commands-without-a-default-key) liệt kê chúng. Gán phím trong **Phím tắt**.
- **Chuyển … sang cửa sổ nổi** chuyển một loại khung; **Mở phiên trong cửa sổ nổi** chuyển phiên. Xem [Khung & bố cục](panes#a-popup-window).
- Mỗi lệnh hiển thị phím tắt của nó. Tất cả có trên trang [Phím tắt](../reference/shortcuts).
- Để mở trực tiếp một tệp, <kbd>Ctrl</kbd>+<kbd>P</kbd> (**Mở tệp**) nhanh hơn.
