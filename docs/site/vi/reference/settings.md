# Cài đặt

Mở **Cài đặt** bằng <kbd>Ctrl</kbd>+<kbd>,</kbd> (<kbd>⌘</kbd> <kbd>,</kbd> trên Mac) hoặc nút **Cài đặt** ở cuối thanh bên. Chọn một nhóm ở bên trái.

![Hộp thoại Cài đặt](/screenshots/settings.png)

11 nhóm nằm dưới bốn đề mục:

| Đề mục | Nhóm |
| --- | --- |
| Ứng dụng | Giao diện, Chung, Bố cục |
| Phiên | Phiên, Điều phối |
| Tích hợp | Engine, Jira, Tệp & Git |
| Hệ thống | Môi trường, Trình khởi chạy, Trợ giúp & chẩn đoán |

Phần lớn cài đặt của Ứng dụng chỉ **được lưu trong trình duyệt này**. Phiên, Điều phối, Engine, Jira, Tệp & Git, Môi trường, Trình khởi chạy, giám sát hiệu năng và thông báo máy tính được lưu trong daemon và áp dụng cho mọi trình duyệt. Các dòng hiếm khi đổi nằm trong khối **Nâng cao (n)** đang thu gọn ở cuối mục của chúng.

## Giao diện {#appearance}

| Cài đặt | Tùy chọn |
| --- | --- |
| Chủ đề | Default, Catppuccin, Tokyo Night, Solarized, Nord, Dracula, One, Neon. Đổi màu cùng lúc cho ứng dụng, trình soạn thảo, diff, terminal và đồ thị git. Dracula không có màu sáng: ở chế độ sáng nó hiện Default. Được lưu trong trình duyệt này. |
| Công tắc của chủ đề | Một chủ đề có thể có công tắc bật/tắt, hiện dưới danh sách chủ đề và chỉ cho chủ đề đang chọn (Neon: **Rain**, **Light rain**). Thay đổi áp dụng ngay và được lưu trong trình duyệt này theo từng chủ đề. |
| Tên và biểu tượng ứng dụng | Tên và biểu tượng riêng của bạn (emoji hoặc ảnh) cho thẻ trình duyệt và ứng dụng đã cài. **Thay đổi…** mở trình chỉnh sửa; tên trống nghĩa là "Claude UI". Lưu trong daemon: áp dụng cho mọi trình duyệt dùng Claude UI này. Thẻ trình duyệt đổi ngay. Ứng dụng đã cài nhận khi trình duyệt kiểm tra cập nhật lần tới (tối đa một ngày) hoặc sau khi cài lại. |
| Bong bóng Assistant | Hiện nút tròn [Assistant](../features/assistant) ở góc dưới bên phải (mặc định bật; chỉ áp dụng cho trình duyệt này). Phím tắt <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>A</kbd> vẫn dùng được khi nút bị ẩn. |

Nút chủ đề ở góc trên bên phải vẫn chuyển lần lượt Hệ thống, Sáng và Tối bên trong chủ đề.

## Chung {#general}

### Gửi {#sending}

| Cài đặt | Chức năng |
| --- | --- |
| Khi Claude đang làm việc, Enter | **Điều hướng lượt** (mặc định; <kbd>Alt</kbd>+<kbd>Enter</kbd> xếp hàng đợi) hoặc **xếp hàng tin nhắn** (<kbd>Alt</kbd>+<kbd>Enter</kbd> điều hướng). Tin nhắn trong hàng đợi chờ và bắt đầu lượt riêng khi Claude rảnh. Nút gửi đổi theo lựa chọn này. |

### Dòng thời gian {#timeline}

| Cài đặt | Chức năng |
| --- | --- |
| Chỉ tín hiệu | Gộp mỗi chuỗi lệnh gọi công cụ thành một dòng, như "4 lệnh gọi công cụ · Read 3 · Grep 1". Prompt của bạn, văn bản của Claude, lỗi và yêu cầu đang chờ vẫn hiện. Cũng có thể dùng <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>S</kbd>. |
| Hiện suy nghĩ | Hiện phần suy nghĩ của Claude và OpenCode thành một dòng **Thinking** gập lại, có xem trước một dòng và thời lượng. Mặc định tắt; chỉ áp dụng cho trình duyệt này. Xem [Đọc một phiên](../features/timeline#thinking). |

### Màn hình {#screen}

| Cài đặt | Chức năng |
| --- | --- |
| Giữ màn hình sáng | Giữ màn hình bật khi claude-ui đang mở. Xem [Giữ màn hình sáng](../features/keep-awake). |
| Chỉ khi có phiên đang chạy | Chỉ giữ khi có phiên đang chạy hoặc đang chờ bạn. |

### Thông báo {#notifications}

| Cài đặt | Chức năng |
| --- | --- |
| Thông báo trong ứng dụng | Một thẻ trong trang này khi phiên khác cần phản hồi hoặc hoàn tất. Bật mặc định. |
| Thông báo đẩy | Thông báo từ trình duyệt này, kể cả khi đã đóng trang. Cần HTTPS hoặc localhost. |
| Thông báo máy tính trên *máy của daemon* | Máy tính chạy daemon hiện thông báo hệ thống khi không có trình duyệt nào bật thông báo đẩy. Áp dụng cho mọi trình duyệt. |

Xem [Thông báo](../features/notifications).

### Bàn phím {#keyboard}

Mở hộp thoại [Phím tắt](shortcuts), nơi bạn có thể gán lại mọi phím tắt. **Hiện gợi ý phím tắt**: sau lần nhấn thứ 2, 5 và 10 vào một nút, một mẹo hiện phím tắt của nút đó hoặc đề nghị gán phím. Không áp dụng trên màn hình cảm ứng.

### Addon {#addons}

**Quản lý…** mở hộp thoại Addon, nơi cài, duyệt và cập nhật addon.

### Đề xuất {#recommendations}

| Cài đặt | Chức năng |
| --- | --- |
| Hiện đề xuất | Gợi ý một cài đặt hoặc tính năng đúng một lần, vào lúc nó có ích. Tối đa 5 mỗi ngày. Được lưu trong trình duyệt này. |

Hai trong số các đề xuất:

- **Nén nhanh:** phiên bạn đang xem đã dùng hơn 70 % cửa sổ ngữ cảnh và có nội dung. **Xem** mở menu phiên trong thanh bên với **Nén nhanh** được viền sáng. Nó không chạy lệnh.
- **Chạy trong terminal:** bạn sao chép một khối mã shell lần thứ 2. **Xem** viền sáng nút **Chạy trong terminal** của khối đó.

## Bố cục {#layout}

### Thanh bên {#sidebar}

| Cài đặt | Chức năng |
| --- | --- |
| Chỉ hiện phiên cần chú ý | Chỉ liệt kê phiên đang chạy, cần phản hồi, hoặc đã xong hay lỗi mà bạn chưa xem. Mọi dự án vẫn được liệt kê. Tìm kiếm vẫn tìm thấy tất cả. |
| Nhóm theo | **Worktree** nhóm các phiên của một dự án theo worktree. **Dự án** liệt kê chúng ngay dưới dự án, với trạng thái dạng văn bản. |

### Tab {#tabs}

| Cài đặt | Chức năng |
| --- | --- |
| Nhóm tab | Theo dự án, Theo worktree, hoặc Không |
| Tab gọn | Hiện mỗi nhóm thành một chip. Mở các tab của nhóm từ chip. Cần có nhóm tab. |
| Tự đóng tab rảnh sau | Tắt, 1 giờ hoặc 1 ngày. Không bao giờ đóng tab đã ghim, đang chạy hoặc chưa đọc, hay tab có bản nháp. Các phiên vẫn chạy. |
| Lắc chuột để tìm phiên đang hoạt động (trong **Nâng cao**) | Lắc nhanh chuột sang trái phải để cuộn tới tab đang hoạt động và viền sáng nó. Dòng phiên trong thanh bên được hiện ra như **Chọn phiên đang hoạt động** làm (các nhóm chứa nó mở ra, ô tìm kiếm được xóa) và viền sáng. Không áp dụng trên điện thoại. |

### Thay đổi {#changes}

| Cài đặt | Tùy chọn |
| --- | --- |
| Chế độ diff mặc định | Thay đổi của phiên, Chưa commit, So với nhánh |

Terminal là một tab như Tệp và Đồ thị git: chuyển nó bằng menu của tab. Xem [Khung và bố cục](../features/panes).

## Phiên {#sessions}

### Phiên mới {#new-sessions}

| Cài đặt | Chức năng |
| --- | --- |
| Nén nhanh khi cache nguội | Điều xảy ra khi bạn gửi prompt vào phiên đã nghỉ lâu hơn thời gian prompt cache còn hiệu lực (1 giờ với gói thuê bao, 5 phút với API key) và context trên 70 %. **Hỏi** (mặc định) hiện lựa chọn phía trên ô nhập: **Nén rồi gửi** hoặc **Gửi**. **Luôn luôn** nén tại chỗ rồi gửi, kèm toast. **Không bao giờ** gửi như cũ. |
| Chế độ quyền mặc định | [Chế độ quyền](../features/permissions) của phiên Claude mới khi Claude settings (`permissions.defaultMode`) không đặt. Mặc định: **Tự động**, chạy như Mặc định trên model không hỗ trợ chế độ tự động. Phiên OpenCode bắt đầu ở **Theo cấu hình OpenCode**. |

Lựa chọn Engine, model và effort gần nhất của một dự án do daemon giữ và dùng cho phiên mới kế tiếp của dự án ([Dự án](../features/projects#lua-chon-gan-nhat-cua-du-an)); không có dòng cài đặt cho nó.

### Tính năng {#features}

| Cài đặt | Chức năng |
| --- | --- |
| Hình minh họa trong trò chuyện | Claude có thể vẽ biểu đồ, sơ đồ và widget tương tác nhỏ trong câu trả lời ([chi tiết](../features/visualize)). Bật mặc định. Áp dụng cho phiên bắt đầu hoặc tiếp tục sau khi đổi; tắt: hình hiện dưới dạng mã. |
| Tiếp theo cho bạn | Sau mỗi lượt, Claude dự đoán prompt tiếp theo của bạn; các dòng đã xong trên Focus hiện nó dưới dạng chip. Tắt mặc định. Dùng thêm một yêu cầu nhỏ mỗi lượt, tái sử dụng bộ nhớ đệm prompt. |
| Cho agent tự fork | Agent có thể khởi động một subagent dạng fork, kế thừa cuộc trò chuyện và chỉ trả về kết quả. Bật mặc định. |
| Cho phiên dùng terminal đang mở | Agent có thể liệt kê và đọc các terminal của dự án và, sau khi bạn cho phép, chạy lệnh trong một terminal. Bật mặc định. |
| Cho agent chạy tác vụ nội tuyến | Agent có thể giao một tác vụ cỡ vừa cho model nhỏ và chỉ nhận kết quả. Bật mặc định. Tác vụ nội tuyến không giới hạn lượt trừ khi lệnh gọi đặt giới hạn. |
| Model Claude / Model OpenCode | Model của tác vụ nội tuyến theo từng engine. Claude mặc định `haiku`; OpenCode để trống = model nhỏ của OpenCode. |

### Mức dùng {#usage}

| Cài đặt | Chức năng |
| --- | --- |
| Tự động tiếp tục sau khi giới hạn mức dùng được đặt lại | Gửi "continue" tới phiên đã bị giới hạn gói chặn, khi giới hạn được đặt lại. |
| Vòng mức dùng hiển thị | Mức dùng cao nhất, Phiên (5 giờ) hoặc Hằng tuần. Được lưu trong trình duyệt này. |

## Điều phối {#orchestration}

Cho phép một phiên bắt đầu và điều khiển các phiên worker. Tắt mặc định.

| Cài đặt | Chức năng |
| --- | --- |
| Bật điều phối | Mọi phiên có thể khởi động và giám sát phiên worker; một worker có thể khởi động worker riêng, sâu tối đa hai cấp. |
| Số worker tối đa mỗi cây | Số worker mà cây của một coordinator gốc được chạy cùng lúc (1 đến 20, mặc định 4). |
| Đóng worker đã xong | Worker kết thúc lượt mà không còn gì đang chờ sẽ đóng tiến trình Claude của nó. |
| Chế độ worker | Chế độ quyền của worker mới khi coordinator không nêu. |
| Thông báo từ worker | Thông báo khi worker xong hoặc lỗi. |

Giới hạn cố định: một coordinator chạy tối đa 4 worker của riêng nó, worker lồng nhau sâu hai cấp, worker im lặng gây cảnh báo treo sau 55 phút, coordinator đang chờ nhận tin giữ ấm 55 phút sau lượt cuối, và daemon không giới hạn tổng số worker. Xem [Điều phối](../features/orchestration#settings).

## Engine {#engines}

### Tài khoản Claude {#claude-account}

Chọn tài khoản mà các tiến trình Claude CLI của daemon dùng. Danh sách gồm **Đăng nhập CLI** (đăng nhập của Claude CLI chính thức), các **tài khoản token** của bạn, và **Mặc định (môi trường daemon)** khi daemon khởi động với token Claude trong môi trường. Hàng được chọn là tài khoản đang dùng.

| Mục | Làm gì |
| --- | --- |
| Hàng tài khoản | Bấm để đổi tài khoản đang dùng. |
| **Đăng nhập…** | Chạy lệnh đăng nhập Claude CLI chính thức trong terminal của dự án đang mở. |
| **Kiểm tra** | Với tài khoản token: kiểm tra token có hoạt động không. Hiển thị "Token hoạt động" hoặc "Token bị từ chối: *lý do*". Kết quả không được lưu. |
| **Xóa** | Xóa một tài khoản token. |
| **Thêm tài khoản token** | **Tên** và **Token**, rồi **Thêm**. Tạo token bằng `claude setup-token`. Token lưu trên máy của daemon và không hiển thị lại (hàng ghi **Đã có token**). |

Với hai tài khoản trở lên bạn cũng có thể đổi từ đồng hồ gói (vòng mức dùng) hoặc bằng **Đổi tài khoản Claude…** trong [bảng lệnh](../features/palette). Khi môi trường daemon đặt nhà cung cấp đám mây (Bedrock, Vertex, Foundry), CLI dùng nhà cung cấp đó và tài khoản không có tác dụng.

### Cài đặt Claude Code {#claude-code-settings}

Cài đặt riêng của Claude Code, cũng mở bằng `/config` trong phiên Claude ([chi tiết](../features/config-dialogs#claude-settings)). Lưu cho cả CLI trong terminal; phiên mới dùng chúng. Khi cài đặt của dự án đang mở ghi đè một giá trị, ô điều khiển hiện giá trị của bạn và ghi rõ điều đó.

| Cài đặt | Tác dụng |
| --- | --- |
| Mô hình mặc định | Model mà Claude Code dùng khi bắt đầu. |
| Kiểu trả lời (dự án này) | Kiểu đầu ra (output style) của Claude Code, lưu theo từng dự án. Chỉ hiện khi đang mở một dự án. |
| Ngôn ngữ trả lời | Ngôn ngữ Claude dùng để trả lời. Xóa trống ô để bỏ cài đặt này. |
| Suy luận | Bật hoặc tắt suy nghĩ. |
| Tự động compact | Compact cuộc trò chuyện khi ngữ cảnh gần đầy. |
| Workflow | Bật hoặc tắt workflow. |
| Hướng dẫn về quy mô workflow | Claude Code nên tạo workflow lớn đến mức nào. |
| Khởi chạy workflow bằng từ khóa | Cho phép một từ khóa trong prompt khởi động workflow. |
| Gốc của worktree mới | Commit mà worktree mới của Claude Code bắt đầu từ đó. |

### Claude in Chrome {#claude-in-chrome}

| Cài đặt | Chức năng |
| --- | --- |
| Claude in Chrome | Phiên có thể dùng Chrome của bạn qua tiện ích Claude in Chrome, như `claude --chrome`. Tắt mặc định. Không bao giờ dùng cho worker của điều phối. |

### OpenCode {#opencode}

Cho [engine OpenCode](../features/opencode).

| Cài đặt | Chức năng |
| --- | --- |
| Đường dẫn file chạy OpenCode | Nơi tìm `opencode`. Để trống: `opencode` trong PATH (trên Windows `opencode.exe` hoặc `opencode.cmd`, các hệ khác thì `~/.opencode/bin/opencode`). Lưu khi bạn rời khỏi ô. |
| Trạng thái, **Kiểm tra lại** | Hiện phiên bản và OpenCode server có đang chạy không, hoặc "Not found", "Too old" (tối thiểu 1.18.0). |
| **Khởi động lại OpenCode** | Khởi động lại server. Bị từ chối khi có phiên OpenCode đang chạy. |
| **Nhà cung cấp** | Liệt kê các nhà cung cấp. **Kết nối** nhận API key, hoặc mở trang đăng nhập của nhà cung cấp trong trình duyệt. **Đăng xuất** xóa thông tin đăng nhập đã lưu. Nhà cung cấp đến từ biến môi trường hoặc cấu hình OpenCode hiện không có nút. **Hiện nhà cung cấp** khởi động server khi nó đang dừng. |
| Model phân loại của chế độ tự động | `provider/model` quyết định các yêu cầu cấp quyền trong [chế độ tự động](../features/permissions#tune-opencode-auto-mode). Để trống: model của chính phiên. |
| Quy tắc cho phép, Quy tắc chặn, Môi trường | Quy tắc riêng của bạn cho bộ phân loại, thêm vào quy tắc mặc định. Một lần chặn hiện "Custom rule" trên thẻ. Môi trường liệt kê host, bucket, registry và đích triển khai đáng tin cậy. **Thay thế quy tắc mặc định** dùng quy tắc của bạn thay cho quy tắc mặc định. |
| Không bao giờ quyết định, Chỉ quyết định | Tên quyền của OpenCode (`bash` trên OpenCode 1, `shell` trên OpenCode 2, `edit`, `webfetch`, ...). Tên trong **Không bao giờ quyết định** luôn hiện thẻ. Khi **Chỉ quyết định** không trống, mọi yêu cầu khác hiện thẻ. |
| Khi bộ phân loại không chắc | **Hỏi** (mặc định) hiện thẻ. **Chặn** từ chối lệnh gọi với `[Unsure]`, phù hợp khi chạy không có người trực. Lệnh gọi bộ phân loại bị lỗi hoặc chậm vẫn hiện thẻ. |
| Nhật ký quyết định chế độ tự động | Bật theo mặc định. Ghi mỗi quyết định của [chế độ tự động](../features/permissions#tune-opencode-auto-mode) trong phiên OpenCode và câu trả lời của bạn trên các thẻ của nó, cho `/auto-mode-eval` và `/auto-mode-improve`. Chỉ lưu trên máy này, trong thư mục `auto-mode-log` của thư mục cấu hình daemon. Có thể chứa lệnh và nội dung tệp từ các phiên của bạn. Tắt: không ghi thêm, các tệp cũ vẫn còn. |
| Giới hạn dung lượng nhật ký (MB) | Từ 1 đến 1000, mặc định 20. Quá giới hạn, nhật ký mở tệp mới và giữ tệp trước đó. |

### Codex (thử nghiệm) {#codex}

Cho [engine Codex](../features/codex). Engine này chưa từng được kiểm tra với tài khoản Codex thật.

| Cài đặt | Tác dụng |
| --- | --- |
| **Dùng Codex** | Bật engine ngay. Mặc định tắt. Khi tắt, các phiên Codex được ẩn và không có gì bị xóa. |
| Đường dẫn `codex` | Nơi tìm `codex` (0.179.0 trở lên). Để trống: `codex` trong PATH. |
| **Tài khoản** | Hiện đăng nhập của Codex, đăng nhập và đăng xuất ([Đăng nhập](../features/codex#sign-in)). claude-ui không giữ key hay thông tin đăng nhập. |

Model của [inline task](../features/inline-tasks) trong phiên Codex là **Model Codex** ở **Cài đặt › Phiên › Tính năng**; dự án có thể đặt riêng. Nó cũng áp dụng trên [side](../features/wsl-docker) biết cài đặt này.

Khi Codex đang bật, nó cũng là một **Engine viết nội dung commit** trong **Cài đặt › Tệp & Git**, với dòng riêng **Model Codex viết nội dung commit** (để trống: model mặc định của Codex). Xem [Engine viết nội dung commit](../features/git#commit-message-engine).

## Jira {#jira}

Một kết nối Jira cho tab **Ticket** của [Tạo worktree](../features/projects#create-a-worktree). Mẫu tên nhánh và Bộ lọc ticket nằm trong khối **Nâng cao** đang thu gọn ở cuối.

| Cài đặt | Chức năng |
| --- | --- |
| URL Jira | Cloud: `https://<site>.atlassian.net`. Data Center hoặc Server: địa chỉ https của Jira của bạn (http chỉ cho `localhost` và `127.0.0.1`). Đổi host sẽ xóa token đã lưu. |
| Email | Email tài khoản Atlassian của bạn. Chỉ cho Jira Cloud. |
| API token / Personal access token | Cloud: API token từ id.atlassian.com › Security › API tokens. Data Center hoặc Server: personal access token từ hồ sơ Jira của bạn. Chỉ lưu trên máy tính của daemon (`secrets.json`), không hiện lại: khi đó dòng này ghi **Đã đặt token**, kèm **Thay thế** và **Xóa**. |
| Mẫu tên nhánh (trong **Nâng cao**) | Cách một ticket đặt tên nhánh. Mặc định `{type}/{key}-{summary}`: `{type}` là `bugfix` cho Bug, `feature` cho Story, Task hoặc New Feature, còn lại để trống; `{key}` là mã ticket; `{summary}` là tiêu đề, đã rút gọn. |
| Bộ lọc ticket (JQL) (trong **Nâng cao**) | Các ticket mà tab Ticket liệt kê, ví dụ `project = ABC AND statusCategory != Done`. Văn bản nhập vào tìm bên trong bộ lọc; mã ticket hoặc URL ticket bỏ qua bộ lọc. Để trống: các ticket đang mở của bạn. |
| Kiểm tra kết nối | Hiện “Đã kết nối với tư cách *tên của bạn*” hoặc lỗi. |

## Tệp & Git {#files-git}

### Kho Git {#git-repositories}

Các cài đặt giống tiện ích mở rộng Git của VS Code, cùng tên và cùng giá trị. Chúng áp dụng cho mọi dự án và quyết định kho mã nào mà bộ chọn kho mã và dấu trong cây tệp tìm thấy. Kho mã được quét sâu một thư mục, liệt kê tối đa 10 submodule, và kho mã trong thư mục cha luôn được mở.

| Cài đặt | Chức năng |
| --- | --- |
| Tự động phát hiện kho mã | `true` (mặc định), `subFolders`, `openEditors` hoặc `false`. |
| Thư mục bỏ qua khi quét kho mã (trong **Nâng cao**) | Tên thư mục bị bỏ qua khi quét. Mặc định `node_modules`. |
| Quét kho mã (trong **Nâng cao**) | Các đường dẫn bổ sung để tìm, tính từ thư mục dự án. |
| Kho mã bị bỏ qua (trong **Nâng cao**) | Các kho mã cần loại trừ. |
| Phát hiện submodule (trong **Nâng cao**) | Tìm submodule. |
| Bỏ qua submodule (trong **Nâng cao**) | Bỏ qua thay đổi của submodule trong cây tệp. |

### Commit message {#commit-message}

| Cài đặt | Chức năng |
| --- | --- |
| Engine viết nội dung commit | `claude` (mặc định), `opencode` hoặc `codex` (khi Codex đang bật): engine nào viết nội dung commit ([Engine viết nội dung commit](../features/git#commit-message-engine)). Dự án có thể ghi đè. |
| Model viết nội dung commit (Claude) | Model Claude dùng. Mặc định `haiku`. Để trống: dùng mặc định. |
| Model viết nội dung commit (OpenCode) | Model OpenCode dùng, dạng `provider/model`. Cần cho engine `opencode`, và cho phương án dự phòng khi Claude chưa đăng nhập. |
| Chỉ dẫn viết nội dung commit | Điều Claude được yêu cầu khi viết nội dung commit cho các tệp đã chọn ([Thao tác Git](../features/git#commit-message-instruction)). Để trống: dùng chỉ dẫn có sẵn. |
| Giữ sẵn trình tạo nội dung commit | Giữ một tiến trình Claude sẵn sàng cho Tạo (khởi động nhanh hơn, tốn một tiến trình rảnh). Chỉ Claude. Tắt mặc định. |
| Chỉ dẫn viết nội dung commit cho *dự án* | Chỉ áp dụng cho dự án đó; ưu tiên hơn chỉ dẫn ở trên. Để trống: dùng chỉ dẫn ở trên. |

### Lịch sử cục bộ {#local-history}

| Cài đặt | Chức năng |
| --- | --- |
| Lưu lịch sử cục bộ | Bật theo mặc định. Giữ nội dung trước đó của tệp mỗi khi bạn lưu, Claude sửa hoặc một thao tác git thay thế nó, để so sánh và khôi phục từ Dòng thời gian trong [Tệp](../features/timeline#local-history-file-timeline). Tối đa 50 bản và 256 KB mỗi tệp, trong thư mục cấu hình của daemon. |
| Đường dẫn bị loại trừ | Mẫu glob của các tệp không bao giờ có lịch sử, so khớp trên đường dẫn tuyệt đối với dấu `/`. Ví dụ: `**/dist/**`. |

### Mở bằng ứng dụng {#open-in-app}

**Lệnh trình soạn thảo** và **Tên trong menu** thêm chương trình của riêng bạn vào menu tệp (**Mở bằng** *tên*). Dùng `{path}` cho tệp hoặc thư mục và `{root}` cho thư mục phiên. Chỉ trình duyệt trên máy của daemon mới đổi được; trình duyệt khác chỉ xem được. Xem [Tệp](../features/files#open-in-the-file-manager-an-editor-or-the-default-app).

## Môi trường {#sides}

Hiện khi có một bản phân phối WSL, container hoặc máy chủ SSH trong danh sách. Máy này luôn có trong danh sách, kèm nút bút chì để đặt [tên và biểu tượng](../features/projects#custom-names-and-icons). Với mỗi môi trường:

| Cài đặt | Chức năng |
| --- | --- |
| Khởi động cùng Claude UI | Khởi động môi trường cùng Claude UI, từ lần khởi động sau. Tắt cũng gỡ các dự án của môi trường khỏi thanh bên. |
| Tự động cập nhật | Cài bản dựng Claude UI mới từ bundle. Cần bật Khởi động cùng Claude UI. |
| Cập nhật | Hiện khi Claude UI trên máy chủ SSH cũ hơn bản của bạn: chạy `claude-ui update` ở đó. |

Hub do Claude UI khởi động trên một môi trường giữ chạy 30 phút khi không có Claude UI nào gắn vào, không có trình duyệt nào kết nối và không có lượt chạy nào; Hub do bạn khởi động ở đó không bao giờ kết thúc vì mốc này. Xem [WSL, Docker & SSH](../features/wsl-docker).

## Trình khởi chạy {#launcher}

Tùy chọn khởi động của claude-ui trên máy của daemon. Áp dụng từ lần khởi động sau; cờ dòng lệnh hoặc biến môi trường của lần đó được ưu tiên (xem [Tham số CLI](cli)).

| Cài đặt | Chức năng |
| --- | --- |
| Lối tắt khởi chạy | Thêm Claude UI vào Applications (macOS), menu ứng dụng (Linux) hoặc menu Start (Windows). Khi claude-ui đang chạy, nhấp mở nó trong ứng dụng (PWA) đã cài nếu có, nếu không thì trong trình duyệt; khi chưa chạy thì chạy nó trong cửa sổ terminal. Tương đương `claude-ui launcher install` / `uninstall` trong terminal. |
| Cổng | Cổng của giao diện web. Mặc định 4280. |
| Thư mục gốc | Các thư mục claude-ui được mở. Để trống: thư mục home. |
| Mở trình duyệt khi khởi động | Mở giao diện web trong ứng dụng (PWA) đã cài của máy này nếu có, nếu không thì trong trình duyệt của máy, khi khởi động. |
| Tailscale | Phục vụ trên tailnet và in liên kết https. |
| LAN | Nghe thêm trên mạng cục bộ, HTTP thường. Đọc cảnh báo trong hộp thoại. |
| Cho phép bỏ qua quyền | Cung cấp chế độ Bypass permissions. |
| Kiểm tra cập nhật | Kiểm tra npm có phiên bản mới khi khởi động. |
| Thông báo desktop trên máy này | Thông báo desktop khi không có trình duyệt nào bật push. |

## Trợ giúp & chẩn đoán {#help-diagnostics}

### Hướng dẫn {#guide}

**Tham quan có hướng dẫn:** chạy lại chuyến tham quan ngắn về dự án, tab, tệp, thay đổi, đồ thị git và terminal.

### Giới thiệu {#about}

Phiên bản của ứng dụng web và của daemon. Hãy ghi cả hai trong báo cáo lỗi.

### Hiệu năng {#performance}

| Cài đặt | Chức năng |
| --- | --- |
| Giám sát hiệu năng | Đo độ phản hồi trên máy tính của daemon. Chỉ có thời lượng và số đếm; không có gì rời khỏi máy tính. Bên dưới: kết quả, **Xóa** và **Xuất JSON**. |

### Nhật ký trình duyệt {#browser-logs}

**Lưu nhật ký trình duyệt**: lỗi, cảnh báo và thông báo của trình duyệt này, lưu trên thiết bị này 7 ngày (tối đa 5000 mục). Mã ghép nối được xóa; không gửi đi đâu cả.

## Không nằm trong Cài đặt {#not-in-settings}

- **Chế độ:** nút chủ đề ở góc trên bên phải chuyển lần lượt Hệ thống → Sáng → Tối, bên trong chủ đề màu bạn chọn ở Cài đặt › Giao diện.
- **Model, chế độ, effort:** theo từng phiên, trong [hộp prompt](../features/prompt-box).
- **Tùy chọn máy chủ** (cổng, thư mục gốc, truy cập từ xa): [cờ CLI](cli).
