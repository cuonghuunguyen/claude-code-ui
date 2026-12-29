# Khung & bố cục

Thay đổi, Tệp, Đồ thị Git, Terminal, Kế hoạch và Artifact là các **khung**. Mỗi khung là một tab của bảng bên, của bảng dưới hoặc (trừ Thay đổi) của vùng chính, và bạn chọn nơi đặt nó.

![Không gian làm việc với terminal gắn ở phía dưới](/screenshots/panes.png)

## Cách dùng {#how-to-use}

1. Bấm chuột phải vào tab khung (<kbd>Shift</kbd>+<kbd>F10</kbd> trên bàn phím, nhấn giữ trên màn hình cảm ứng) và chọn **Chuyển sang bảng dưới** hoặc **Chuyển sang bảng bên**.
2. Hoặc mở menu **⋯** của bảng (**Thao tác của Bảng bên** hoặc **Thao tác của Bảng dưới**) và chọn **Chuyển … sang bảng dưới** hoặc **Chuyển … sang bảng bên**.
3. Hoặc kéo tab khung thả lên tab khác hoặc lên một bảng. Một dải nét đứt **Bảng bên** hoặc **Bảng dưới** cho biết vị trí của bảng trống. <kbd>Esc</kbd> hủy thao tác kéo.
4. Để gắn bảng bên sang phía còn lại, dùng **Chuyển bảng bên sang trái** (hoặc **phải**) trong menu **⋯** của nó.
5. Để hoàn tác tất cả, chọn **Đặt lại bố cục** trong menu tab khung, menu **⋯** của bảng hoặc [bảng lệnh](/vi/features/palette).

## Vùng chính {#the-main-area}

Kế hoạch, Tệp, Đồ thị Git và Terminal cũng có thể là tab nằm cạnh các phiên của bạn. Bấm chuột phải vào tab khung và chọn **Chuyển sang vùng chính**, hoặc kéo tab thả lên thanh tab hoặc vùng phiên. Khi đó khung mở thành một tab trong nhóm của dự án trên thanh tab ("Kế hoạch · *phiên*", "Terminal · *dự án*"), và luôn hiển thị dự án hoặc phiên đó trong khi bạn làm việc ở phiên khác. **Chuyển sang bảng bên** hoặc **Chuyển sang bảng dưới** đưa nó về, và tab đóng lại (một thông báo nhanh có **Hoàn tác**). Menu của chính tab có các mục tương tự. Git graph luôn chiếm toàn bộ vùng.

Kéo tab khung thả lên bảng bên hoặc bảng dưới để chuyển nó đến đó.

## Các khung {#the-panes}

| Khung | Hiển thị |
| --- | --- |
| [Thay đổi](/vi/features/changes), [Tệp](/vi/features/files), [Đồ thị Git](/vi/features/git-graph), [Terminal](/vi/features/terminal) | Xem trang riêng của từng khung. |
| **Kế hoạch** | Kế hoạch mới nhất của phiên, với cùng nội dung như thẻ kế hoạch. Chỉ được liệt kê khi phiên có kế hoạch. Khi kế hoạch đang chờ bạn trả lời, khung ghi rõ điều đó, kèm **Đến yêu cầu**. **Mở trong tab** trên thẻ kế hoạch hoặc trên màn hình duyệt kế hoạch sẽ hiện khung ở bất kỳ nơi nào nó đang đặt. |
| **Artifact** | Các artifact mà phiên đã xuất bản (công cụ Artifact của Claude). Chọn một artifact để xem trước, hoặc bấm **Mở trong tab**. Chỉ được liệt kê khi phiên đã xuất bản artifact. Cũng dùng được cho phiên trên [môi trường](/vi/features/wsl-docker) WSL, Docker và SSH. |

## Một tệp hoặc một artifact dưới dạng tab {#one-file-or-one-artifact-as-a-tab}

- **Mở trong tab** trên một tệp (một dòng trong cây, một tab trình soạn thảo của Tệp, hộp thoại tệp, hoặc <kbd>Alt</kbd>+<kbd>Enter</kbd> trong **Mở tệp**) chuyển tệp đó thành tab riêng cạnh phiên của nó. Đó vẫn là cùng một trình soạn thảo. **Chuyển về Tệp** đưa nó trở lại. Một tệp chỉ mở ở một nơi.
- **Mở trong tab** trên thẻ Artifact đã xuất bản hiển thị trang trong tab riêng với chiều cao đầy đủ. **Chuyển đến Artifact** đưa nó trở lại. Bản xem trước trong thẻ vẫn còn.
- Đặt một trong hai bên cạnh phiên bằng **Chia sang phải** hoặc **Chia xuống dưới** (xem [Chia màn hình](/vi/features/split-view)).

## Một phiên trong bảng bên hoặc bảng dưới {#a-session-in-the-side-or-bottom-panel}

Bấm chuột phải vào tab phiên và chọn **Chuyển sang bảng bên** hoặc **Chuyển sang bảng dưới** (màn hình rộng). Phiên đó, cùng dòng thời gian, hộp prompt và các yêu cầu của nó, vẫn ở đó trong khi bạn làm việc ở các phiên khác, ví dụ để theo dõi một worker. Nó có các tính năng như một tab: liên kết tệp, **Trích dẫn**, **Mở trong tab**, tệp đính kèm ảnh. **Chuyển sang vùng chính** trong menu của tab gắn bảng sẽ đưa nó về. Mở phiên từ thanh bên, [Focus](/vi/features/focus) hoặc một thông báo sẽ chọn tab gắn bảng của nó. Trên cửa sổ hẹp hơn 1024px, nó lại là tab bình thường.

## Terminal {#the-terminal}

[Terminal](/vi/features/terminal) mặc định nằm ở bảng dưới, bên dưới phiên và bảng bên. Bảng dưới đổi kích thước được (kéo tay nắm phía trên), phóng to được (**Phóng to bảng** / **Khôi phục bảng**) và ẩn được (**Ẩn bảng dưới**). Nhấn <kbd>Ctrl</kbd>+<kbd>`</kbd> hoặc dùng nút terminal trên thanh tiêu đề để hiện hoặc ẩn nó.

Để giữ terminal ở bảng bên hoặc vùng chính, chuyển tab của nó bằng menu của tab, như tab Tệp hay Đồ thị git.

## Cửa sổ nổi {#a-popup-window}

Một khung, một phiên hoặc một [câu hỏi bên lề](aside) có thể mở trong cửa sổ trình duyệt riêng, không có thanh tab.

- Bấm **↗** ở phần đầu của khung, tab neo, tab chính hoặc câu hỏi bên lề, hoặc bấm chuột phải vào tab và chọn **Mở trong cửa sổ nổi**. Bạn cũng có thể kéo một tab ra khỏi cửa sổ trình duyệt, hoặc chọn **Cửa sổ nổi** làm nơi ở của một loại (menu vùng, hoặc bảng lệnh), hoặc chạy **Mở phiên trong cửa sổ nổi** trong bảng lệnh.
- Một cửa sổ nổi chứa một khung. Nó có kết nối riêng tới daemon và vẫn còn khi bạn tải lại hoặc đóng cửa sổ chính. Tải lại sẽ khôi phục đúng khung đó. Mở một khung đã nằm trong cửa sổ nổi sẽ đưa cửa sổ đó lên trước.
- **↙** trả khung về cửa sổ chính, **X** đóng cửa sổ nổi. Với câu hỏi bên lề trong cửa sổ nổi, **X** bỏ nó và **Giữ làm phiên** giữ nó lại.
- Cửa sổ nổi nhớ kích thước theo từng loại. Dưới 768 px chiều rộng không có lối vào cửa sổ nổi.
- Cửa sổ nổi của một phiên cũng hiện bảng bên và bảng dưới (Thay đổi, Tệp, Đồ thị git, Kế hoạch, Terminal, Artifact) theo phiên đó; trạng thái riêng, tách khỏi cửa sổ chính. Khung được tách ra từ nó hiện "Đang hiển thị trong cửa sổ nổi" ở đó. Lần đầu nó mở ở 1280×800; cửa sổ nổi khác 900×700.
- [Câu hỏi bên lề](aside) mở ngay trong cửa sổ nổi trên màn hình rộng từ 768 px.

## Cần biết {#good-to-know}

- Khung đã chuyển giữ nguyên trạng thái: tệp đang mở, terminal đang chạy, đồ thị đã tải. Tab của nó giữ tiêu điểm bàn phím. Terminal không bao giờ nhận bàn phím cho đến khi bạn bấm vào nó.
- Bảng không có khung nào sẽ bị ẩn. Đồ thị Git, Kế hoạch và Artifact chỉ hiện khi có nội dung để hiển thị. Đồ thị Git cần thư mục git.
- Bố cục được lưu theo từng trình duyệt. Bảng bên và bảng dưới mở lại ở tab bạn chọn lần trước, kể cả sau khi tải lại trang.
- **Đặt lại bố cục** khôi phục bố cục mặc định và quên các tab đã ghi nhớ. Nó không đổi kích thước.
- Trên điện thoại không có gắn bảng: bộ chuyển khung mở ở khung bạn dùng lần trước.
