# Cờ CLI

```sh
claude-ui [options]
claude-ui update     # install the latest version; the next start runs it
claude-ui <command>  # ask the running daemon (below)
```

Ví dụ:

```sh
claude-ui --port 5000 --roots ~/projects:~/oss
```

## Lệnh {#commands}

Các lệnh này giao tiếp với daemon đang chạy trên máy tính này. Chúng không bao giờ khởi động daemon và không bao giờ tạo tệp token.

| Lệnh | Chức năng |
| --- | --- |
| `status` | Daemon có chạy không, phiên bản, cổng, số phiên theo trạng thái |
| `open [sessionId\|path] [--print]` | Mở claude-ui trong ứng dụng đã cài, nếu không thì trong trình duyệt. `--print` in liên kết thay vì mở. Khi không có đối số, liên kết chứa token ghép nối. Session id cho liên kết thường dành cho trình duyệt đã được ghép nối. Tệp tồn tại sẽ mở trong giao diện đang chạy dưới dạng tab tệp; tệp nằm ngoài `--roots` sẽ hỏi trong trình duyệt để mở chỉ đọc. Thư mục tồn tại sẽ yêu cầu giao diện thêm nó làm dự án (thư mục đã là dự án thì mở nó); thư mục nằm ngoài `--roots` bị từ chối. Đối số trông như đường dẫn (tuyệt đối, chứa `/`, bắt đầu bằng `.` hoặc `~`) mà không tồn tại thì thoát với mã 2; mọi đối số khác được coi là session id |
| `sessions` (`ls`) | Liệt kê phiên. `--project <dir>`, `--state <idle\|running\|needs_input\|error\|closed>`, `--archived` (hiện cả phiên đã lưu trữ) |
| `projects` | Liệt kê dự án |
| `workers` | Liệt kê worker điều phối theo coordinator |
| `addon dev <path>` | Cài thư mục cục bộ làm addon ở chế độ Dev (daemon theo dõi thư mục, tải lại CSS và frame sau mỗi lần sửa). Addon không có capability được bật ngay; addon có capability chờ bạn duyệt trong Cài đặt › Chung › Addon. Chạy lại trên cùng thư mục sẽ dùng lại bản đã cài. Lệnh in URL trang xem trước (`preview: http://127.0.0.1:<port>/#/addon-preview`, không có token). `--json` in name, state, preview và lint |

Tùy chọn của mọi lệnh: `--json` (cho máy đọc; có thể được thêm trường), `--port <n>` (mặc định: cổng của daemon đang chạy lấy từ `daemon.json`, nếu không thì `PORT`, nếu không thì `4280`), `--token-file <path>` (mặc định: `CLAUDE_UI_TOKEN_FILE`, nếu không thì `token` trong thư mục cấu hình).

Mã thoát: `0` thành công, `1` daemon từ chối (ví dụ session id không tồn tại), `2` dùng sai, `3` daemon không chạy hoặc thiếu token hoặc token bị từ chối. Chỉ `open --print` ghi token ra terminal.

Sau `claude-ui update`, lệnh `claude-ui` toàn cục vẫn là bản cũ: chạy `npm i -g claude-code-ui` để có launcher mới. Launcher cũ coi một lệnh thất bại trong vòng 10 giây (ví dụ `status` khi không có daemon chạy, hoặc `launcher install` bị lỗi) là bản mới bị lỗi.

### Lối tắt khởi chạy {#launcher-shortcut}

Các lệnh này chạy được khi không có daemon.

| Lệnh | Chức năng |
| --- | --- |
| `launcher install` | Thêm Claude UI vào menu Start (Windows), Applications (macOS) hoặc menu ứng dụng (Linux). Giống bật Cài đặt › Trình khởi chạy › Lối tắt khởi chạy |
| `launcher uninstall` | Gỡ lối tắt. Mục trùng tên do claude-ui không tạo sẽ không bao giờ bị thay hoặc xóa |
| `launcher status` | Đã cài hay chưa, và ở đâu |

`--json` in `{"installed", "path"}`. Mã thoát: `0` thành công, `1` thất bại (thông báo trên stderr; cũng khi hệ thống không được hỗ trợ), `2` dùng sai.

Chưa có: `new`, `send`, `tail`, `interrupt`, `doctor`, `logs`, `stop` (tên được giữ chỗ). Không thể truy cập daemon trên Windows từ WSL; hãy chạy `claude-ui` trong PowerShell.

## Cờ {#flags}

| Cờ | Biến môi trường | Mặc định | Chức năng |
| --- | --- | --- | --- |
| `--port <n>` | `PORT` | `4280` | Cổng lắng nghe |
| `--roots <paths>` | `CLAUDE_UI_ROOTS` | thư mục home của bạn | Các thư mục mà phiên, tệp và terminal được dùng. Phân tách như `PATH`: `:` (Windows: `;`) |
| `--tailscale` | `CLAUDE_UI_TAILSCALE=1` | tắt | Phục vụ trên tailnet của bạn bằng `tailscale serve` và in liên kết HTTPS. Xem [Điện thoại và truy cập từ xa](../features/remote-access) |
| `--hostname <name>` | `CLAUDE_UI_HOSTNAME` | | Tên HTTPS của proxy riêng của bạn đặt trước daemon. Không dùng chung với `--tailscale` |
| `--lan` | `CLAUDE_UI_LAN=1` | tắt | Lắng nghe thêm trên mạng cục bộ, HTTP thuần |
| `--allow-bypass` | `CLAUDE_UI_ALLOW_BYPASS=1` | tắt | Cung cấp chế độ “Bỏ qua quyền” |
| `--no-update-check` | `CLAUDE_UI_UPDATE_CHECK=0` | có kiểm tra | Không kiểm tra npm để tìm phiên bản mới |
| `--no-os-notify` | `CLAUDE_UI_OS_NOTIFY=0` | bật | Không hiện thông báo màn hình nền trên máy tính này |
| `--no-open` | `CLAUDE_UI_OPEN=0` | mở | Không mở giao diện web trong trình duyệt của máy tính này khi khởi động. Không bao giờ mở sau khi khởi động lại do cập nhật, qua SSH, hoặc trên Linux không có màn hình |
| `-v`, `--version` | | | In phiên bản |
| `-h`, `--help` | | | In trợ giúp |

Cờ được ưu tiên hơn biến môi trường tương ứng. Cả hai đều được ưu tiên hơn các tùy chọn lưu trong Cài đặt › Trình khởi chạy (cổng, thư mục gốc, Tailscale, LAN, bypass, kiểm tra cập nhật, thông báo desktop, mở trình duyệt), áp dụng từ lần khởi động sau. Cài đặt › Trình khởi chạy (hoặc `claude-ui launcher install`) cũng thêm lối tắt vào Applications (macOS), menu ứng dụng (Linux) hoặc menu Start (Windows): nhấp để mở claude-ui trong ứng dụng đã cài (hoặc trình duyệt) khi nó đang chạy, nếu không thì chạy nó trong terminal.

## Biến môi trường {#environment-variables}

Chỉ có dưới dạng biến môi trường:

| Biến | Mặc định | Chức năng |
| --- | --- | --- |
| `CLAUDE_UI_IDLE_CLOSE_MINUTES` | `10` | Đóng tiến trình Claude của phiên rảnh mà không tab nào hiển thị sau số phút này. `0` = không bao giờ. Prompt tiếp theo sẽ tiếp tục phiên. |
| `CLAUDE_UI_UPDATE_REGISTRY` | npm | Bản sao registry npm dùng cho cập nhật. Phải là `https://` (`http://` thuần chỉ trên localhost). |
| `CLAUDE_UI_CLAUDE_BIN` | bản đi kèm | Đường dẫn tới một binary Claude Code khác. |

## Tệp {#files}

**Thư mục cấu hình** chứa dữ liệu riêng của daemon:

| Hệ điều hành | Thư mục cấu hình |
| --- | --- |
| Linux, macOS | `$XDG_CONFIG_HOME/claude-ui`, nếu không thì `~/.config/claude-ui` |
| Windows | `%APPDATA%\claude-ui` (hoặc `~/.config/claude-ui` nếu thư mục đó đã tồn tại hoặc `XDG_CONFIG_HOME` được đặt) |

| Tệp | Chứa |
| --- | --- |
| `daemon.json` | Cổng, pid, phiên bản và thời điểm khởi động của daemon đang chạy (không có token). Bị xóa khi daemon thoát |
| `token` | Token ghép nối. Xóa nó rồi khởi động lại để hủy ghép nối mọi trình duyệt. |
| `projects.json` | Danh sách dự án của bạn |
| `sessions.json` | Model, chế độ, effort và liên kết worker của mỗi phiên |
| `settings.json` | Cài đặt toàn ứng dụng (xem [Cài đặt](settings)) |
| `vapid.json`, `push-subscriptions.json` | Khóa thông báo đẩy và các trình duyệt đã đăng ký |
| `sides.json`, `side-pack/` | Các môi trường WSL và Docker |
| `versions/` | Các bản cập nhật đã cài |

Bản thân lịch sử phiên không nằm ở đây. Nó nằm trong transcript của chính Claude Code tại `~/.claude/projects/`.
