# Hình minh họa trong trò chuyện

Claude có thể vẽ biểu đồ, sơ đồ hoặc widget tương tác nhỏ ngay trong câu trả lời.

## Cách dùng {#how-to-use}

1. Yêu cầu một hình: "visualize doanh số theo tháng dạng biểu đồ cột".
2. Claude ghi hình vào một tệp trong thư mục uploads của phiên và hiện nó trong cuộc trò chuyện. Khi đang viết bạn thấy "Đang vẽ…"; hình hiện khi khối hoàn chỉnh. Xóa phiên thì tệp bị xóa theo: các câu trả lời cũ báo không đọc được tệp.
3. **Hiện mã** phía trên hình đổi hình thành mã nguồn của nó.

Tắt trong [Cài đặt › Phiên › Tính năng](../reference/settings#features). Áp dụng cho phiên bắt đầu hoặc tiếp tục sau khi đổi. Tắt: hình hiện dưới dạng mã.

## Cần biết {#good-to-know}

- Hình chạy trong khung sandbox. Hình không đọc được ứng dụng, tệp, cookie hay bộ nhớ của bạn, và không gửi được yêu cầu mạng. Script chỉ tải inline hoặc từ `cdn.jsdelivr.net`, `cdnjs.cloudflare.com` và `unpkg.com`.
- Script trong hình vẫn có thể đưa dữ liệu vào địa chỉ của script CDN. Claude đã có thể ghi tệp nên rủi ro này nhỏ, nhưng bạn nên biết.
- Hình theo giao diện sáng/tối và giao diện màu: màu, bảng màu chuỗi dữ liệu và font lấy từ ứng dụng, đổi ngay khi bạn đổi giao diện.
- Trong câu hỏi của Claude, hình có thể hiện trong câu hỏi và cạnh từng lựa chọn, đặt cạnh nhau để so sánh. Hình tương tác ở đó (thanh trượt, xếp hạng) có thể điền vào **Nhập câu trả lời của bạn**; bạn vẫn bấm **Gửi**.
- Hoạt động trên môi trường Docker, WSL và SSH (sau khi môi trường cập nhật lên bản này) và với engine OpenCode. OpenCode nhận hướng dẫn kèm mỗi prompt, nên đổi cài đặt áp dụng từ prompt tiếp theo.
- Thành phần dựng sẵn: Claude có thể dùng thẻ, hộp ghi chú, huy hiệu, danh sách việc, bảng, ma trận lựa chọn, ô số liệu, thanh tiến độ, các bước, biểu đồ cột, đường, tròn và diff mã. Biểu đồ hiện tooltip khi rê chuột, chạm và khi focus bằng bàn phím, và theo giao diện. Trang tải về vẫn giữ chúng. Thành phần có JSON sai hiện khung lỗi kèm lý do.
