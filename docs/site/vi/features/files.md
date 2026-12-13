# Tệp

Khung **Tệp**: cây tệp và một trình soạn thảo đơn giản cho thư mục của phiên. Mặc định nó nằm ở bảng bên; nó cũng có thể là tab trong vùng chính (xem [Khung & bố cục](/vi/features/panes)).

![Cây tệp với cart.ts mở trong trình soạn thảo](/screenshots/files.png)

## Cách dùng {#how-to-use}

1. Mở bảng bên và chọn **tệp** (hoặc nhấn <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd>).
2. Bấm một tệp trong cây để mở nó trong tab trình soạn thảo.
3. Sửa tệp và nhấn <kbd>Ctrl</kbd>+<kbd>S</kbd> (<kbd>⌘</kbd> <kbd>S</kbd> trên Mac) để lưu.
4. Để tìm tệp theo tên, nhấn <kbd>Ctrl</kbd>+<kbd>P</kbd> (**Mở tệp**).

## Chế độ xem tệp {#file-view}

- Cây hiện biểu tượng loại tệp và dấu trạng thái git (đã sửa, đã thêm, chưa theo dõi…) cho từng tệp. Tệp trong kho mã lồng nhau hoặc submodule nhận dấu của kho mã riêng của nó. Thư mục kho mã hiện biểu tượng kho mã và submodule hiện biểu tượng lưu trữ; cả hai đều không nhận một chữ `U` đơn lẻ từ kho mã cha. Bấm chuột phải vào một mục để chọn **Xem thay đổi** hoặc **Xem đồ thị**: chúng chuyển [bộ chọn kho mã](/vi/features/changes#repositories) của Thay đổi và Git graph.
- Các tab đang mở và chỉnh sửa chưa lưu được khôi phục sau khi tải lại trang.
- Một cú bấm đơn mở **tab xem trước** (tiêu đề in nghiêng); cú bấm đơn tiếp theo thay thế nó. Bấm đúp vào tab hoặc dòng trong cây, hoặc sửa tệp, để giữ nó mở.
- Đường dẫn breadcrumb và dấu chưa lưu (●) nằm phía trên trình soạn thảo. Tệp Markdown có thể hiện bản xem trước đã dựng. Tệp `.html` hoặc `.htm` có nút chuyển **Nguồn** và **Xem trước** (xem [Xem trước HTML](#html-preview)).
- Bản xem trước Markdown hiện bảng với chiều cao đầy đủ; bản xem trước cuộn được. Một phần `<details>` hiện dưới dạng thẻ có thể thu gọn với mũi tên; nó đóng trừ khi có `open`.
- Tệp nhị phân và tệp rất lớn hiện thông báo rõ ràng thay vì mở.
- **Lọc tệp** và `@` trong hộp prompt cũng tìm tệp bên trong kho mã lồng nhau và submodule.
- Khi chưa mở tệp nào, cây chiếm toàn bộ tab. Từ chiều rộng bảng 672px, cây nằm cạnh trình soạn thảo; hẹp hơn thì nó là ngăn kéo (nút **Tệp** hoặc <kbd>Ctrl</kbd>+<kbd>\\</kbd>).

## Hộp thoại tệp {#file-dialog}

Bấm **Tách ra** trong tab Tệp để mở cây, các tab và trình soạn thảo trong một hộp thoại lớn. Đó là cùng một trạng thái: tab đang mở, chỉnh sửa chưa lưu, con trỏ và lịch sử hoàn tác được giữ nguyên, và cả khi quay lại (**Mở trong trình soạn thảo**).

Thẻ **Read** trong dòng thời gian, đường dẫn tệp trong câu trả lời của Claude (`src/cart.js:12`) và **Mở trong hộp thoại tệp** trong menu cây sẽ mở tệp tại đó, ở đúng dòng. Tên tệp đứng một mình trong câu trả lời của Claude (`cart.js`) mở tệp khớp của dự án; việc khớp không phân biệt hoa thường. Khi nhiều tệp khớp, bộ chọn tệp mở ra đã lọc theo tên đó. Không khớp thì hiện thông báo **Không tìm thấy tệp**.

## Menu cây tệp {#file-tree-menu}

Bấm chuột phải (nhấn giữ, hoặc <kbd>Shift</kbd>+<kbd>F10</kbd>) vào tệp hoặc thư mục:

| Mục | Tác dụng |
| --- | --- |
| **Tệp mới…**, **Thư mục mới…** | Tạo trong thư mục đó. Các mục tương tự có trong menu của khoảng trống trong cây. |
| **Đổi tên** (<kbd>F2</kbd>), **Nhân bản** | Đổi tên hoặc sao chép tệp. |
| **Xóa** (<kbd>Delete</kbd>) | Xóa sau khi bạn xác nhận. |
| **Cắt**, **Sao chép**, **Dán** | Di chuyển hoặc sao chép tệp và thư mục. Xem [Sao chép, cắt, dán và kéo thả](#copy-cut-paste-and-drag). |
| **Sao chép đường dẫn**, **Sao chép đường dẫn tương đối** | Sao chép đường dẫn. |
| **Hiện trong Finder** (**Hiện trong File Explorer** trên Windows, **Mở thư mục chứa tệp** trên Linux) | Hiện tệp hoặc thư mục trong trình quản lý tệp của máy chạy claude-code-ui. |
| **Mở bằng** *trình soạn thảo* | Mở tệp hoặc thư mục trong VS Code, Cursor hoặc IntelliJ IDEA, khi máy đó đã cài. |
| **Mở bằng ứng dụng mặc định** | Mở tệp bằng ứng dụng mà hệ thống chọn cho loại tệp đó. Không dùng cho thư mục. |
| **Mở trong tab** | Chuyển tệp thành tab riêng cạnh phiên của nó (cũng có thể bấm chuột giữa vào dòng). Xem [Khung & bố cục](/vi/features/panes#one-file-or-one-artifact-as-a-tab). |
| **Thêm vào prompt** | Chèn tệp vào hộp prompt dưới dạng @mention. |
| **Tải xuống** | Lưu tệp, hoặc một thư mục thành `<tên>.zip` (thư mục là mục trên cùng; liên kết được lưu thành liên kết, không bao giờ đi theo), vào thư mục tải xuống của trình duyệt. Chỉ cho tệp hoặc thư mục của [môi trường](/vi/features/wsl-docker) SSH hoặc container. Mọi thứ của máy này hoặc của distro WSL đã nằm sẵn trên máy này. Giới hạn: 512 MiB tệp và 10.000 mục; không lưu gì khi vượt giới hạn hoặc đọc lỗi. Trình duyệt đọc từng phần 1 MiB. |

### Mở trong trình quản lý tệp, trình soạn thảo hoặc ứng dụng mặc định {#open-in-the-file-manager-an-editor-or-the-default-app}

Ba mục **Hiện trong…**, **Mở bằng** và **Mở bằng ứng dụng mặc định** khởi động một chương trình trên máy chạy claude-code-ui, không phải trên máy của trình duyệt. Chúng hiển thị ở mọi trình duyệt đã ghép nối (điện thoại, địa chỉ Tailscale hoặc LAN cũng vậy) cho tệp nằm trên máy đó hoặc trong một [môi trường](wsl-docker) WSL. Nếu không ai nhìn màn hình máy đó, bạn không thấy gì xảy ra. Môi trường Docker hay SSH không có chúng. Trình duyệt không chạy trên máy đó hiện **Mở thư mục chứa tệp** thay cho tên trình quản lý tệp. Trên Linux, **Mở thư mục chứa tệp** mở thư mục mà không chọn tệp. Các mục này cũng có trong menu của các hàng ở Thay đổi. Bảng lệnh có **Mở trong trình quản lý tệp** (không có phím mặc định) cho tệp đang mở, hàng đang chọn ở Thay đổi hoặc thư mục của phiên. **Cài đặt › Tệp & Git › Mở bằng ứng dụng** có thể thêm lệnh trình soạn thảo của riêng bạn.

## Xem trước HTML {#html-preview}

Tab tệp `.html` hoặc `.htm` có hai nút phía trên trình soạn thảo: **Nguồn** (mặc định) và **Xem trước**. Lựa chọn áp dụng cho từng tab và còn lại sau khi tải lại.

- Bản xem trước hiện tệp đã lưu: hãy lưu để thấy chỉnh sửa. Nó chạy trong cùng sandbox với trang artifact: script nội tuyến chạy, yêu cầu mạng, script từ xa và liên kết bị chặn.
- Ảnh, style và script nằm cạnh trang được tải khi trang nằm trong thư mục dự án. Trang nằm ngoài thư mục đó hiện một mình.
- Cũng dùng được cho tệp của [môi trường](/vi/features/wsl-docker) WSL, Docker hoặc SSH.
- Nhảy tới một dòng (kết quả tìm kiếm) chuyển tab về **Nguồn**. Tệp trên 16 MiB không có bản xem trước.

## Mở tệp theo đường dẫn {#open-a-file-by-path}

**Mở tệp theo đường dẫn…** (bảng lệnh, không có phím tắt mặc định, và một nút ở tab Phiên mới) hỏi một đường dẫn tuyệt đối và mở nó thành tab tệp không thuộc phiên nào. Dùng được cho tệp trong dự án và cho mọi tệp bên ngoài.

- Tab không có thao tác của phiên: không có **Thêm vào prompt**, **Trích dẫn** hay <kbd>Alt</kbd>+<kbd>K</kbd>. Breadcrumb hiện dưới dạng văn bản.
- Tệp ngoài các thư mục cho phép ([`--roots`](/vi/reference/cli)) hỏi trước: "Mở tệp ngoài các thư mục cho phép?". **Mở chỉ đọc** mở nó với huy hiệu **Chỉ đọc** và không có **Lưu**. Quyền này kéo dài đến khi claude-ui khởi động lại. Sau đó tab hỏi lại.
- Chỉ trình duyệt trên máy chạy claude-ui mới mở được tệp ngoài các thư mục cho phép. Điện thoại hoặc trình duyệt từ xa nhận lỗi.
- Thư mục bị từ chối. Xem trước ảnh, media và HTML không dùng được cho tệp ngoài các thư mục cho phép. Đường dẫn UNC và thiết bị bị từ chối.
- Từ terminal, `claude-ui open <tệp>` làm như vậy (xem [Tham số CLI](/vi/reference/cli)).

## Sao chép, cắt, dán và kéo thả {#copy-cut-paste-and-drag}

- **Sao chép** hoặc **Cắt** một hàng (menu, <kbd>Ctrl</kbd>+<kbd>C</kbd> hoặc <kbd>Ctrl</kbd>+<kbd>X</kbd>; <kbd>⌘</kbd> trên Mac), rồi **Dán** vào một thư mục (menu trên thư mục hoặc trên vùng trống của cây, <kbd>Ctrl</kbd>+<kbd>V</kbd>). Hàng đã cắt bị làm mờ cho đến khi bạn dán.
- Kéo một hàng vào một thư mục để di chuyển. Luôn có câu hỏi trước ("Di chuyển … vào …?"). Giữ <kbd>Alt</kbd> (<kbd>Option</kbd> trên Mac) để sao chép.
- Hoạt động giữa các [môi trường](wsl-docker): sao chép tệp trên máy của bạn rồi dán vào một distro WSL, container hoặc máy SSH. Dữ liệu đi qua trình duyệt, mỗi lần 1 MiB. Hộp thoại khi đó hỏi "Sao chép … vào … trên *môi trường*?".
- Tệp và thư mục kéo từ hệ thống vào cây được tải lên. Tệp dán từ clipboard của hệ thống cũng được tải lên. Thư mục dán từ clipboard của hệ thống bị từ chối; hãy kéo thả nó.
- Tên đã có ở đích sẽ hỏi: **Thay thế**, **Bỏ qua** hoặc **Giữ cả hai** ("tên copy.đuôi"), kèm **Áp dụng cho tất cả** khi còn xung đột. **Thay thế** lưu tệp bị thay vào [Lịch sử cục bộ](timeline#local-history-file-timeline).
- Dòng tiến trình "Đang sao chép 12/340 tệp" kèm **Hủy** hiển thị khi sao chép lâu. Hủy không để lại gì. Giới hạn: 10.000 mục và 512 MiB mỗi lần dán. Liên kết không được sao chép giữa các máy.

## Tìm trong tệp

<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> (<kbd>⌘</kbd> <kbd>Shift</kbd> <kbd>F</kbd> trên Mac, hoặc **Tìm trong tệp** trong bảng lệnh) tìm văn bản trong các tệp của dự án bằng `git grep`, nên cần cài git. Văn bản đang chọn trong trình soạn thảo hoặc ô nhập sẽ thành từ khóa.

- Kết quả nhóm theo tệp, kèm hai dòng ngữ cảnh và phần khớp được đánh dấu. <kbd>Enter</kbd> hoặc nhấp chuột mở kết quả tại đúng dòng.
- Nút regex chuyển sang biểu thức chính quy (tương thích Perl, như `git grep -P`: `\d`, `\w` và `\b` dùng được; git không hỗ trợ PCRE sẽ báo). **Tệp cần tìm** nhận mẫu như `*.ts, *.tsx`.
- Dự án git bỏ qua tệp bị ignore; nút con mắt bao gồm chúng. Thư mục không phải dự án git tìm tất cả, kể cả tệp bị ignore, và nút này sẽ ẩn chúng.
- <kbd>↑</kbd> và <kbd>↓</kbd> trong các ô gọi lại lần tìm trước; trong danh sách kết quả (<kbd>Tab</kbd>) chúng di chuyển giữa các kết quả.
- Tìm kiếm dừng sau 5 giây, 200 tệp hoặc 2000 kết quả và sẽ báo. Tệp nhị phân bị bỏ qua.

### Thay thế trong tệp {#replace-in-files}

Mũi tên bên trái ô tìm kiếm (**Bật/tắt thay thế**) hiện ô **Thay thế**. Nhập văn bản mới; mỗi kết quả hiện bản cũ và bản mới.

- Khi bật regex, `$1`, `$<name>`, `$&` và `$$` dùng được trong phần thay thế. Khi tắt regex, văn bản được dùng nguyên văn. Mẫu hoặc phần thay thế không hợp lệ báo lỗi và không ghi gì.
- Bỏ chọn từng kết quả, hoặc cả tệp, để loại ra. **Thay thế tất cả** ghi mọi kết quả được chọn; **Thay thế trong tệp này** (<kbd>Ctrl</kbd>+<kbd>Enter</kbd> trong danh sách) ghi một tệp. Sau đó tìm kiếm chạy lại.
- Một tệp bị bỏ qua, kèm lý do, khi nó đổi trên đĩa sau lần tìm, có thay đổi chưa lưu trong tab trình soạn thảo, không phải văn bản UTF-8 hoặc lớn hơn 8 MiB. Kiểu xuống dòng, BOM và dòng mới cuối tệp được giữ nguyên.
- **Hoàn tác** dưới phần tóm tắt khôi phục các tệp trong một bước khi chúng chưa đổi từ đó. Nội dung cũ của mỗi tệp cũng nằm trong [Lịch sử cục bộ](timeline#local-history-file-timeline).

## Phím {#keys}

| Phím | Ở đâu | Tác dụng |
| --- | --- | --- |
| <kbd>Ctrl</kbd>+<kbd>P</kbd> | Mọi nơi | Mở tệp theo tên. <kbd>Ctrl</kbd>+<kbd>Enter</kbd> trong danh sách sẽ chèn `@path` vào prompt thay vì mở. |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | Mọi nơi | Tìm trong tệp |
| <kbd>Ctrl</kbd>+<kbd>S</kbd> | Trình soạn thảo | Lưu |
| <kbd>Alt</kbd>+<kbd>K</kbd> | Trình soạn thảo | Chèn tệp và các dòng đã chọn vào hộp prompt (<kbd>⌥</kbd> <kbd>K</kbd> trên Mac) |
| <kbd>Ctrl</kbd>+<kbd>\\</kbd> | Mọi nơi | Hiện hoặc ẩn cây tệp |

## Cần biết {#good-to-know}

- Ảnh và video mở dưới dạng bản xem trước. Tệp SVG chuyển đổi được giữa xem trước và văn bản (**Hiện bản xem trước**).
- Nếu tệp thay đổi trên đĩa trong khi bạn đang sửa, bạn chọn: tải lại hoặc ghi đè.
- Trình duyệt cảnh báo trước khi bạn rời trang khi còn thay đổi chưa lưu.
- Cây tệp và trình soạn thảo chỉ mở tệp nằm trong roots cho phép. Xem [`--roots`](/vi/reference/cli). **Mở tệp theo đường dẫn…** có thể đọc một tệp ngoài đó, ở chế độ chỉ đọc.
