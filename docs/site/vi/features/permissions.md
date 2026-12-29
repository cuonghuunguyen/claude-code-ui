# Quyền & chế độ {#permissions-modes}

Trước khi Claude chạy một công cụ (một lệnh, một lần sửa tệp), Claude có thể hỏi bạn. Cách này hoạt động giống hệt Claude Code, với cùng quy tắc.

<img class="only-light" src="/screenshots/permissions.png" alt="Yêu cầu cấp quyền cho một lần sửa tệp, kèm diff và các nút Cho phép và Từ chối">
<img class="only-dark" src="/screenshots/permissions-dark.png" alt="Yêu cầu cấp quyền cho một lần sửa tệp, ở chế độ tối">

## Cách trả lời yêu cầu cấp quyền {#how-to-answer-a-permission-request}

Một thẻ hiện phía trên ô nhập prompt. Thẻ cho biết công cụ và việc nó muốn làm (lệnh, hoặc diff của lần sửa).

| Nút | Tác dụng |
| --- | --- |
| **Cho phép một lần** | Chạy lần này. |
| **Luôn cho phép** | Chạy và lưu một quy tắc để Claude không hỏi lại cho cùng việc đó. Thẻ hiển thị quy tắc trước. |
| **Từ chối** | Chặn lại. Nhập vào **Không, và cho Claude biết cần làm khác đi** để nói lý do cho Claude. |

- Với lần sửa tệp, **Sửa nội dung** cho phép bạn đổi văn bản trước khi cho phép.
- Yêu cầu đang chờ bạn cũng được liệt kê trên [trang Focus](focus) và có thể gửi [thông báo](notifications).

## Câu hỏi {#questions}

Claude có thể đặt câu hỏi nhiều lựa chọn: chọn một phương án (hoặc tự nhập) rồi bấm **Gửi**; nhiều câu hỏi được chia trang bằng **Quay lại** và **Tiếp**. **Bỏ qua** sẽ bỏ qua câu hỏi và dừng lượt, giống <kbd>Esc</kbd> trong Claude Code.

## Chế độ quyền {#permission-modes}

Chế độ quyết định điều xảy ra trước khi một công cụ chạy. Đổi chế độ bằng bộ chọn dưới ô nhập prompt, hoặc nhấn <kbd>Shift</kbd>+<kbd>Tab</kbd> để chuyển vòng.

| Chế độ | Điều xảy ra |
| --- | --- |
| **Hỏi trước khi sửa** | Hỏi trước khi sửa và chạy lệnh (mặc định). |
| **Tự động sửa** | Sửa tệp mà không hỏi. Lệnh vẫn hỏi. |
| **Chế độ kế hoạch** | Claude chỉ đọc và lập kế hoạch. Claude hiển thị kế hoạch và hỏi trước khi bắt đầu. |
| **Chế độ tự động** | Một bộ phân loại quyết định việc nào an toàn để chạy. |
| **Không hỏi** | Từ chối mọi thứ chưa được quy tắc đã lưu cho phép. |
| **Bỏ qua quyền** | Chạy mọi thứ mà không hỏi. Bị ẩn trừ khi bạn khởi động với `--allow-bypass`. |

## Chế độ kế hoạch {#plan-mode}

Khi Claude lập xong kế hoạch, thẻ hiển thị kế hoạch với ba nút:

- **Có, duyệt chỉnh sửa thủ công:** bắt đầu, và hỏi trước khi sửa.
- **Có, và tự chấp nhận chỉnh sửa:** bắt đầu, và sửa mà không hỏi.
- **Không, tiếp tục lập kế hoạch:** ở lại chế độ kế hoạch. Nhập nội dung cần đổi.

## Tinh chỉnh chế độ tự động của OpenCode {#tune-opencode-auto-mode}

Trong phiên OpenCode, chế độ tự động ghi mỗi quyết định vào một nhật ký cục bộ (Cài đặt › Engine › Chế độ Auto của OpenCode; bật theo mặc định). Khi nó chuyển cho bạn một thẻ và bạn trả lời, câu trả lời được lưu thành nhãn. Hai lệnh dùng nhật ký này. Cả hai chờ phiên rảnh (nếu không: "Stop the turn first"), và chỉ chạy khi chính bạn gõ: điều phối viên không thể gửi chúng cho worker.

- `/auto-mode-eval [limit] [all] [all-projects] [model=provider/model]` chạy lại các trường hợp đã ghi qua bộ phân loại với quy tắc hiện tại của bạn, mặc định 50, và cho thấy mức khớp với câu trả lời của bạn. `all` so sánh với các phán quyết trước đó. Mỗi trường hợp là một lệnh gọi bộ phân loại.
- `/auto-mode-improve [limit] [all-projects]` đưa cho model của phiên các quy tắc và các yêu cầu bạn đã quyết định, rồi nhận gợi ý cho danh sách Allow, Block và Environment. Nó không đổi gì.

Chỉ các yêu cầu đã thành thẻ mới có nhãn. Lệnh gọi được cho phép hoặc bị chặn không hiện thẻ nên không có nhãn.

## Cần biết {#good-to-know}

- Quy tắc bạn lưu bằng **Luôn cho phép** là quy tắc riêng của Claude Code. CLI `claude` cũng dùng chúng.
- Các model và chế độ được cung cấp phụ thuộc vào tài khoản Claude của bạn.
- Trong phiên OpenCode, thẻ quyền, nhãn Dừng và chỗ giữ chỗ khi đang làm việc nêu tên OpenCode. Tác vụ nội tuyến của phiên OpenCode 1 cũng hỏi ở **Hỏi trước khi sửa** (xem [Tác vụ nội tuyến](inline-tasks#opencode-sessions)).
