# Hộp prompt

Hộp ở cuối phiên. Bạn gõ prompt tại đây, và chọn model, chế độ và effort.

## Phím {#keys}

| Phím | Tác dụng |
| --- | --- |
| <kbd>Enter</kbd> | Gửi |
| <kbd>Shift</kbd>+<kbd>Enter</kbd> | Xuống dòng |
| <kbd>Enter</kbd> khi Claude đang làm việc | **Điều hướng**: tin nhắn của bạn nhập vào lượt đang chạy ngay lập tức |
| <kbd>Alt</kbd>+<kbd>Enter</kbd> khi Claude đang làm việc (<kbd>Option</kbd>+<kbd>Enter</kbd> trên Mac) | **Xếp hàng**: tin nhắn của bạn chờ và bắt đầu lượt riêng khi Claude rảnh |
| <kbd>Esc</kbd> | Dừng lượt đang chạy (giống nút **Dừng**) |
| <kbd>Shift</kbd>+<kbd>Tab</kbd> | [Chế độ quyền](/vi/features/permissions) tiếp theo |
| <kbd>Ctrl</kbd>+<kbd>L</kbd> | Nhảy đến hộp prompt từ mọi nơi |

Trong **Cài đặt > Chung > Gửi** bạn có thể hoán đổi hai phím: <kbd>Enter</kbd> xếp hàng và <kbd>Alt</kbd>+<kbd>Enter</kbd> điều hướng. Nút gửi theo cùng lựa chọn đó, và một gợi ý phía trên nó hiện các phím.

## Chế độ bash: `!` {#bash-mode}

1. Gõ `!` làm ký tự đầu tiên. Hộp chuyển thành dấu nhắc shell.
2. Gõ một lệnh, ví dụ `! npm test`, và nhấn <kbd>Enter</kbd>.
3. Lệnh chạy trong thư mục của phiên. Kết quả hiện trong dòng thời gian, và Claude thấy nó ở lượt tiếp theo.
4. **Dừng** kết thúc lệnh bị treo. Để giữ lệnh dài chạy tiếp trong khi bạn làm việc khác, bấm **Chạy ở nền** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd>, xem [Shell nền](/vi/features/background-shells)).
5. <kbd>Esc</kbd> (hoặc <kbd>Backspace</kbd> trong hộp trống) thoát chế độ bash.

Khi Claude đang làm việc, lệnh `!` chờ trong hàng đợi như một tin nhắn và chạy khi phiên rảnh.

`!` cũng dùng được trong hộp của phiên mới: nó bắt đầu phiên và chạy lệnh.

## Lệnh slash: `/` {#slash-commands}

- Gõ `/` để liệt kê lệnh và skill. Chọn một mục bằng phím mũi tên và <kbd>Enter</kbd>. <kbd>Tab</kbd> chèn nó vào.
- Lệnh `/command` cũng dùng được giữa tin nhắn, như trong Claude Code.
- Một số lệnh mở hộp thoại thay vì được gửi: `/mcp`, `/skills` (hoặc `/help`), `/plugins`, `/resume`. Xem [MCP, skill & plugin](/vi/features/config-dialogs).
- Nhiều lệnh có sẵn mở giao diện riêng của ứng dụng trên mọi engine. Xem [Lệnh do ứng dụng tự chạy](#app-commands).
- `/clear` bắt đầu một phiên mới trong cùng tab. Trong phiên OpenCode, `/new` và `/reset` cũng vậy; phiên mới giữ model, agent, chế độ quyền và effort.
- `/btw <question>` đặt một [câu hỏi bên lề](/vi/features/aside) trong cửa sổ nổi, kể cả khi Claude đang làm việc.
- `/tasks` (hoặc `/bashes`) mở danh sách [Shell nền](/vi/features/background-shells).

## Lệnh do ứng dụng tự chạy {#app-commands}

Các lệnh này không được gửi đến engine. Danh sách `/` hiện mỗi lệnh theo tên của engine trong phiên; tên của engine khác cũng dùng được (`/models` trong Claude, `/model` trong OpenCode).

| Lệnh | Tác dụng |
| --- | --- |
| `/model`, `/effort`, `/permissions` (OpenCode: `/models`, `/variants`) | Mở bộ chọn. Kèm giá trị (`/effort high`) thì áp dụng luôn; giá trị không khớp mục nào hoặc khớp nhiều mục thì mở bộ chọn. |
| `/plan` | Chuyển sang chế độ Kế hoạch. `/plan <text>` sau đó gửi phần văn bản. OpenCode lập kế hoạch bằng agent Plan (`/agents`). |
| `/usage`, `/context` | Mức dùng gói và đồng hồ ngữ cảnh. Trong OpenCode, `/usage` hiện đồng hồ ngữ cảnh. |
| `/rename`, `/export`, `/copy`, `/diff`, `/status` | Đổi tên (`/rename Tên mới`), xuất ra Markdown, sao chép, xem thay đổi, xem trạng thái phiên. |
| `/rewind` | Danh sách [tua lại](timeline#rewind). |
| `/fork` (hoặc `/branch`) | Phiên mới từ một tin nhắn. Claude tách nhánh cả cuộc trò chuyện. |
| `/config`, `/memory` | [Cài đặt engine và tệp chỉ dẫn](config-dialogs#claude-settings). |
| `/theme` (OpenCode: `/themes`), `/timeline`, `/thinking`, `/timestamps` | Cài đặt giao diện, dòng thời gian, hiện suy nghĩ và giờ. |

- Hộp của phiên mới chạy được `/model`, `/effort`, `/permissions`, `/plan`, `/usage`, `/config`, `/memory`, `/theme` và `/sessions`. Các lệnh còn lại cần một phiên.
- Lệnh chưa chạy được bị làm mờ; <kbd>Enter</kbd> hiện lý do và giữ nguyên văn bản.
- Lệnh có sẵn chỉ chạy trong terminal hoặc dùng để quản lý đăng nhập (ví dụ `/vim`, `/logout`) không được gửi. Lý do hiện ra và văn bản của bạn được giữ lại.
- Lệnh tùy chỉnh hoặc skill trùng tên với một lệnh ở trên (theo cách engine của phiên đặt tên) bị **che**: gõ một mình thì giao diện của ứng dụng mở ra. Với `/model`, `/effort`, `/permissions`, `/plan` và `/rename`, kể cả khi có tham số cũng vậy. Hãy đổi tên lệnh của bạn để chạy nó. Lệnh của bạn được ưu tiên hơn tên của engine khác (lệnh OpenCode `/branch` của bạn sẽ chạy; `/fork` vẫn mở giao diện của ứng dụng). Lệnh tùy chỉnh trùng tên với một lệnh không được hỗ trợ (`/vim` của riêng bạn) vẫn chạy.

## Tệp và ảnh {#files-and-images}

- Gõ `@` và một phần tên tệp để nhắc đến tệp. Trong phiên OpenCode, danh sách bắt đầu bằng các subagent (ví dụ `explore`); subagent được nhắc đến sẽ nhận việc ([Engine OpenCode](opencode)).
- Dán hoặc thả ảnh vào hộp, hoặc bấm **+** (**Thêm ảnh và tệp**). PNG, JPEG, GIF và WebP được gửi đến Claude dưới dạng ảnh.
- Các tệp khác được tải lên và thêm vào prompt dưới dạng đường dẫn.
- Tệp bạn đã sao chép trong Explorer hoặc Finder cũng dùng được: dán (<kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>⌘</kbd> <kbd>V</kbd> trên Mac) hoặc kéo thả vào hộp. Thư mục bị bỏ qua với thông báo "Không thể đính kèm thư mục; hãy nhắc đến thư mục bằng @." và các tệp khác vẫn được đính kèm.
- Văn bản dán lớn (hơn 800 ký tự hoặc hơn 2 dấu xuống dòng) hiện thành một khối `[Pasted text #1 +120 lines]` trong hộp và trong tin nhắn đã gửi. Bấm vào khối để đọc văn bản. Xóa nó như một ký tự (<kbd>Backspace</kbd>). Claude nhận toàn bộ văn bản. Nhiều lần dán được đánh số #1, #2…
- **Mở rộng** (nút mở rộng trên chip văn bản đã dán dưới hộp, "Mở rộng văn bản đã dán #1 vào ô nhập") thay khối bằng văn bản thuần để bạn chỉnh sửa. <kbd>Ctrl</kbd>+<kbd>Z</kbd> (**Hoàn tác**) đưa khối và chip trở lại. Nếu bạn sao chép token của khối rồi dán lại, bản sao được chèn dưới dạng văn bản thuần; bản đầu vẫn là khối.

## Bộ chọn dưới hộp {#pickers-under-the-box}

Chế độ quyền (xem [Quyền & chế độ](/vi/features/permissions)), model và mức effort suy nghĩ. Trên điện thoại chúng gộp thành một chip cài đặt.

## Cần biết {#good-to-know}

- Hàng định dạng phía trên hộp viết Markdown thuần. Các phím của nó nằm trên [trang phím tắt](/vi/reference/shortcuts#in-the-prompt-box).
- Những gì bạn gõ được lưu thành bản nháp trong trình duyệt này. Bản nháp còn sau khi tải lại. Ảnh không được lưu trong bản nháp.
- Vòng tròn cạnh nút gửi là đồng hồ ngữ cảnh. Xem [Mức dùng & ngữ cảnh](/vi/features/usage).
