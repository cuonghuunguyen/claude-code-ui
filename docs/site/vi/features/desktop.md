# Ứng dụng desktop (thử nghiệm) {#desktop-app}

::: warning Thử nghiệm
Ứng dụng desktop còn mới. Bộ cài **chưa được ký** bằng chứng chỉ mua và **chưa được thử bằng tay** trên mọi hệ thống. Có thể còn lỗi vặt, hãy báo lại. Gói npm (`claude-code-ui`) vẫn là cách chính để chạy claude-ui.
:::

Ứng dụng desktop là một cửa sổ bao quanh cùng giao diện web, dựng bằng [Electron](https://www.electronjs.org). Nó tự chạy daemon cho bạn, nên bạn không cần Node.js hay terminal.

## Cài đặt {#install}

Tải bộ cài cho hệ thống của bạn từ bản phát hành `desktop-v` mới nhất trên [trang releases](https://github.com/cuonghuunguyen/claude-code-ui/releases):

| Hệ thống | Bộ cài |
| --- | --- |
| macOS (Apple silicon, Intel) | `.dmg` |
| Windows | `-setup.exe` |
| Linux | `.AppImage` hoặc `.deb` |

Lần chạy đầu cần thêm một bước vì bản dựng chưa được ký:

- **macOS:** bấm chuột phải (Control-click) vào ứng dụng, **Open**, **Open**. Hoặc System Settings › Privacy & Security › **Open Anyway**. Chỉ một lần. Hãy kéo ứng dụng vào Applications trước: chạy thẳng từ DMG hoặc Downloads, macOS chạy một bản sao chỉ đọc và ứng dụng sẽ yêu cầu bạn di chuyển nó.
- **Windows:** SmartScreen hiện "Windows protected your PC": **More info** › **Run anyway**.
- **Linux:** AppImage: `chmod +x Claude-UI_*.AppImage`, rồi chạy. `.deb`: `sudo apt install ./Claude-UI_*.deb`.

## Cách hoạt động {#how-it-works}

- Nếu một daemon claude-ui đã chạy trên máy này, ứng dụng mở giao diện của nó trong cửa sổ riêng. Nếu không, ứng dụng tự khởi động daemon của mình, kèm Node.js đóng gói sẵn. Claude Agent SDK và `claude` CLI được tải ở lần chạy đầu (khoảng 14 giây ở lần chạy đầu trong một lần thử trên macOS) và được kiểm tra; các lần sau dưới một giây.
- Đóng cửa sổ thì ứng dụng ẩn xuống khay hệ thống. **Quit** (<kbd>Cmd</kbd>+<kbd>Q</kbd> hoặc menu khay) chỉ dừng daemon do ứng dụng khởi động. Daemon đó cũng kết thúc khi ứng dụng bị crash.
- Liên kết tới trang khác mở bằng trình duyệt mặc định. Liên kết `claude-ui://` mở ứng dụng.
- Ứng dụng tự cập nhật: kiểm tra 10 giây sau khi khởi động và từ mục khay **Check for updates**, hỏi trước khi tải, dừng daemon của nó, cài rồi mở lại. `.deb` của Linux không tự cập nhật; trình quản lý gói làm việc đó.
- **Từ bản 1.11.1 trở về trước:** các bản đó không tự cập nhật lên ứng dụng hiện tại. Hãy gỡ bản cũ rồi cài bản mới. Cài đặt, dự án và phiên của bạn vẫn còn.

## Cần biết {#good-to-know}

- Ứng dụng desktop mang theo Chromium riêng, nên giao diện giống nhau trên mọi hệ thống.
- Lượt vừa xong được báo bằng thông báo dự phòng của daemon, không phải thông báo riêng của ứng dụng.
