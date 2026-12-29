# Engine Codex (thử nghiệm)

Một phiên có thể chạy trên [OpenAI Codex](https://github.com/openai/codex) thay cho Claude hoặc [OpenCode](opencode). Engine này đang ở giai đoạn **thử nghiệm**, mặc định tắt, và **chưa từng được kiểm tra với tài khoản Codex thật**: các bài kiểm tra dùng model giả lập và Codex giả.

Codex gửi prompt và ngữ cảnh mã của bạn tới OpenAI, hoặc tới nhà cung cấp model trong cấu hình Codex. claude-ui không giữ API key hay thông tin đăng nhập: Codex lưu chúng.

![Tab phiên mới với engine Codex và bộ chọn model đang mở](/screenshots/codex.png)

## Bật Codex {#turn-it-on}

1. Cài Codex 0.179.0 trở lên trên máy chạy daemon: `npm install -g @openai/codex`.
2. Mở **Cài đặt › Engine › Codex (thử nghiệm)** và bật **Dùng Codex**. Không cần khởi động lại.
3. Xem trạng thái trong cùng mục đó. Nếu `codex` không nằm trong PATH, đặt đường dẫn ở đó.
4. [Đăng nhập](#sign-in).
5. Ở tab phiên mới, chọn **Codex** trong chip **Engine**. Engine không đổi được sau đó.

Biến môi trường `CLAUDE_UI_EXPERIMENTAL_CODEX=1` của daemon cũng bật Codex. Khi đó công tắc hiện là bật và không đổi được.

Tắt Codex không xóa gì. Các phiên Codex rời khỏi danh sách phiên và quay lại khi bạn bật lại. Tab đang mở vẫn đọc được và giữ nội dung trong ô prompt. Tin nhắn trong hàng đợi sẽ chờ. Không tắt được khi một phiên Codex đang chạy hoặc đang chờ bạn trả lời, khi đang tải một plugin hoặc marketplace, và khi đang viết nội dung commit.

## Đăng nhập {#sign-in}

Nhấn **Hiện tài khoản** trong **Cài đặt › Engine › Codex (thử nghiệm)**. Có ba cách:

| Cách | Dùng khi |
| --- | --- |
| **Trong trình duyệt này** | Trình duyệt ở trên máy chạy daemon và kết nối trực tiếp tới daemon. |
| **Bằng mã** | Trình duyệt bất kỳ, ví dụ trên điện thoại. Bạn nhận một trang và một mã. |
| **Bằng API key** | Bạn trả phí theo API. Key được gửi tới Codex một lần; claude-ui không giữ. |

- Codex lưu thông tin đăng nhập trong thư mục `CODEX_HOME` của nó (mặc định `~/.codex`) trên máy đó. Codex CLI dùng cùng thư mục sẽ dùng cùng đăng nhập.
- **Đăng xuất** xóa thông tin đăng nhập, kể cả cho Codex CLI đó.
- Nếu bạn đăng nhập bằng Codex CLI khi Codex đang chạy trong claude-ui, có thể chỉ hiện sau khi bạn tắt rồi bật lại Codex.
- Nhà cung cấp trong cấu hình Codex không cần đăng nhập thì dùng được ngay.
- Khi chưa đăng nhập, prompt bị từ chối và nội dung vẫn còn trong ô prompt.

## Những gì dùng được {#what-works}

- Prompt kèm ảnh, phát trực tiếp câu trả lời, suy nghĩ, lệnh, thay đổi tệp, lời gọi MCP và lỗi.
- Thẻ duyệt quyền và câu hỏi, **Dừng**, lệnh `!`, tin nhắn trong khi một lượt đang chạy.
- Bộ chọn model và effort, mức dùng ngữ cảnh, [mức dùng gói](usage#codex-plan-usage) của đăng nhập ChatGPT.
- Các chế độ quyền, từ **Hỏi trước khi sửa** đến **Không hỏi**. Chế độ bỏ qua quyền cần `--allow-bypass`.
- Các phiên của Codex CLI trong dự án của bạn, hiện sau phiên Codex đầu tiên hoặc khi Codex là engine mặc định. Đổi tên, lưu trữ, xóa.
- [Tua lại](timeline#rewind) cuộc trò chuyện, fork (`/fork`, **Tách nhánh từ tin nhắn**), [Aside](aside) (`/btw`, bắt đầu ở chế độ **Không hỏi** nên không thay đổi gì).
- `/compact`, `/clear`, `/review` và `/goal` (bên dưới), cùng các [lệnh do ứng dụng tự chạy](prompt-box#app-commands).
- [MCP server, skill và plugin](config-dialogs#codex-sessions).
- Subagent hiện thành thẻ, có **Dừng agent**. [Fork](fork-subagents) và [inline task](inline-tasks), chạy tiền cảnh hoặc chạy nền.
- [Điều phối](orchestration#codex) (làm coordinator và làm worker), terminal của dự án, [hình minh họa](visualize).
- [Assistant](assistant#codex) khởi động và điều khiển được phiên Codex.

Subagent chạy nền kết thúc sau lượt sẽ tự bắt đầu một lượt mới, và kết quả hiện ra mà bạn không cần gửi prompt. Không có lượt như vậy sau khi **Dừng**, ở chế độ Kế hoạch, hoặc với chế độ multi-agent cũ của Codex. Với chế độ cũ, model đọc kết quả cùng prompt tiếp theo của bạn. Sau khi **Dừng** và ở chế độ Kế hoạch, kết quả phải chờ: model đọc nó trong prompt tiếp theo, hoặc chỉ cùng prompt sau đó. Model không bao giờ đọc được nó nếu trước đó Codex khởi động lại hoặc đóng phiên đang rảnh. Thẻ hiện kết quả trong mọi trường hợp.

[Inline task](inline-tasks#background-runs) chạy nền bắt đầu một lượt khi kết thúc. Tác vụ bạn dừng thì không bắt đầu lượt nào. Đổi sang chế độ chặt hơn sẽ dừng tác vụ nền có `Bash`. Phiên Codex tạo trước bản cập nhật này không có `inline_task_output` và `inline_task_stop`.

## `/review` và `/goal` {#review-goal}

- `/review` xem xét các thay đổi chưa commit. `/review <chỉ dẫn>` xem xét theo yêu cầu của bạn. **Dừng** kết thúc nó.
- `/goal <mục tiêu>` giao cho Codex một mục tiêu. Codex tự bắt đầu các lượt cho đến khi hoàn thành. `/goal` hiện mục tiêu; `/goal pause`, `/goal resume` và `/goal clear` điều khiển nó.
- **Dừng** kết thúc lượt đang chạy; Codex không bắt đầu lượt nào nữa cho đến tin nhắn tiếp theo của bạn.
- Chuyển sang [chế độ quyền](permissions) chặt hơn khi một lượt của mục tiêu đang chạy sẽ dừng lượt đó và tạm dừng mục tiêu. Đóng phiên cũng tạm dừng mục tiêu.
- Ở chế độ **Kế hoạch**, Codex không làm mục tiêu nào.
- Cả hai lệnh đều không hiện thành tin nhắn của bạn trong transcript. Bạn thấy các thông báo và việc Codex làm.

## Những gì chưa dùng được {#limits}

| Không làm được | Lý do |
| --- | --- |
| Khôi phục tệp khi Tua lại | Codex chỉ cắt cuộc trò chuyện. Nó cắt cả lượt, và không hoàn tác được. |
| [Lịch sử cục bộ](timeline#local-history-file-timeline) cho tệp do Codex sửa | claude-ui không nhận được nội dung trước khi sửa. |
| Quick compact | Nó sẽ xóa lịch sử. Dùng `/compact`. |
| `/undo` và `/redo` | Codex không lấy lại được phần đã cắt. |
| Bộ chọn agent | Codex không có agent chính. |
| Chuyển tài khoản và danh sách nhà cung cấp | Codex có một đăng nhập cho mỗi `CODEX_HOME`. |
| Chia sẻ phiên | Codex không có liên kết chia sẻ. |
| **Cho phép và thử lại** sau khi bộ duyệt của Codex từ chối | Bộ duyệt vẫn có thể từ chối lần nữa. |
| "Luôn cho phép" trên thẻ | Codex sẽ giữ quyền đó cả ở chế độ chặt hơn. |
| Tự tiếp tục sau giới hạn mức dùng | Tin nhắn trong hàng đợi chờ đến khi bạn gửi một tin nhắn. |
| Assistant chạy trên Codex | Assistant chỉ điều khiển phiên Codex. |

## Cần biết trước khi dùng {#know-before-you-use-it}

- Lệnh khớp với quy tắc `allow` trong cấu hình quy tắc của Codex (`CODEX_HOME/rules/*.rules`) chạy không hỏi và không có sandbox, ở mọi chế độ.
- Với terminal đã được phép mở, Codex gõ tiếp vào đó mà không hỏi lại. Nội dung gõ hiện trong transcript.
- Đổi sang chế độ chặt hơn có hiệu lực từ prompt tiếp theo. Khi đó subagent từng chạy với quyền rộng hơn bị xóa trong Codex, cùng lịch sử của chúng.
- Phiên đang mở trong một Codex khác (CLI) từ chối prompt, lưu trữ và xóa.
- Phiên đã có fork tạo từ nó không xóa được trước khi xóa fork. Lưu trữ vẫn được.
- Phiên nhận các công cụ của claude-ui lúc được tạo. Phiên cũ không có công cụ bạn bật sau này, hoặc do bản cập nhật thêm vào (ví dụ công cụ tác vụ theo lịch).

## Codex trên một Side {#codex-on-a-side}

Một [môi trường](wsl-docker) (side) chạy `codex` riêng, với đăng nhập và phiên riêng. claude-ui không sao chép đăng nhập hay đường dẫn sang đó.

- Công tắc trên máy của bạn cũng áp dụng cho các side do claude-ui khởi động. Side bạn tự khởi động giữ công tắc riêng.
- Trong **Cài đặt › Engine › Codex (thử nghiệm)**, mục **Máy** chọn máy được hiện trạng thái và tài khoản.
- Trên side, chỉ đăng nhập được bằng mã hoặc API key.
- Nội dung commit của dự án trên side do Codex của side đó viết, với đăng nhập của nó ([Engine viết nội dung commit](git#commit-message-engine)).
- Model Codex của [inline task](inline-tasks) áp dụng trên side biết cài đặt này.
- Chưa tạo được worker Codex trên side.
