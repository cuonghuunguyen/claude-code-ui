# Cập nhật {#updates}

claude-code-ui kiểm tra npm để tìm phiên bản mới khi khởi động và mỗi ngày một lần, và có thể tự cập nhật.

## Cách cập nhật từ ứng dụng {#how-to-update-from-the-app}

1. Khi có phiên bản mới, một thông báo hiển thị **Có bản cập nhật**.
2. Bấm **Cập nhật và khởi động lại**. Nó cài phiên bản mới trong khi các phiên của bạn vẫn chạy.
3. Nó khởi động lại khi không còn phiên nào đang làm việc. Một lượt Claude đang chạy không giữ nó lại (xem bên dưới). **Khởi động lại ngay** không chờ: nó kết thúc các lượt đang chạy cần daemon và đóng các terminal.
4. Trang tự kết nối lại. Các phiên của bạn trở lại.

**Chưa** ẩn thông báo đến phiên bản kế tiếp.

## Tự kiểm tra cập nhật {#check-for-updates-yourself}

Mở **Cài đặt › Trợ giúp & chẩn đoán › Giới thiệu**. Dòng **Cập nhật** hiện phiên bản bạn có thể cài, kể cả sau khi bấm **Chưa**. Bấm **Kiểm tra cập nhật** để hỏi npm ngay, rồi **Cập nhật và khởi động lại**.

Từ bảng lệnh, chạy **Kiểm tra cập nhật**. Nếu có phiên bản mới, thông báo hiện lại. Nếu không, một thông báo cho biết bạn đang dùng bản mới nhất.

## Cách cập nhật từ terminal {#how-to-update-from-a-terminal}

```sh
claude-ui update
```

Lần khởi động tiếp theo chạy phiên bản mới.

## Cần biết {#good-to-know}

- Một lượt Claude đang chạy vẫn tiếp tục khi daemon khởi động lại: sau khi khởi động lại để cập nhật, sau sự cố hoặc khi bị kill, daemon mới gắn lại vào đúng CLI Claude đó, lượt tiếp tục trong giao diện và yêu cầu cấp quyền đang chờ được hỏi lại. Thoát (<kbd>Ctrl</kbd>+<kbd>C</kbd>, đóng terminal) vẫn kết thúc các CLI. Bản cập nhật vẫn chờ các lượt OpenCode, lệnh chế độ bash và lượt CLI trong terminal.
- Bản cập nhật nằm trong thư mục `versions/` của [thư mục cấu hình](../reference/cli#files). Không cần cài toàn cục và không cần `sudo`. Cũng dùng được khi bạn chạy bằng `npx`.
- `npm i -g claude-code-ui@latest` vẫn dùng được.
- Nếu phiên bản mới không khởi động được, claude-code-ui khởi động phiên bản trước và thông báo việc đó. Để thử lại, xóa `versions/<version>` trong thư mục cấu hình và khởi động lại.
- Bản mã nguồn tải về (`npm start`) không tự cập nhật.
- Tắt việc kiểm tra bằng `--no-update-check`. Dùng bản mirror của registry với `CLAUDE_UI_UPDATE_REGISTRY=https://npm.example.com`.
- Việc kiểm tra chỉ hỏi npm số phiên bản mới nhất. Không có thông tin nào về bạn hay các phiên của bạn được gửi đi.
- Lượt Claude bị ngắt vì claude-ui thoát (SIGTERM) hiện là **Bị gián đoạn do khởi động lại** sau lần khởi động kế tiếp: có dấu trên thanh bên, một thanh phía trên ô prompt với **Tiếp tục** và **Bỏ qua**, và một thông báo liệt kê mọi phiên bị ngắt. **Tiếp tục** gửi `continue`. Lượt đã kết thúc bình thường, hoặc còn được giữ sau một sự cố, không bị đánh dấu.
