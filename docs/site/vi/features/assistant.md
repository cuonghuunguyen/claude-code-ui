# Assistant {#assistant}

**Assistant** là một phiên có sẵn, thao tác claude-ui thay bạn: xem các dự án và phiên của bạn, khởi động và điều khiển các phiên khác, theo dõi chúng và báo khi một phiên xong hoặc cần bạn, và đổi cài đặt. Nó không phải dự án và không phải [coordinator](orchestration). Nó **không có quyền truy cập dự án nào cho đến khi bạn duyệt**.

![Assistant mở đè lên một phiên từ nút tròn, trả lời phiên nào đang làm việc](/screenshots/assistant.png)

## Cách dùng {#how-to-use}

1. Bấm **+** ở nhóm **Trợ lý** (Assistant) được ghim trên thanh bên, dưới Focus. Hoặc bấm nút tròn Assistant ở góc dưới bên phải trang (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>, trên macOS <kbd>Cmd</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd>) để mở nó đè lên trang hiện tại. Trên điện thoại, dùng nút Assistant trong ngăn kéo.
2. Chọn engine và model trong bản nháp mới như ở phiên mới: Claude hoặc OpenCode.
3. Hỏi bằng lời thường, ví dụ: "Phiên nào đang chờ tôi?", "Bắt đầu một phiên trong *dự án* sửa test đang lỗi và báo tôi khi xong", "Bật thông báo ở đâu?", "Mỗi ngày làm việc lúc 9 giờ, phân loại các issue mới trong *dự án*".
4. Khi Assistant cần một dự án chưa có quyền, một thẻ hỏi bạn **Cho phép** hoặc **Từ chối**.

## Quyền truy cập {#access}

- Mỗi dự án có **Quyền của Trợ lý** trong Cài đặt dự án: bật hoặc tắt. Mặc định tắt. Dự án không có quyền chỉ được nêu tên; phiên, tệp, log và cài đặt của nó vẫn bị ẩn với Assistant.
- Quyền áp dụng cho thư mục bên trong dự án và các worktree của nó. Dự án lồng bên trong không nhận quyền của dự án cha.
- Với OpenCode, quyền tính theo từng nhà cung cấp: phiên trên một nhà cung cấp không cấp quyền cho nhà cung cấp khác.
- Assistant có thể xin quyền cho nhiều dự án trong một thẻ. Dự án của một [môi trường](wsl-docker) (side) đã kết nối được liệt kê kèm side; thẻ nêu tên side.
- Khi bạn đã cấp quyền cho một dự án của side, Assistant đọc được các phiên và thay đổi git của dự án đó. Side cần cùng phiên bản Claude UI.
- Assistant chỉ đọc được thay đổi git khi mọi dự án bạn đã thêm trong repository đó đều có quyền: git hiển thị toàn bộ repository.
- Assistant không tự đổi quyền truy cập và không đọc được token hay bí mật. Nó không nới lỏng được chế độ Auto của OpenCode, tùy chọn launcher hay chế độ quyền bypass.

## Nó làm được gì {#what-it-can-do}

| Lĩnh vực | Ví dụ |
| --- | --- |
| Xem | Liệt kê dự án và phiên, đọc bản ghi, tìm trong bản ghi, git status và diff, mức dùng |
| Điều khiển | Bắt đầu, gửi tới, ngắt, đóng, cấu hình, fork, tua lại, đổi tên, lưu trữ và xóa phiên của dự án có quyền. Gửi tới nhiều phiên cùng lúc hiện một thẻ với một hàng cho mỗi phiên; bỏ chọn hàng bạn không muốn |
| Lịch chạy | Tạo, đổi, tạm dừng, chạy và xóa tác vụ định kỳ của dự án có quyền, hoặc tác vụ chạy trong chính Trợ lý cho [nhiều dự án](scheduled-tasks#work-across-several-projects), và cho biết các lần chạy đã làm gì. Mỗi thay đổi sẽ xin phép bạn và hiện dự án, lịch, chế độ quyền và toàn bộ prompt. Với tác vụ tiếp tục một phiên có sẵn, nó chỉ đổi được tên và thời gian. Cũng làm được với dự án trên máy WSL, Docker và SSH đang kết nối có bật quyền truy cập cho Trợ lý; khi đó thẻ ghi tên máy |
| Theo dõi | Được đánh thức khi phiên được theo dõi xong, hỏi, cần quyền hoặc lỗi. Phiên do Assistant bắt đầu được theo dõi theo mặc định |
| Cài đặt | Đọc và đổi cài đặt, cài đặt dự án, dự án, worktree và side. Một thay đổi sẽ xin phép bạn |
| Mod, MCP, skill | Liệt kê, cài, bật hoặc tắt (phạm vi người dùng) |
| Trợ giúp | Đọc các tài liệu này, mở một nhóm Cài đặt hoặc một phiên cho bạn (`ui_open`), kiểm tra thiết lập (Claude CLI, đăng nhập, dự án đầu tiên, OpenCode, side) |
| Gỡ lỗi | Đọc log daemon, kiểm tra tình trạng, soạn issue GitHub thành một liên kết điền sẵn. Bản nháp đã xóa bí mật, email, IP và đường dẫn thư mục home, và không gửi gì cả |

## Phiên nó bắt đầu hoặc theo dõi {#sessions-it-started-or-watches}

- Prompt do Assistant gửi hiện chú thích **từ Trợ lý**. Hàng trên thanh bên có biểu tượng robot và phần đầu phiên có chip **Trợ lý**.
- Assistant không bao giờ trả lời câu hỏi, duyệt kế hoạch hay yêu cầu quyền của một phiên. Các yêu cầu đó hiện trong cuộc trò chuyện Assistant, ở thanh **Đang chờ bạn trong các phiên được theo dõi**, và bạn trả lời ở đó hoặc trong phiên.
- Phần đầu Assistant hiện **Đang theo dõi N**. Mở nó để xem các phiên được theo dõi và bấm **Bỏ theo dõi**, hoặc **Bỏ theo dõi tất cả**. Trên phiên được theo dõi, chip **Theo dõi** ở phần đầu và mục menu **Dừng Trợ lý theo dõi** làm điều tương tự.

## Phiên Codex {#codex}

Khi [Codex](codex) (thử nghiệm) đang bật, Assistant khởi động và điều khiển được phiên Codex, và bước kiểm tra thiết lập của nó báo khi Codex chưa cài, quá cũ hoặc chưa đăng nhập. Bản thân Assistant chỉ chạy trên Claude hoặc OpenCode.

## Cần biết {#good-to-know}

- Assistant có thư mục riêng trong [thư mục cấu hình](../reference/cli#files) và chỉ đọc cài đặt, skill, plugin và máy chủ MCP cấp người dùng của Claude, không đọc `CLAUDE.md` của dự án.
- Nó ghi chú giữa các lượt (`notes_write`) để cuộc trò chuyện dài không lạc hướng.
- Ẩn nút Assistant trong **Cài đặt › Giao diện › Bong bóng Trợ lý**. Nút không hiện trong cửa sổ nổi hoặc trên màn hình hẹp hơn 640 px (dùng nút trong ngăn kéo).
- `/clear` dùng được trong lớp phủ như trong tab: lớp phủ chuyển sang phiên mới. Cuộc trò chuyện mới bắt đầu một phiên Assistant mới ngay trong lớp phủ. `/btw` không dùng được ở đó.
- Với OpenCode, các công cụ mod, máy chủ MCP và skill đổi cài đặt của Claude Code, không phải của OpenCode.
