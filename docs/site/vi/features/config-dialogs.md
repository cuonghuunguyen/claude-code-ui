# MCP, skill & plugin {#mcp-skills-plugins}

Ba hộp thoại quản lý máy chủ MCP, skill và plugin của Claude Code, giống như tiện ích mở rộng VS Code. Thay đổi được lưu vào các tệp cấu hình riêng của Claude Code, nên CLI `claude` cũng thấy chúng. Addon, thứ thay đổi chính claude-ui, có hộp thoại riêng: xem [Addon](addons).

## Cách mở {#how-to-open-them}

| Hộp thoại | Nhập trong ô prompt | Hoặc trong [bảng lệnh](palette) |
| --- | --- | --- |
| **Máy chủ MCP** | `/mcp` | Máy chủ MCP |
| **Lệnh slash** (skill) | `/skills` hoặc `/help` | Lệnh slash |
| **Quản lý plugin** | `/plugins`, `/plugin` hoặc `/marketplace` | Quản lý plugin |

## Máy chủ MCP {#mcp-servers}

- Xem từng máy chủ và trạng thái của nó. Mở một máy chủ để xem các công cụ của nó.
- Bật hoặc tắt máy chủ, kết nối lại, đăng nhập vào máy chủ, hoặc gỡ nó.
- **Thêm máy chủ MCP:** đặt tên, chọn **Giao thức** (stdio, SSE hoặc HTTP) và **Phạm vi**, rồi bấm **Thêm máy chủ**.
- Phiên OpenCode: hộp thoại còn có phạm vi **Người dùng**, cấu hình OpenCode toàn cục. Xem [Engine OpenCode](opencode).
- Nếu máy chủ cần đăng nhập qua trình duyệt, hãy hoàn tất đăng nhập: hộp thoại tự cập nhật, kể cả từ máy khác khi claude-ui được mở qua HTTPS (ví dụ Tailscale). Khi hộp thoại yêu cầu địa chỉ, hãy dán địa chỉ mà trình duyệt dừng lại. **Dán địa chỉ thay thế** chuyển sang cách dán tay này.

## Lệnh slash {#slash-commands}

Liệt kê mọi lệnh và skill. Mỗi skill có một **trạng thái**:

| Trạng thái | Claude thấy | Bạn chạy được |
| --- | --- | --- |
| Bật | Tên và mô tả | Có |
| Chỉ tên | Chỉ tên | Có |
| Chỉ người dùng | Không | Có |
| Tắt | Không | Không |

## Plugin {#plugins}

- Tab **Plugin**: các plugin đã cài và có sẵn. Cài đặt, bật hoặc tắt, **Cập nhật plugin**, **Gỡ cài đặt**.
- Tab **Chợ plugin**: thêm hoặc gỡ danh mục plugin, hoặc làm mới một danh mục.

## Cài đặt Claude Code và tệp chỉ dẫn {#claude-settings}

`/config` mở **Cài đặt > Engine** tại engine của phiên. Với Claude, mục **Cài đặt Claude Code** gồm: model mặc định, kiểu đầu ra, ngôn ngữ trả lời, suy nghĩ, tự động compact, workflow (cùng mức gợi ý kích thước và khởi động bằng từ khóa), và gốc của worktree mới. Cài đặt mà Claude CLI không cung cấp thì không hiện.

- Chúng được lưu trong cài đặt riêng của Claude Code, nên CLI `claude` trong terminal cũng dùng. **Phiên mới** dùng chúng.
- **Kiểu trả lời (dự án này)** được lưu theo từng dự án và chỉ hiện khi đang mở một dự án.
- Khi Claude Code từ chối một giá trị, thông báo của nó hiện dưới ô nhập và giá trị cũ được giữ.

`/memory` liệt kê các tệp chỉ dẫn đang có hiệu lực cho thư mục (`CLAUDE.md`, `AGENTS.md`), trên mọi engine. Bấm vào một tệp để mở.

- Tệp nằm trong các thư mục được phép mở ra để sửa.
- Tệp nằm ngoài (ví dụ trong thư mục người dùng) sẽ hỏi trước rồi mở ở chế độ **chỉ đọc**. Chỉ dùng được trên trình duyệt ở máy chạy daemon.
- Trên [môi trường](wsl-docker) (side), danh sách vẫn hiện nhưng không mở được tệp.

## Phiên Codex {#codex-sessions}

Trong phiên [Codex](codex) (thử nghiệm), `/mcp`, `/skills` và `/plugins` mở cùng các hộp thoại đó cho Codex.

- **MCP server:** thêm (stdio hoặc HTTP), bật hoặc tắt, kết nối lại, đăng nhập, xóa. claude-ui chỉ ghi vào `config.toml` của user. Máy chủ trong `.codex/config.toml` của dự án được hiện nhưng không sửa được ở đây. Đăng nhập được cả từ trình duyệt trên máy khác. Không có **Xóa xác thực**. Mở hộp thoại sẽ khởi động các chương trình MCP của bạn, giống Codex.
- **Skill:** bật hoặc tắt từng skill. Skill được đưa vào prompt dưới dạng `$name`.
- **Plugin:** plugin đã cài (công tắc, **Gỡ cài đặt**), plugin có thể cài, marketplace từ GitHub, Git hoặc thư mục. Không có gì được cài hay cập nhật khi bạn chưa nhấn. Danh mục trực tuyến của tài khoản không được liệt kê. Không cập nhật được riêng một plugin: cập nhật một marketplace Git sẽ cập nhật các plugin đã cài của nó. Codex cũng tự cập nhật các marketplace Git của nó khi khởi động.

## Phạm vi {#scopes}

Nơi một cài đặt được lưu:

| Phạm vi | Áp dụng cho | Lưu trong |
| --- | --- | --- |
| **Cục bộ** | Dự án này, chỉ bạn | `~/.claude.json` |
| **Người dùng** | Mọi dự án của bạn | Cài đặt người dùng của bạn |
| **Dự án** | Mọi người dùng kho mã | `.mcp.json` / `.claude/settings.json` trong kho mã |
