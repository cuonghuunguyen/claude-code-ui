---
layout: home
title: claude-code-ui · Workbench cục bộ cho Claude Code và OpenCode
titleTemplate: false
description: Giao diện web, GUI và web IDE mã nguồn mở cho Claude Code và OpenCode. Một workbench ưu tiên cục bộ để chạy cả hai song song, điều phối worker, xem lại mọi thay đổi, từ trình duyệt hoặc điện thoại. Không đám mây, không telemetry.

hero:
  name: claude-code-ui
  text: Một workbench cho các agent lập trình của bạn
  tagline: Claude Code và OpenCode trong một giao diện, cùng prompt, quyền, Rewind và điều phối. Mọi thứ chạy trên máy của bạn, và bạn truy cập từ trình duyệt hoặc điện thoại.
  actions:
    - theme: brand
      text: Cài đặt trong 30 giây
      link: /vi/guide/install
    - theme: alt
      text: Tham quan nhanh
      link: /vi/guide/tour
    - theme: alt
      text: GitHub
      link: https://github.com/cuonghuunguyen/claude-code-ui

features:
  - title: Hai engine, một giao diện
    details: Chọn Claude Code hoặc OpenCode cho từng phiên. Cùng dòng thời gian, quyền và Rewind.
    link: /vi/features/opencode
  - title: Một đội, không chỉ một cuộc chat
    details: Một coordinator chạy các worker song song; engine nào cũng có thể điều phối hoặc làm worker. Còn có inline task và fork.
    link: /vi/features/orchestration
  - title: Trả lời từ mọi nơi
    details: Trang Focus, thông báo đẩy và ứng dụng trên điện thoại cho thấy việc đang chờ bạn.
    link: /vi/features/focus
  - title: Xem lại mọi thay đổi
    details: Diff, lịch sử cục bộ, đồ thị git, tệp và terminal nằm cạnh khung chat.
    link: /vi/features/changes
  - title: Agent biết minh họa
    details: Biểu đồ, sơ đồ và widget hiện ngay trong câu trả lời.
    link: /vi/features/visualize
  - title: Của bạn, và riêng tư
    details: Addon cài từ git. Không đám mây, không relay, không telemetry.
    link: /vi/features/addons
---

## Cài đặt trong 30 giây {#30-second-install}

Bạn cần Node.js 22+ và Claude Code đã đăng nhập (`claude login`).

1. Cài và khởi động:
   ```sh
   npm install -g claude-code-ui
   claude-ui
   ```
2. Lệnh in ra một liên kết và mã QR. Mở liên kết.
3. Thêm trình khởi chạy: **Cài đặt › Trình khởi chạy › Lối tắt khởi chạy** đưa Claude UI vào menu Start (Windows), Applications (macOS) hoặc menu ứng dụng (Linux). Lần sau mở từ đó, không cần terminal.

Chỉ muốn thử? `npx claude-code-ui` chạy mà không cần cài. [Chi tiết hơn](/vi/guide/install).

Hoặc để AI assistant cài giúp. Dán câu này vào Claude Code:

```text
Install claude-code-ui by following https://claudecodeui.cuonghuunguyen.app/install.md
```

<img class="only-light" src="/screenshots/workspace-light.png" alt="claude-code-ui: dự án và phiên ở bên trái, một phiên ở giữa, bảng thay đổi ở bên phải">
<img class="only-dark" src="/screenshots/workspace-dark.png" alt="claude-code-ui ở chế độ tối">

::: info Không chính thức
claude-code-ui là dự án cộng đồng. Dự án không do Anthropic tạo ra và không liên kết với Anthropic.
:::
