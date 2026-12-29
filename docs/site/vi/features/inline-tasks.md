# Tác vụ nội tuyến {#inline-tasks}

Tác vụ nội tuyến (inline task) là một công việc cỡ vừa mà Claude chạy ngay trong một lần gọi tool. Một model nhỏ với ngữ cảnh tối thiểu làm việc bằng các tool được cấp và chỉ trả về kết quả. Ngữ cảnh của phiên chỉ tăng thêm đúng phần kết quả, không tăng theo từng đầu ra trung gian.

Tác vụ nội tuyến không phải là một phiên: nó không có mục trong danh sách phiên và không có transcript riêng. Nó hiện dưới dạng một thẻ ngay dưới lần gọi tool `inline_task`. Tác vụ nội tuyến chạy được trong phiên Claude Code, OpenCode và [Codex](codex) (thử nghiệm).

## Khi nào dùng {#when-to-use-it}

Chỉ trong phiên Claude Code, tool này luôn được nạp sẵn (phiên OpenCode không có hành vi này): mô tả của nó nằm trong prompt đầu tiên của mỗi lượt, agent thấy nó mà không cần tìm tool. Agent đọc các quy tắc sau (cùng một văn bản với hướng dẫn của agent):

> Prefer inline_task over Agent (haiku, Explore, general-purpose) when the task:
> - is mechanical: search, read logs, run tests, extract, summarize, classify, format, small edit;
> - needs no judgment or design, and no parent conversation context beyond what fits in prompt + files;
> - needs only the result, not the raw output.
>
> Use a subagent instead when the task needs judgment or design, long exploration, parallel runs, or parent context.
> Do it directly when 1-2 tool calls suffice, or when the next step needs the raw output.
>
> Grant the least: tools default to Read, Grep, Glob; add Bash, Write, Edit or an MCP server only when needed.
>
> Set run_in_background for runs of minutes (tests, build, e2e) when you have other work: the result arrives as a notice, do not poll. inline_task_output reads progress, inline_task_stop stops it.

Tóm tắt: dùng thay cho Agent (haiku, Explore, general-purpose) khi việc mang tính cơ học (tìm kiếm, đọc log, chạy test, trích xuất, tóm tắt, sửa nhỏ), không cần phán đoán hay thiết kế, không cần ngữ cảnh hội thoại ngoài những gì đưa được vào prompt và tệp, và chỉ cần kết quả. Dùng subagent khi cần phán đoán, thiết kế, khám phá dài, chạy song song hoặc ngữ cảnh của phiên. Tự làm trực tiếp khi 1-2 lần gọi tool là đủ, hoặc khi bước tiếp theo cần đầu ra thô. Với việc chạy vài phút (test, build, e2e) khi còn việc khác, đặt `run_in_background`: kết quả đến dưới dạng thông báo, không cần hỏi lại liên tục; `inline_task_output` đọc tiến độ, `inline_task_stop` dừng tác vụ.

## Các tình huống {#scenarios}

| Tình huống | Tác vụ nội tuyến làm | Trả về |
| --- | --- | --- |
| Thiết lập môi trường | Nhiều lệnh Bash: cài dependency, tạo config, khởi động service, kiểm tra port | Xong hoặc lỗi, kèm đầu ra của bước lỗi |
| Điều khiển Playwright (MCP hoặc CLI) | Mở trang, bấm qua các bước, chụp màn hình | Pass hoặc fail theo từng bước, đường dẫn ảnh chụp |
| Trích xuất log | grep và đọc log lớn, đối chiếu mốc thời gian | Các dòng hoặc giá trị được hỏi |
| Phân tích CI lỗi | Lấy log CI (Jenkins, GitHub Actions), tìm lỗi đầu tiên | Test lỗi, thông báo lỗi, file:line |
| Chạy test | Chạy bộ test, phân tích đầu ra | Chỉ các test lỗi, kèm thông báo |
| Quét trước khi push | Đọc `git diff origin/<base>...HEAD`, kiểm tra các dòng thêm vào: hostname, tên người, token, đường dẫn home | Kết quả kèm file:line, hoặc sạch |
| Việc vặt với git | Viết lại thời gian commit, cherry-pick, viết commit message từ diff | Kết quả và SHA mới |
| Lấy thông tin tracker | `gh issue view` kèm bình luận và PR liên quan | Tóm tắt ngắn trạng thái ticket |
| Tra cứu tài liệu | Truy vấn Context7 hoặc tài liệu web | Chữ ký API hoặc đoạn config chính xác |
| Tìm vị trí trong code | Grep và Glob trên repo để tìm nơi gọi một symbol | Danh sách file:line |
| Sửa cơ học | Đổi tên trong vài tệp, cập nhật import, chạy lint autofix, cập nhật snapshot | Các tệp đã đổi và kết quả kiểm tra |
| Kiểm tra giấy phép | Đọc metadata của dependency và LICENSE | Giấy phép và ghi chú tuân thủ |
| Chuyển đổi dữ liệu | Phân tích đầu ra JSON, YAML hoặc CSV thành dạng người gọi cần | Dữ liệu đã chuyển đổi |
| Trạng thái worker | Đọc transcript của một worker [điều phối](orchestration) | Trạng thái và câu hỏi đang mở |

## Thẻ tác vụ {#the-card}

Thẻ nằm dưới lần gọi tool. Thẻ hiển thị trạng thái, nội dung tác vụ và `model · lượt · token`. Khi tác vụ đang chạy, **Dừng** hủy tác vụ; kết quả khi đó trả về với trạng thái stopped, kèm phần đã làm.

- **Các bước** (những tool tác vụ đã gọi) được thu gọn. Mở ra để theo dõi công việc.
- **Kết quả** hiển thị dạng văn bản, kèm danh sách tệp đã đổi.
- Yêu cầu quyền của tác vụ hiện trong phiên như mọi yêu cầu khác, và thẻ tự mở ra. Xem [Quyền và chế độ](permissions).

## Chạy nền {#background-runs}

Agent có thể chạy tác vụ nội tuyến ở nền (`run_in_background`), ví dụ cả bộ test hoặc một lần build. Lần gọi trả về ngay, agent kết thúc lượt hoặc làm tiếp việc khác.

- Khi tác vụ chạy, thẻ hiện **Nền** và **Đang chạy**. Các bước và yêu cầu quyền hiện như mọi tác vụ nội tuyến; một yêu cầu khi phiên đang rảnh chuyển phiên sang trạng thái cần bạn trả lời.
- Khi tác vụ kết thúc, thẻ hiện kết quả và agent nhận kết quả dưới dạng thông báo, thông báo này bắt đầu một lượt mới.
- **Dừng** trên thẻ hỏi xác nhận trước. Tác vụ bị dừng không bắt đầu lượt nào: agent được báo ở tin nhắn tiếp theo của bạn.
- Dừng lượt của phiên (Esc hoặc Dừng) không dừng tác vụ nền. Đóng hoặc xóa phiên, `/clear` và khởi động lại daemon thì dừng. Sau khi khởi động lại, thẻ hiện **Đã dừng** với ghi chú "Daemon đã dừng khi tác vụ này đang chạy." (sau khi đóng phiên hoặc `/clear`: "Phiên đã đóng khi tác vụ này đang chạy." hoặc "Cuộc hội thoại đã bị xóa khi tác vụ này đang chạy."), và agent được báo ở tin nhắn tiếp theo của bạn.
- Agent có thể đọc tiến độ của tác vụ đang chạy (`inline_task_output`) và dừng nó (`inline_task_stop`); agent không cần hỏi lại liên tục, kết quả đến dưới dạng thông báo.
- Không thể rewind phiên khi một tác vụ nền đang chạy: dừng tác vụ trước.
- Trong phiên Claude, tác vụ chạy thường (không ở nền) đang chạy có thể chuyển sang nền: nút **Chạy ở nền** trên thẻ, hoặc Ctrl+Shift+B. Lần gọi trả về ngay và tác vụ chạy tiếp như tác vụ nền. Tác vụ chạy thường chạm mốc 10 phút cũng chuyển sang nền như vậy thay vì dừng; khi đó giới hạn tổng là 30 phút.
- Giới hạn thời gian: 30 phút. Phiên được tính là đang làm việc khi tác vụ chạy, nên không bị đóng khi rảnh và bản cập nhật chờ tác vụ xong.
- Phiên OpenCode (OpenCode 1 và 2) hỗ trợ chạy nền giống vậy. Khác biệt: thông báo kết quả đến model dưới dạng tin nhắn ẩn; sau khi đóng phiên hoặc `/clear`, lần khôi phục sau ghi "Daemon đã dừng khi tác vụ này đang chạy." thay cho nguyên nhân.
- Phiên Codex cũng hỗ trợ chạy nền. Khác biệt: thông báo kết quả không hiện thành tin nhắn; đổi sang chế độ chặt hơn sẽ dừng tác vụ có `Bash`; phiên tạo trước bản cập nhật này không có `inline_task_output` và `inline_task_stop`.

## Tác vụ được dùng gì {#what-the-task-can-use}

- Tool: mặc định `Read`, `Grep`, `Glob`. `Bash`, `Write`, `Edit` và các MCP server của phiên (ví dụ Playwright) chỉ khi agent cấp.
- Quyền: chế độ và quy tắc của phiên áp dụng cho mọi lần gọi tool. Tác vụ không bao giờ có nhiều quyền hơn phiên.
- Không CLAUDE.md, không memory, không skill. Hook PreToolUse của phiên (ví dụ hook từ chối Bash) cũng chạy bên trong tác vụ inline; các hook khác và hook của plugin thì không. Tác vụ không khởi động agent khác, và không có tool của claude-ui hay orchestration.
- Tài khoản: giống phiên (gói đăng ký hoặc API key). Không có key riêng.

## Giới hạn {#limits}

| Giới hạn | Giá trị |
| --- | --- |
| Lượt | Không giới hạn, trừ khi lệnh gọi đặt `maxTurns` (tối đa 30) |
| Token đầu ra | 16.000 |
| Thời gian | 10 phút, sau đó chuyển sang nền (chạy nền: tổng 30 phút) |
| Chạy cùng lúc | 3 mỗi phiên, tính cả tác vụ nền |
| Prompt | 20.000 ký tự |
| Tệp đưa cho tác vụ | 20 tệp, tổng khoảng 250.000 byte trong prompt |

Tệp không vừa trong prompt không bị từ chối: prompt ghi đường dẫn và kích thước của tệp, và tác vụ đọc nó bằng `Read` và `Grep` (cả hai được thêm vào tool của tác vụ nếu agent chưa cấp). Các tệp được thêm theo thứ tự đã cho.

Khi chạm giới hạn, tác vụ dừng và trả về kết quả một phần cùng lý do (lượt, token hoặc thời gian).

## Cài đặt {#settings}

Trong **Cài đặt › Phiên › Tính năng**:

| Cài đặt | Mặc định | Ý nghĩa |
| --- | --- | --- |
| Cho agent chạy tác vụ nội tuyến | Bật | Tắt: các lượt bắt đầu sau đó không có tool `inline_task` |
| Model Claude | `haiku` | Model cho phiên Claude Code |
| Model OpenCode | trống | `provider/model` cho phiên OpenCode. Trống: `small_model` của OpenCode, nếu không có thì model của phiên |
| Model Codex | trống | Model cho phiên Codex. Trống: model của phiên. Dòng này hiện khi Codex đang bật |

## Cần biết {#good-to-know}

- Trong phiên Claude Code, các bước được lưu cùng phiên như các bước của một lần chạy subagent, nên sau khi daemon khởi động lại hoặc tải lại, thẻ vẫn hiển thị chúng. Chúng không xuất hiện trong `claude --resume`. Lần chạy từ trước khi có tính năng lưu này, và lần chạy trong phiên OpenCode, hiển thị kết quả, model, lượt, token và tệp, kèm ghi chú "Các bước của lần chạy này không được giữ lại."
- Rewind code của phiên không hoàn tác các tệp mà tác vụ nội tuyến đã sửa.
- Danh sách tệp đã đổi lấy từ các bước Edit, Write và từ `git status`. Tệp đã bị sửa trước khi chạy tác vụ và chỉ bị lệnh Bash sửa tiếp thì không được liệt kê. Ngoài repo git chỉ tính các bước Edit và Write.

## Phiên OpenCode {#opencode-sessions}

Tác vụ nội tuyến hoạt động trong phiên OpenCode, với các hạn chế:

- OpenCode giữ prompt gốc và `AGENTS.md`, nên ngữ cảnh chỉ nhỏ hơn về tool và lịch sử, không nhỏ hơn về chỉ dẫn.
- Giới hạn lượt được áp dụng bằng cách dừng tác vụ sau lượt, không phải do model.
- Nếu không ghép được lần gọi với lần gọi đang chạy, tác vụ vẫn chạy và trả kết quả, nhưng thẻ không có các bước.
- Ở chế độ **Hỏi trước khi sửa**, tác vụ nội tuyến của phiên OpenCode 1 hỏi trước một bước `Bash` hoặc sửa tệp mà agent đã cấp, như chính phiên sẽ làm. Yêu cầu hiện trong phiên như mọi yêu cầu khác.

## Phiên Codex {#codex-sessions}

Trong phiên [Codex](codex) (thử nghiệm):

- Tác vụ bắt đầu mới: không có lịch sử, `AGENTS.md`, skill, tìm kiếm web, app hay plugin.
- Không có `Bash`, nó chạy trong sandbox không ghi được gì và không có mạng; thay đổi bằng `Write` và `Edit` đi qua chế độ quyền. Có `Bash`, nó theo quy tắc của chế độ như phiên, nên cũng sửa được tệp.
- Tác vụ chạy thường chạm mốc 10 phút thì dừng.
- Thẻ vẫn giữ các bước sau khi khởi động lại.
