# Dự án & worktree

**Dự án** là một thư mục bạn làm việc trong đó. Phiên mới bắt đầu trong một dự án.

![Hộp thoại Mở dự án với các dự án gần đây](/screenshots/open-project.png)

## Cách mở dự án {#how-to-open-a-project}

1. Bấm **Mở dự án** (biểu tượng thư mục cạnh **Dự án** trong thanh bên).
2. Chọn một dự án gần đây, duyệt đến một thư mục, hoặc gõ đường dẫn.
3. Dự án hiện trong thanh bên. Bắt đầu một phiên trong đó.

## Dự án mới và Sao chép kho mã {#new-project-and-clone}

Chip dự án của phiên mới liệt kê **Mở dự án…**, **Dự án mới…** và **Sao chép kho mã…** dưới các dự án. [Bảng lệnh](palette) có **Dự án mới…** và **Sao chép kho mã…**. Cả hai dùng hộp thoại Mở dự án với một biểu mẫu thay cho **Mở**.

1. Chọn thư mục cha trong trình duyệt thư mục (bấm vào một thư mục để đi vào; không có gì được mở) và Side nơi tạo nó.
2. **Dự án mới:** nhập **Tên**. **Khởi tạo kho git** được bật sẵn. Thư mục được tạo và `git init` chạy.
3. **Sao chép kho mã:** nhập URL kho (https, http, ssh, git hoặc dạng scp). Tên tự điền từ URL; sửa nếu muốn. Dòng dưới biểu mẫu hiện tiến trình của `git clone`. **Hủy** dừng nó và để lại thư mục dở.
4. Dự án mới mở cùng một phiên mới.

Ghi chú:

- Việc chạy trên Side đã chọn, với thiết lập git riêng của nó. Side chạy claude-ui cũ hơn sẽ báo cần cập nhật.
- Một lần clone thuộc về daemon: đóng trình duyệt không dừng nó, và dự án được thêm khi nó kết thúc. Hộp thoại bỏ qua <kbd>Esc</kbd> và bấm ra ngoài khi clone đang chạy.
- git không thể hỏi mật khẩu hay host key. Lần clone cần chúng sẽ thất bại kèm gợi ý: dùng credential helper, ssh-agent hoặc `known_hosts`.
- Đường dẫn cục bộ hoặc URL `file://` chỉ dùng được trong các thư mục gốc cho phép.

## Cách gỡ dự án {#how-to-remove-a-project}

- Mở menu của dự án trong thanh bên và chọn **Gỡ khỏi danh sách (giữ tệp)**.
- Thao tác này chỉ ẩn dự án. Tệp và lịch sử phiên vẫn còn.

## Tên và biểu tượng riêng {#custom-names-and-icons}

Một dự án có thể có tên và biểu tượng riêng của bạn.

1. Mở menu của dự án trong thanh bên và chọn **Đổi tên và biểu tượng…**.
2. Gõ tên (tối đa 60 ký tự), rồi chọn một emoji hoặc một ảnh. Ảnh được cắt thành hình vuông: kéo ảnh để di chuyển.
3. Lưu. **Đặt lại** xóa cả hai.

Tên thay cho tên thư mục ở mọi nơi dự án được nhắc đến: thanh bên, chip nhóm tab, bảng lệnh, trang Focus và các hộp thoại. Biểu tượng thay cho chữ cái của avatar dự án và hiện trên chip nhóm tab. Tên thư mục vẫn tìm ra dự án trong bộ lọc thanh bên và vẫn đứng đầu trình duyệt thư mục của Mở dự án. Dòng worktree giữ tên nhánh hoặc tên thư mục.

Một máy (máy này, distro WSL, container hoặc máy chủ SSH) cũng có thể có tên và biểu tượng: **Cài đặt › Môi trường**, nút bút chì ở dòng của nó. Tên hiện trong huy hiệu môi trường, trong chữ chỉ nơi của tab và trong các danh sách của Mở dự án. Chúng được lưu trong daemon và áp dụng cho mọi trình duyệt.

## Không gian làm việc {#workspaces}

**Không gian làm việc** là một nhóm dự án có tên. Dùng nó để chỉ thấy các dự án của một công việc.

![Menu không gian làm việc mở ở đầu thanh bên: All, hai không gian làm việc và mục tạo mới](/screenshots/workspaces.png)

1. Bấm nút ở đầu thanh bên (đang ghi **Tất cả**) và chọn **Không gian làm việc mới…**.
2. Nhập tên, chọn emoji nếu muốn, đánh dấu các dự án và bấm **Lưu**.
3. Đổi bằng chính nút đó, bằng <kbd>Ctrl/Cmd+Alt+O</kbd>, hoặc bằng **Đổi không gian làm việc…** trong [bảng lệnh](palette).

Một dự án có thể nằm trong nhiều không gian làm việc. **Tất cả** hiện mọi dự án. Không gian làm việc đổi thanh bên và danh sách dự án của phiên mới; phiên ở không gian khác vẫn chạy và vẫn hiện ở trang Focus và thông báo. Dự án bạn mở, tạo hoặc sao chép sẽ vào không gian đang mở. **Sửa *tên*…** trong menu để đổi hoặc xóa; xóa vẫn giữ dự án và phiên. Danh sách được lưu trong daemon và dùng cho mọi trình duyệt.

## Worktree {#worktrees}

**Worktree** là một bản checkout git bổ sung của cùng kho mã, trên nhánh riêng. Dùng nó để Claude làm việc trên một nhánh mà không động đến bản checkout chính của bạn.

### Tạo worktree {#create-a-worktree}

1. Rê chuột lên dòng dự án và bấm nút thêm nhánh **Tạo worktree** (hoặc chạy "Worktree mới…" trong [bảng lệnh](/vi/features/palette), hoặc chọn **Tạo worktree…** trong menu dự án).
2. Chọn nguồn của nhánh:
   - **Ticket**: chọn một ticket Jira (ticket đang mở của bạn hiện trước; gõ một key, từ trong phần tóm tắt, hoặc dán liên kết ticket hoặc liên kết pull request có nhánh mang tên ticket). Tên nhánh lấy từ ticket, ví dụ `bugfix/PRJ-123-login-fails`; bạn có thể sửa. Nếu nhánh có key đó đã tồn tại, hãy **Checkout** nó thay vì tạo mới. Thiết lập Jira trong [Cài đặt › Jira](/vi/reference/settings#jira).
   - **Nhánh**: checkout một nhánh local hoặc remote có sẵn. Nhánh chỉ có ở remote sẽ được tạo nhánh local cùng tên theo dõi nó. Không chọn được nhánh đang được checkout trong worktree khác. Dán liên kết pull request (GitHub, GitLab, Bitbucket Server) để liệt kê nhánh mà nó được mở từ đó, hoặc liên kết hay key ticket để liệt kê các nhánh đặt tên theo ticket.
   - **Tên**: gõ tên bất kỳ. `Fix Login Ü` thành nhánh `fix-login-u`; `feat/x` giữ nguyên `feat/x`.
3. Với nhánh mới, **Nhánh gốc** chọn điểm bắt đầu (mặc định: nhánh mặc định của remote, ví dụ `origin/main`).
4. Hộp thoại hiện nhánh và thư mục của nó (`.claude/worktrees/<branch with / replaced by ->`). Bấm **Tạo**. Một tab phiên mới mở trong worktree.

Worktree mới cũng nhận các tệp bị gitignore mà tệp `.worktreeinclude` ở gốc bản checkout chính liệt kê (cú pháp `.gitignore`), ví dụ `.env`. Một tệp chỉ được sao chép khi có mẫu khớp và git bỏ qua nó. Việc sao chép dừng ở 2 GiB hoặc 50.000 tệp mỗi worktree, kèm cảnh báo trong nhật ký daemon. Liên kết không bao giờ được sao chép.

Tóm tắt ticket dài sẽ được rút ngắn, nên tên được tạo luôn hợp lệ. Lỗi chỉ hiện với tên do bạn gõ hoặc sửa. Tên thư mục dài tối đa 64 ký tự, kể cả khi bạn checkout nhánh có sẵn bằng tab **Nhánh**.

**Shift+click** vào nút, hoặc chọn **Worktree mới** trong menu dự án, để tạo ngay một worktree với tên tự tạo.

### Nhóm kho gộp {#merged-repository-group}

Một kho mở trên nhiều Side hiện thành một nhóm trong thanh bên. Dòng chỉ hiện nhánh. Ở **Nhóm theo › Worktree** biểu tượng cho biết loại (ngôi nhà: checkout chính, nhánh: worktree) và, trong nhóm gộp, Side; tooltip có Side, loại, tên nhánh đầy đủ và đường dẫn. Checkout chính của mọi Side nằm trước. Worktree chưa có phiên chiếm một dòng; bấm vào mở phiên mới trong đó.

- Menu nhóm có **Cài đặt dự án · *Side*…** và **Tạo worktree · *Side*…** cho từng Side. Dòng chính của mỗi Side có **Tạo worktree…** và **Dọn dẹp** riêng. Nút **+ worktree** dùng Side đầu tiên; nhãn của nó nêu tên Side đó.
- **Dọn dẹp** từ nhóm bao gồm worktree và worker của mọi Side ([Dọn dẹp](clean-up)).
- Hộp thoại Tạo worktree nêu Side ở chân khi kho nằm trên nhiều Side.
- Với **Nhóm theo › Dự án** các phiên được liệt kê phẳng. Phiên không nằm trên máy này hiện huy hiệu Side sau tiêu đề và nhánh; tooltip nêu Side.
- Thanh tab nhóm tương tự: với nhóm tab **Theo dự án**, một nhóm chứa các tab của kho trên mọi Side, và mỗi tab hiện huy hiệu Side thay cho biểu tượng (xem [Phiên và tab](sessions#tabs)). **Gộp các phía của một kho** trong tùy chọn thanh bên tắt việc này cho cả thanh bên và thanh tab.

Chip **Chạy phiên trong** của phiên mới gọi bản checkout chính là **Worktree chính**. Mục cuối, **Tạo worktree**, tạo worktree ngay với tên tự tạo.

Để xóa nhiều worktree cùng lúc, xem [Dọn dẹp](/vi/features/clean-up). Để xóa một worktree, bấm biểu tượng thùng rác của nó (trên điện thoại: menu của nó › **Xóa worktree…**). Hộp thoại mở ngay với **Đang kiểm tra…**. Sau khi bạn xác nhận, dòng hiện **Đang gỡ…** trong khi việc gỡ chạy nền.

Menu của dòng dự án và của dòng worktree có **Sao chép đường dẫn**.

## Nút ở đầu mục Dự án {#projects-header-buttons}

| Nút | Tác dụng |
| --- | --- |
| Mở dự án | Thêm một dự án. |
| Chọn phiên đang dùng | Cuộn thanh bên đến phiên bạn đang xem. |
| Mở rộng tất cả / Thu gọn tất cả | Mở hoặc đóng mọi dự án (desktop). |
| Tùy chọn thanh bên (`⋯`) | Bố cục, chỉ hiện phiên cần chú ý, và nhiều hơn nữa. |

## Lựa chọn gần nhất của dự án {#last-choice-of-a-project}

Dự án nhớ Engine, model và effort của phiên bạn tạo gần nhất trong đó, và phiên mới bắt đầu với các giá trị này. Thứ tự, khớp đầu tiên thắng: giá trị bạn chọn trong phiên mới, ghi đè của Dự án (Cài đặt dự án), lựa chọn gần nhất của dự án, Engine bạn dùng gần nhất ở bất kỳ đâu. Model hoặc effort chỉ áp dụng cho đúng Engine của nó. Lựa chọn gần nhất không bao giờ được ghi vào ghi đè của Dự án, và worktree tính cho checkout chính của nó. Daemon giữ tối đa 200 dự án cho mỗi Side, với tối đa 20 Side, và bỏ dự án lâu không dùng nhất.

## Cần biết {#good-to-know}

- Bạn chỉ mở được các thư mục nằm trong **roots** cho phép (mặc định: thư mục home của bạn). Xem [`--roots`](/vi/reference/cli).
- Thư mục chỉ có phiên từ CLI `claude` hiện là **dự án gần đây** cho đến khi bạn mở chúng.
- Worktree dưới `.claude/worktrees/` có thể được gỡ từ đây, và mọi worktree liên kết nằm trong roots cũng vậy (trừ worktree bị khóa hoặc là symlink), kể cả worktree tạo thủ công. Trước khi gỡ, ứng dụng cho bạn biết sẽ mất bao nhiêu thay đổi chưa commit và bao nhiêu commit.
- Gỡ worktree sẽ xóa nhánh mà claude-code-ui đã tạo cho nó (từ **Ticket**, **Tên**, tên tự tạo hoặc một worker). Nhánh bạn checkout bằng **Nhánh**, hoặc tự tạo, vẫn còn; [Dọn dẹp](/vi/features/clean-up) đề nghị xóa nó khi đã được merge.
- Với WSL, Docker hoặc máy chủ SSH, **Mở dự án** cũng cho phép bạn chọn một môi trường. Xem [WSL, Docker & SSH](/vi/features/wsl-docker).
