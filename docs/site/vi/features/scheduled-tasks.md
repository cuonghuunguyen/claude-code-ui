# Tác vụ theo lịch

Tác vụ theo lịch mở một phiên mới với prompt đã lưu, hoặc tiếp tục một phiên có sẵn, vào giờ bạn đặt, không cần mở trình duyệt. Dùng cho việc lặp lại, ví dụ phân loại issue mới mỗi sáng.

![Trang Lịch chạy: ba tác vụ, một tác vụ đang chọn với các lần chạy tiếp theo và lịch sử chạy](/screenshots/scheduled.png)

## Tạo tác vụ {#create-a-task}

1. Mở **Lịch chạy** ở thanh bên (hoặc bảng lệnh: "Mở Lịch chạy"), hoặc chạy **Tác vụ theo lịch mới** trong bảng lệnh.
2. Bấm **Tác vụ mới**. Nhập tên, prompt và chọn dự án.
3. **Chạy ở**: checkout chính, worktree mới cho mỗi lần chạy (chỉ dự án git), hoặc phiên có sẵn.
4. **Lịch**: Mỗi giờ, Hằng ngày, Ngày trong tuần, Hằng tuần, Một lần, Thủ công hoặc Tùy chỉnh (biểu thức cron 5 trường). Biểu mẫu hiện ba lần chạy tiếp theo.
5. Engine, model, effort và chế độ quyền không bắt buộc; bỏ trống thì theo dự án.

Lịch cron có thể có thời điểm kết thúc (**Kết thúc**): không lần chạy nào bắt đầu từ lúc đó trở đi.

## Yêu cầu trong một phiên {#ask-in-a-session}

Nói trong phiên bất kỳ, ví dụ "Mỗi ngày trong tuần lúc 9 giờ phân loại issue mới". Agent viết tác vụ và hiện trên một thẻ: dự án, lịch, lần chạy tiếp theo, chế độ quyền và toàn bộ prompt. Chưa lưu gì cho đến khi bạn cho phép. Mọi thay đổi đều hiện thẻ, kể cả ở chế độ bỏ qua quyền.

- Chỉ tác vụ của chính dự án của phiên.
- Chế độ quyền của tác vụ không bao giờ cao hơn của phiên.
- Phiên do lịch mở không đổi được tác vụ.
- Trong phiên trên Side (WSL, Docker, SSH), tác vụ thuộc về máy đó và chạy ở đó.
- Khác `/loop` (dừng cùng cuộc trò chuyện) và `/schedule` (chạy trên đám mây).

## Tiếp tục một phiên có sẵn {#continue-an-existing-session}

Chọn **Phiên có sẵn**, hoặc dùng **Lên lịch trong phiên này** trong menu của phiên. Mỗi lần chạy thêm một lượt vào phiên đó với engine, mô hình, mức suy luận và chế độ quyền của chính phiên, nên giữ được ngữ cảnh trước đó. Lần chạy bị bỏ qua khi phiên đang làm việc hoặc chờ bạn. Xóa hoặc lưu trữ phiên sẽ tạm dừng tác vụ và hiện lý do.

## Làm việc trên nhiều dự án {#work-across-several-projects}

Chọn **Trợ lý** ở ô dự án. Mỗi lần chạy là một phiên [Trợ lý](assistant) mới, nên một tác vụ xem được nhiều dự án, ví dụ "Kiểm tra các pull request đang mở và bản build gần nhất của *shop* và *billing*, cho tôi biết việc nào cần tôi".

- Ghi tên các dự án và việc cần làm trong prompt.
- Lần chạy chỉ vào được dự án đã bật quyền truy cập cho Trợ lý (Cài đặt dự án).
- Mở phiên trong một dự án cũng xin quyền như mọi thao tác khác. Không có ai trả lời thì yêu cầu bị từ chối sau thời hạn chờ quyền; hãy chọn chế độ quyền hợp với tác vụ.
- Bạn cũng có thể nhờ Trợ lý tạo tác vụ này.

## Theo dõi các lần chạy {#follow-the-runs}

Mỗi tác vụ có lịch sử: thời điểm, cách kích hoạt, kết quả và, với lần bị bỏ qua, thất bại hoặc chạy bù, lý do. Lần chạy có phiên thì mở được phiên đó. **Chạy ngay** chạy tức thì; **Tạm dừng** ngừng lịch đến khi **Tiếp tục**. Lần chạy cần xin quyền làm tác vụ hiện **Cần bạn**. Không có trả lời thì yêu cầu bị từ chối sau thời hạn chờ quyền (**Nâng cao**; mặc định 30 phút, 0 là chờ không giới hạn).

### Thông báo {#notifications}

**Thông báo khi chạy xong** bật mặc định. Khi đó bạn nhận thông báo trên máy tính cả khi đã tắt thông báo máy tính trong Cài đặt, và thẻ trong ứng dụng ở lại đến khi bạn đóng. Trình duyệt đã bật push thì nhận push thay cho thông báo máy tính. Lần chạy không có gì để báo thì im lặng.

Khi tắt, lần chạy xong không gửi gì. Lần chạy thất bại, tác vụ bị tạm dừng và yêu cầu xin quyền vẫn theo Cài đặt.

## Trên máy khác (WSL, Docker, SSH) {#on-another-computer}

Chọn một dự án của Side. Claude UI trên máy đó lưu và chạy tác vụ, nên tác vụ vẫn chạy khi máy này tắt, miễn là Claude UI bên đó đang chạy. Trang Lịch chạy liệt kê chung mọi tác vụ và ghi máy của từng tác vụ.

- Claude UI được khởi động từ máy này sẽ dừng khi rảnh và không có máy nào kết nối. Lần bị lỡ chạy một lần sau khi kết nối lại (trễ tối đa 7 ngày). Để chạy đúng giờ, hãy tự khởi động Claude UI trên máy đó.
- Khi Side chưa kết nối, tác vụ của nó chỉ đọc và có ghi thời điểm; **Kết nối** để thao tác được. Sau khi kết nối lại, bạn nhận thông báo cho lần chạy thất bại, tác vụ bị tạm dừng hoặc phiên đang chờ bạn.
- Side dùng Claude UI cũ không nhận được tác vụ: hãy cập nhật.

## Máy phải thức {#the-computer-must-be-awake}

Tác vụ chỉ chạy khi máy của nó đang bật và thức. Lần bị lỡ sẽ chạy một lần sau khi máy thức (trễ tối đa 7 ngày). **Giữ máy thức** chỉ giữ máy thức trong lúc có phiên đang chạy.
