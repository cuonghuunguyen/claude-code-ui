# Cài đặt và chạy lần đầu

claude-code-ui chạy một máy chủ cục bộ nhỏ (**daemon**) trên máy tính của bạn. Bạn mở trang web của nó trong trình duyệt.

## Bạn cần gì {#what-you-need}

- **Node.js 22** trở lên.
- **Claude Code đã đăng nhập.** Chạy `claude login` một lần. claude-code-ui dùng gói đăng ký Claude của bạn. Nó không dùng khóa API.
- **Chỉ Linux và WSL:** cần bộ công cụ C++ để bảng terminal biên dịch được. Trên Debian hoặc Ubuntu: `sudo apt install build-essential python3`. Windows và macOS không cần thêm gì.

## Cách khởi động {#how-to-start}

1. Cài một lần và khởi động. Lệnh là `claude-ui`:
   ```sh
   npm install -g claude-code-ui
   claude-ui
   ```
   Chỉ muốn thử? `npx claude-code-ui` chạy mà không cần cài.
2. Terminal in ra một **liên kết ghép nối** (`http://127.0.0.1:4280/#token=…`) và mã QR.
3. Mở liên kết trong trình duyệt. Token trong liên kết ghép nối trình duyệt này với daemon.
4. Nhấn **Mở dự án** và chọn một thư mục. Để bắt đầu từ đầu, dùng **Dự án mới…** hoặc **Sao chép kho mã…** trong chip dự án của tab Phiên mới (xem [Dự án](../features/projects#new-project-and-clone)).
5. Nhập prompt và nhấn <kbd>Enter</kbd>.

Sau đó thêm trình khởi chạy: **Cài đặt › Trình khởi chạy › Lối tắt khởi chạy** (hoặc chạy `claude-ui launcher install`) đưa Claude UI vào menu Start (Windows), Applications (macOS) hoặc menu ứng dụng (Linux). Nhấp mở claude-ui trong trình duyệt khi nó đang chạy, nếu không thì chạy nó trong cửa sổ terminal. Xem [Cài đặt › Trình khởi chạy](../reference/settings#launcher).

Lần đầu, một **Tham quan có hướng dẫn** ngắn sẽ giới thiệu giao diện. Bạn có thể bỏ qua, hoặc chạy lại sau trong **Cài đặt › Trợ giúp & chẩn đoán › Hướng dẫn**.

## Cần biết {#good-to-know}

- Giữ terminal mở. Đóng terminal sẽ dừng daemon. Các phiên của bạn vẫn được lưu và quay lại ở lần khởi động sau.
- Các phiên vẫn chạy khi bạn đóng tab trình duyệt.
- Mặc định daemon chỉ lắng nghe trên `127.0.0.1` (máy tính này). Để dùng từ điện thoại, xem [Điện thoại và truy cập từ xa](../features/remote-access).
- Phiên chỉ dùng được các thư mục nằm trong thư mục home của bạn. Đổi bằng [`--roots`](../reference/cli).
- Các phiên bạn bắt đầu trong CLI `claude` hoặc tiện ích mở rộng VS Code cũng hiện ở đây, và ngược lại.
- Mất liên kết ghép nối? Liên kết được in lại ở mỗi lần khởi động.
- Có gì hỏng? Xem [Xử lý sự cố](../reference/troubleshooting).
