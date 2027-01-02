# Điều phối (worker)

Một phiên (**coordinator**) có thể khởi động và điều khiển các phiên khác (các **worker**). Mặc định tắt.

## Cách dùng {#how-to-use}

1. Mở **Cài đặt › Điều phối** và bật **Bật điều phối**.
2. Bắt đầu một phiên mới (hoặc gửi prompt tiếp theo trong phiên đang có; cài đặt áp dụng ở lần khởi động tiếp theo của phiên).
3. Yêu cầu nó dùng worker, ví dụ: "Chia việc này thành hai tác vụ và khởi động một worker cho mỗi tác vụ trong worktree riêng."
4. Worker hiện trong thanh bên dưới coordinator của chúng, như các phiên bình thường mà bạn có thể mở. Worker của một worker hiện dưới cùng coordinator, đặt tên `parent › child`.
5. Yêu cầu quyền và câu hỏi của worker đến thẳng bạn, không qua coordinator. Chúng hiện như mọi yêu cầu khác, và trên [trang Focus](/vi/features/focus). Coordinator thấy worker đang chờ bạn qua `worker_list`, nhưng không trả lời được.
6. Câu hỏi của chính coordinator không chặn lượt của nó. Lệnh gọi công cụ được trả lời ngay bằng "Not answered yet". Coordinator tiếp tục phần việc không phụ thuộc vào câu trả lời, hoặc kết thúc lượt. Phiên không chuyển sang trạng thái cần phản hồi, và thẻ câu hỏi vẫn mở. Khi bạn trả lời, coordinator nhận câu trả lời của bạn dưới dạng prompt mới (`[claude-ui question answer] …`). Câu hỏi bị bỏ qua cũng gửi prompt. Dừng không đóng thẻ. Câu hỏi đang mở vẫn còn sau khi khởi động lại.

## Cài đặt {#settings}

| Cài đặt | Tác dụng |
| --- | --- |
| **Bật điều phối** | Mọi phiên, kể cả worker, có các công cụ worker. |
| **Số worker tối đa mỗi cây** | Số worker mà một coordinator do bạn khởi động được chạy cùng lúc, tính cả worker của worker (1 đến 20, mặc định 4). Mỗi coordinator có số đếm riêng. |
| **Đóng worker đã xong** | Worker kết thúc lượt mà không còn việc chờ sẽ đóng tiến trình Claude của nó, nên không còn tính vào giới hạn (mặc định bật). Không đóng khi bạn đang mở nó trong một tab. Coordinator có thể giữ worker mở. |
| **Chế độ worker** | [Chế độ quyền](/vi/features/permissions) của worker mới khi coordinator không chọn. Mặc định: chế độ của chính coordinator (bypass thành auto). |
| **Thông báo từ worker** | Tắt thì worker hoàn tất hoặc lỗi sẽ không gửi thông báo push, desktop hay trong ứng dụng. Coordinator của nó vẫn nhận được tin. Yêu cầu quyền hoặc câu hỏi của worker luôn thông báo cho bạn. |

Giới hạn cố định (không có cài đặt):

- Một coordinator (bạn hoặc một worker) chạy tối đa 4 worker cùng lúc.
- Worker lồng nhau sâu hai cấp: bạn khởi động worker, một worker có thể khởi động worker riêng (ví dụ một tester và một reviewer).
- Worker đang chạy mà không gửi gì trong 55 phút sẽ gây cảnh báo treo cho coordinator của nó.
- Khi coordinator (phiên đã khởi động worker, không bao giờ là phiên thường) đang chờ worker, subagent hoặc lệnh nền đang chạy, nó nhận một tin giữ ấm một dòng 55 phút sau lượt cuối, để cache prompt không nguội và không bị ghi lại với giá đầy đủ khi sự kiện worker kế tiếp đến. Tin này hiện thành một dòng thông báo nhỏ.
- Daemon không giới hạn tổng số worker qua mọi coordinator.

## Cây worker và plugin orchestration {#worker-trees-and-the-orchestration-plugin}

Một worker có thể khởi động worker riêng (sâu tối đa hai cấp). Thẻ `worker_start` của nó cho chế độ cao hơn nêu rõ chuỗi, ví dụ `started by worker implementer`. Mỗi coordinator chỉ nghe tin từ worker của chính nó.

Plugin `orchestration` của kho mã này thêm bốn loại agent mà worker có thể chạy (`worker_start` với `agent`): `orchestration:planner`, `orchestration:implementer`, `orchestration:ui-tester` và `orchestration:reviewer`, cùng skill `orchestrate-tickets` chạy một ticket qua các agent đó. Cài đặt một lần:

```
claude plugin marketplace add cuonghuunguyen/claude-code-ui
claude plugin install orchestration@claude-ui
```

Hoặc dùng hộp thoại Plugin. Reviewer cần skill `pr-review`; nghiệm thu dùng `playwright-cli`.

## Worker nhắn tin cho nhau {#workers-that-message-each-other}

Các worker có công việc phụ thuộc nhau có thể trao đổi trực tiếp. Hãy yêu cầu coordinator, ví dụ "liên kết worker server và worker web để chúng thống nhất giao thức". Coordinator tạo một **Peer link** kèm chủ đề, và ghi cho từng worker công việc của nó và khi nào nên nhắn cho nó.

- Tin nhắn đi thẳng vào lượt của worker kia. Worker đã xong được đánh thức và có thể sửa mã, tối đa 3 lần cho mỗi liên kết; sau đó coordinator quyết định có gia hạn liên kết hay không.
- Liên kết cũng bao gồm các worker bên dưới worker được liên kết.
- Worker bạn đã dừng không bị đánh thức.
- Khi đạt giới hạn số worker, việc đánh thức chờ đến khi có worker kết thúc.
- Coordinator không bị đánh thức bởi các tin nhắn này. Nó có thể đọc chúng, và sự kiện kết thúc lượt của worker được đánh thức ghi tên người đánh thức.
- Ở cả hai phiên, tin nhắn hiện thành một hàng riêng kèm liên kết tới phiên kia.
- Tin nhắn là từ worker, không phải từ bạn: nó không cấp quyền cho bên nhận.
- Worker trên side tham gia được khi side đó chạy Claude UI cùng phiên bản hoặc mới hơn.

## Công cụ worker {#the-worker-tools}

<details>
<summary>14 công cụ mà coordinator nhận được (một máy chủ MCP bên trong daemon)</summary>

| Công cụ | Tác dụng |
| --- | --- |
| `worker_start` | Khởi động worker trong một thư mục hoặc trong worktree git mới, với prompt đầu tiên, tùy chọn theo loại agent |
| `worker_send` | Gửi tin nhắn cho worker (điều khiển lượt đang chạy) |
| `worker_wait` | Chờ sự kiện của worker: bị từ chối, kết thúc lượt, lỗi, treo |
| `worker_read` | Đọc dòng thời gian gần đây của worker (đường dẫn như `implementer/reviewer` đọc worker bên dưới bạn). `part` và `offset` đọc trọn một câu trả lời dài, từng trang |
| `worker_list` | Liệt kê worker và trạng thái của chúng, kèm việc worker đang chờ bạn trả lời (`tree` liệt kê mọi worker bên dưới bạn) |
| `worker_stop` | Ngắt lượt đang chạy của worker |
| `worker_close` | Đóng tiến trình Claude của worker (phiên vẫn còn) |
| `worker_keep_open` | Giữ tiến trình Claude của worker sau các lượt của nó |
| `worker_remove` | Xóa vĩnh viễn phiên của worker đã xong |
| `worker_targets` | Liệt kê các thư mục worker khởi động được |
| `peer_link` | Liên kết worker để chúng nhắn tin cho nhau, hoặc gia hạn liên kết |
| `peer_unlink` | Kết thúc liên kết |
| `peer_list` | Xem liên kết, số lần đánh thức còn lại và tin nhắn |
| `peer_send` | Worker đã liên kết dùng: gửi tin cho worker khác |

</details>

## Codex {#codex}

Khi [Codex](codex) đang bật (thử nghiệm), một phiên Codex làm coordinator được, và mọi coordinator đều khởi động được worker Codex (`worker_start` với `engine: "codex"`).

- Worker Codex không có loại agent và không chạy được ở chế độ **Không hỏi**.
- Phiên Codex chỉ có các công cụ worker khi được tạo lúc điều phối đang bật.
- Chưa tạo được worker Codex trên side.

## Cần biết {#good-to-know}

- Worker là một phiên bình thường. Bạn có thể mở nó, nhập vào đó và tự trả lời các yêu cầu của nó. Câu trả lời đầu tiên được chấp nhận.
- Worker ở chế độ cho phép nhiều hơn coordinator của nó cần bạn đồng ý trên thẻ `worker_start`.
- Sự kiện kết thúc lượt chứa 4000 ký tự đầu của câu trả lời worker. Với câu trả lời dài hơn, coordinator đọc phần còn lại bằng `worker_read` (`part`, `offset`).
- Sự kiện **treo** (stalled) báo cho coordinator rằng một worker cần được xem. Lý do: tiến trình Claude kết thúc giữa lượt, lượt mới không bao giờ bắt đầu, hoặc worker không gửi gì trong 55 phút. Worker không bị dừng; coordinator quyết định. Trường `stalled` của worker trong `worker_list` mất đi khi nó gửi tin tiếp theo.
- Worker đã xong sẽ chạy tiếp khi nhận tin nhắn kế tiếp (khoảng 4 giây cộng thời gian khởi động MCP).
- `worker_close` từ chối worker còn đang chạy worker riêng; `worker_remove` từ chối worker còn bất kỳ worker nào bên dưới (hãy gỡ các worker đó trước).
- `worker_start` vượt giới hạn không hỏi bạn: worker nhận lỗi ngay.
- Yêu cầu mức cao luôn thuộc về bạn. Coordinator vẫn có thể dừng hoặc đóng worker.
- Coordinator ở cửa sổ chính có thể khởi động worker trong dự án của một side đang chạy (WSL, Docker, SSH). Thẻ duyệt ghi tên side (`on WSL: Ubuntu`). Worker chạy trên side đó; hãy trả lời yêu cầu của nó ở cửa sổ chính. Side chạy Claude UI cũ bị từ chối: cập nhật ở Cài đặt > Môi trường. Coordinator chạy trên một side chỉ khởi động worker trên chính side đó.
- Worker tính vào mức dùng gói của bạn như mọi phiên.
