# Phiên & tab

**Phiên** là một cuộc trò chuyện với Claude trong một thư mục. Phiên chạy trong daemon, nên chúng vẫn tiếp tục khi bạn đóng trình duyệt.

## Cách bắt đầu một phiên {#how-to-start-a-session}

1. Bấm **Phiên mới** (hoặc nhấn <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>).
2. Chọn dự án, model, chế độ và effort trong hộp prompt. Chip dự án mở một popup có ô tìm kiếm: gõ để lọc các dự án đã thêm theo tên, đường dẫn hoặc Side ("Không có dự án nào khớp" khi không có kết quả). **Mở dự án…**, **Dự án mới…** và **Sao chép kho mã…** nằm dưới danh sách (xem [Dự án](projects#new-project-and-clone)).
3. Gõ prompt và nhấn <kbd>Enter</kbd>.

Để bắt đầu trong một dự án cụ thể, dùng nút **+** trên dòng dự án đó trong thanh bên.

Trên màn hình rộng (từ 1024px trở lên), tab Phiên mới đã hiện bảng bên và bảng dưới của dự án, nên không có gì dịch chuyển khi bạn gửi tin nhắn đầu tiên. Tệp, Graph và Terminal hoạt động như trong một phiên, còn Thay đổi hiện "Chưa có thay đổi". Chọn dự án khác trong hộp prompt sẽ chuyển các bảng sang dự án đó.

![Tab Phiên mới với bảng Thay đổi và một terminal](/screenshots/new-session.png)

## Cách tìm một phiên {#how-to-find-a-session}

- Gõ vào **Tìm phiên** ở đầu thanh bên. Nó khớp với tiêu đề, dự án và nhánh.
- Gõ `@` để lọc: project, side, branch, engine, status. Chọn bộ lọc rồi chọn giá trị; giá trị thành chip. Các bộ lọc khác nhau kết hợp bằng AND, các giá trị của cùng một bộ lọc bằng OR. Gõ `@project=my-app` vẫn dùng được.
- Để tìm trong nội dung tin nhắn, mở [bảng lệnh](/vi/features/palette) (<kbd>Ctrl</kbd>+<kbd>K</kbd>) và gõ.
- Gõ `/resume` trong hộp prompt để tìm các phiên của dự án hiện tại; nó điền chip project.

## Menu phiên {#session-menu}

Rê chuột lên dòng phiên và bấm `⋯`:

| Mục | Tác dụng |
| --- | --- |
| Đổi tên | Đổi tiêu đề. |
| Lưu trữ / Bỏ lưu trữ | Ẩn phiên khỏi danh sách mà không xóa. |
| Nén nhanh | Cô đọng phiên thành một phiên mới ([Nén nhanh](#quick-compact)). Tắt cho đến khi phiên có nội dung. |
| Tiếp tục trên Side… | Chuyển công việc sang một phiên mới trên Side khác ([Tiếp tục trên Side](#continue-on-side)). Được liệt kê khi có nhiều hơn một Side; tắt khi một lượt đang chạy. |
| Sao chép ID phiên | Sao chép ID. |
| Đóng tab | Đóng tab của phiên, khi tab đang mở. |
| Xóa… | Xóa vĩnh viễn phiên và lịch sử của nó (có hỏi trước). |

Cùng menu này mở bằng bấm chuột phải. Xem [Menu ngữ cảnh](/vi/features/context-menus).

## Nén nhanh {#quick-compact}

Thu gọn một phiên dài mà không nhờ model viết lại (`/compact` của Engine làm việc đó). Dùng được với Claude Code, OpenCode 1 và OpenCode 2. Claude Code và OpenCode 1 nén phiên tại chỗ: phiên giữ ID, nên worker và báo cáo nền vẫn tiếp tục đến. OpenCode 2 tạo phiên mới. OpenCode 1 cũng vậy khi cơ sở dữ liệu của nó không khớp; toast khi đó mở đầu bằng "Không thể nén tại chỗ" và lý do. Chọn **Nén nhanh** trong menu phiên, hoặc gõ riêng `/quick-compact` trong ô nhập (không bao giờ gửi đến Engine).

- Claude Code và OpenCode 1: thẻ **Đã nén tại chỗ** hiện trong cùng cuộc trò chuyện, và tin nhắn kế tiếp chỉ thấy bản tóm tắt và những gì sau nó. Tin nhắn bạn gửi trong lúc đó chờ và được gửi khi xong. Bị từ chối khi một Claude Code trong terminal đang mở phiên.
- OpenCode 2 (và OpenCode 1 khi không nén tại chỗ được): phiên mới mở ngay, cùng Engine, thư mục, model, effort và chế độ quyền. Phiên gốc được lưu trữ và tab của nó nhường chỗ cho phiên mới (Bỏ lưu trữ trong thanh bên đưa nó trở lại). Nếu một tác vụ nền của phiên gốc còn chạy, phiên gốc vẫn mở cạnh phiên mới và được lưu trữ khi tác vụ kết thúc. Gửi tin nhắn ở phiên gốc trước đó sẽ hủy việc lưu trữ.
- **Bản tóm tắt (digest)** hiện thành thẻ gập có kích thước (số token ước tính); ở phiên mới nó liên kết về phiên gốc. **Xem bản tóm tắt** mở thẻ ra.
- Bản tóm tắt giữ văn bản của người dùng và trợ lý, và một dòng cho mỗi lần gọi công cụ cùng input. Kết quả công cụ và input dài được lưu thành tệp để phiên đọc; dòng đó ghi tên tệp. Phần gần nhất giữ nguyên văn.
- Digest giới hạn ở 30 % cửa sổ ngữ cảnh của model. Vượt giới hạn, các dòng công cụ cũ gộp thành số đếm; vẫn vượt thì một model nhỏ chỉ cô đọng phần cũ nhất (thẻ ghi **phần cũ nhất đã được tóm tắt**). Dưới giới hạn thì không model nào chạy.
- Ở phiên mới, worker của phiên chuyển sang đó và báo cáo ở đó. Khi một lượt đang chạy, mục bị tắt ("Lượt đang chạy"). Tại chỗ (Claude Code, OpenCode 1), một tác vụ nền đang chạy cũng tắt nó ("Tác vụ nền đang chạy"). Với phiên mới, một hộp thoại hỏi trước: tác vụ tiếp tục chạy ở phiên cũ và báo cáo ở đó; phiên cũ mở cạnh phiên mới và được lưu trữ khi tác vụ kết thúc.
- Toast tiến trình hiện khi digest đang được tạo và kết thúc cùng lúc với tác vụ, cả với dự án nằm trong đường dẫn thư mục sâu. Khi lỗi, hiện **Nén nhanh thất bại** kèm lý do, và không để lại phiên tạo dở.

**Khi cache nguội.** Prompt gửi vào phiên đã nghỉ quá thời gian prompt cache (1 giờ với gói thuê bao, 5 phút với API key) sẽ ghi lại toàn bộ context vào cache. Khi context cũng trên 70 %, phiên đang rảnh và chưa được nén kể từ prompt trước của bạn, ô nhập có thể nén tại chỗ trước (Claude Code, và OpenCode 1 với model Anthropic). Với cài đặt **Nén nhanh khi cache nguội** ở **Hỏi**, một lựa chọn hiện phía trên ô: "Cache đã hết hạn. Nén nhanh trước?" với **Nén rồi gửi** và **Gửi** (Esc là Gửi). Chọn **Không hỏi lại** để biến lựa chọn thành cài đặt. Nếu việc nén bận hoặc lỗi, prompt vẫn được gửi và toast nêu lý do.

## Tiếp tục trên Side {#continue-on-side}

Chuyển công việc của một phiên sang một phiên mới trên Side khác (một distro WSL, một container Docker, một máy chủ SSH), trên cùng nhánh. Chọn **Tiếp tục trên Side…** trong menu phiên. Hộp thoại có bốn bước:

1. **Đích**: chọn một Side đã sẵn sàng. Claude UI tìm đúng dự án đó trên Side theo kho mã của nó (nếu không thì theo Nhãn). Nếu không có, nó đề nghị clone kho mã vào thư mục bạn chọn.
2. **Bàn giao**: agent viết một bản bàn giao (mục tiêu, việc đã xong, việc còn lại, các quyết định, câu hỏi còn mở, tệp, cách kiểm chứng). Đọc, sửa hoặc viết lại bản đó.
3. **Tài liệu**: các tệp chưa commit của bạn được commit và nhánh được push để Side kia lấy được. Không có gì được commit hay push cho đến khi bạn bấm **Commit và push** (luôn cần bấm; chế độ Bỏ qua quyền chỉ đổi phần chữ); hộp thoại hiển thị đúng lệnh sẽ chạy.
4. **Bắt đầu**: nhánh được checkout trên Side (một worktree mới khi checkout chính đang bận hoặc có thay đổi), một phiên khởi động ở đó, các tệp mà bản bàn giao nêu tên được sao chép, và bản bàn giao được gửi làm tin nhắn đầu tiên.

Hai phiên liên kết với nhau: phiên mới bắt đầu bằng thẻ **Tiếp tục từ …**, phiên cũ hiện **Đã tiếp tục trên …** tại chỗ bàn giao. Phiên cũ vẫn chạy; không có gì trong đó bị dừng hay đóng.

## Tab {#tabs}

Bấm chuột phải vào tab để có **Đóng các tab khác**, **Ghim tab**, **Hiện trong thanh bên** và nhiều mục khác: [Menu ngữ cảnh](/vi/features/context-menus). Để hiện hai phiên cùng lúc, xem [Chia màn hình](/vi/features/split-view). Để đóng nhiều tab theo quy tắc, xem [Dọn dẹp](/vi/features/clean-up).

Mỗi phiên đang mở là một tab ở phía trên. Các tab được nhóm theo dự án, như nhóm tab của Chrome. Một kho mở trên nhiều Side là một nhóm, không phải mỗi Side một nhóm, khi **Gộp các phía của một kho** đang bật (xem [Nhóm kho gộp](projects#merged-repository-group)). Trong nhóm đó, huy hiệu Side thay biểu tượng của mỗi tab: dấu đang chạy hoặc cần phản hồi vẫn nằm trước huy hiệu, chấm chưa đọc nằm trên huy hiệu. Tooltip của tab nêu Side và Engine.

![Tab nhóm theo dự án: nhóm demo-shop đang mở, nhóm demo-api thu gọn thành chip](/screenshots/sessions.png)

| Để | Làm |
| --- | --- |
| Chuyển tab | Bấm vào tab, hoặc <kbd>Alt</kbd>+<kbd>1</kbd>…<kbd>8</kbd> (<kbd>⌃</kbd> <kbd>1</kbd>…<kbd>8</kbd> trên Mac). <kbd>Alt</kbd>+<kbd>9</kbd> chuyển đến tab cuối. |
| Đóng tab | Nút **×** của tab, hoặc <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>W</kbd> |
| Đóng cả nhóm | Bấm chuột giữa vào chip nhóm, hoặc bấm chuột phải vào chip › **Đóng nhóm** |
| Sắp xếp lại | Kéo tab hoặc chip nhóm |

Khi bật **Tab gọn**, mỗi nhóm chỉ hiện chip của nó: rê chuột hoặc bấm vào chip để chọn một tab của nhóm, và bấm chuột phải vào chip để dùng các thao tác nhóm ([Menu ngữ cảnh](/vi/features/context-menus#group-chips)).

Thêm phím tab khác (mở lại tab đã đóng, đóng nhóm): [Phím tắt](/vi/reference/shortcuts).

Trên điện thoại, chạm vào bộ chuyển tab để xem mọi tab. Vuốt một dòng sang trái để đóng. Vuốt lên hoặc xuống trên bộ chuyển để đến tab trước hoặc sau: tên tab đi theo ngón tay của bạn và dừng ở tab kế tiếp, hoặc bật trở lại.

## Cần biết {#good-to-know}

- Phiên có tệp transcript bị xóa bên ngoài claude-ui sẽ rời khỏi danh sách và tab của nó đóng, như sau **Xóa…**.
- `/clear` (hoặc `/reset`, `/new`) bắt đầu một phiên mới trong cùng tab và giữ lại những gì bạn đã gõ.
- **Đóng khi rảnh:** phiên không có tab nào hiển thị sẽ đóng tiến trình Claude sau 10 phút rảnh. Phiên vẫn nằm trong danh sách. Prompt tiếp theo sẽ tiếp tục nó. Đổi thời gian bằng [`CLAUDE_UI_IDLE_CLOSE_MINUTES`](/vi/reference/cli#environment-variables).
- Đổi cách nhóm tab (theo dự án, theo worktree, hoặc không nhóm) và bật **Tab gọn** trong [Cài đặt › Bố cục › Tab](/vi/reference/settings#tabs).
- Nhóm thanh bên **Worktree** và **Dự án** (cũng có trong menu tùy chọn thanh bên), và "Chỉ hiện phiên cần chú ý", nằm trong [Cài đặt › Bố cục › Thanh bên](/vi/reference/settings#sidebar).
