# Chế độ thảo luận {#discussion-mode}

Thảo luận các phần của một câu trả lời trong các cuộc chat bên lề, rồi gửi quyết định về phiên dưới dạng một lượt. Phiên vẫn tiếp tục làm việc trong lúc đó.

![Một câu trả lời với hai điểm: một điểm đã có kết quả, một điểm còn mở](/screenshots/discussion.png)

## Cách dùng {#how-to-use}

1. Bấm **Thảo luận** trên một câu trả lời (nhãn trong hàng thao tác của câu trả lời), hoặc chọn văn bản trong câu trả lời rồi bấm **Thảo luận**. Nhãn mở một **điểm** trên toàn bộ câu trả lời. Văn bản được chọn mở một điểm trên đoạn đó.
2. Một điểm là một [câu hỏi bên lề](aside) được fork tại tin nhắn mới nhất của phiên. Nhập câu hỏi trong cửa sổ nổi của nó. Tin nhắn đầu tiên tạo ra điểm.
3. Thêm các điểm khác trên các phần khác của cùng câu trả lời. Một bảng thảo luận dưới câu trả lời liệt kê chúng, mỗi điểm một dòng, kèm trạng thái và kết quả.
4. Bấm **Xong** trong cửa sổ nổi của điểm. Điểm viết ra **kết quả**: tối đa 3 dòng ngắn. Bấm **Sửa kết quả** để đổi nội dung, rồi **Lưu**.
5. Bấm **Kết thúc thảo luận** trong banner phía trên ô nhập prompt. Kết quả của mọi điểm được gửi về phiên dưới dạng một lượt gập. Agent trả lời lượt đó.

## Cần biết {#good-to-know}

- Sau khi kết quả được viết, **Xong** chỉ đóng cửa sổ nổi. Sau khi chat thêm trong điểm, nút hiện **Viết lại** và viết một kết quả mới. Dòng trong bảng của một điểm bạn chưa mở kể từ khi trang tải cũng đưa ra **Viết lại**.
- Điểm trên văn bản được chọn được tô sáng trong câu trả lời. Rê chuột hoặc chạm vào vùng tô sáng để xem kết quả. Điểm trên toàn bộ câu trả lời là một nhãn ở đầu bảng của nó.
- **Kết thúc thảo luận** viết trước kết quả của các điểm đang mở, rồi mới gửi. Khi agent đang chạy một lượt, lượt gửi chờ trong hàng đợi ("Thảo luận: N điểm"). **Hủy gửi** trong banner lấy nó lại.
- Một tin nhắn thường trong phiên cũng kết thúc thảo luận. Các kết quả và tin nhắn của bạn nằm trong cùng một lượt.
- **Hủy thảo luận** xóa mọi điểm và chat của chúng. Không gửi gì.
- **Bỏ qua** để một điểm ra khỏi lượt gửi. **Đưa vào** đặt nó lại. **Xóa điểm** xóa điểm và chat của nó. Xóa điểm cuối cùng sẽ xóa cuộc thảo luận.
- Kết quả bị lỗi hiện **Thử lại**. **Kết thúc thảo luận** cũng thử lại các kết quả lỗi.
- Một điểm chỉ đọc như câu hỏi bên lề, và được dặn chỉ thảo luận phần đó, không chạy lệnh làm đổi trạng thái và trả lời ngắn.
- Một phiên có một cuộc thảo luận đang mở. Bắt đầu cuộc khác trên câu trả lời khác sẽ hỏi "Kết thúc thảo luận ở câu trả lời kia trước?". **Kết thúc và bắt đầu** kết thúc cuộc đầu và bắt đầu cuộc mới.
- Sau khi gửi, bảng gập về phần đầu. **Hiện các điểm** mở nó ra.
- Đổi kết quả sau khi gửi: điểm hiện **Đã sửa sau khi gửi**. **Gửi cập nhật** gửi thêm một lượt với các điểm đã đổi.
- [Focus](focus) liệt kê các cuộc thảo luận đang mở dưới dạng "Thảo luận · N", với **Kết thúc thảo luận** (khi không có kết quả nào đang được viết) và, với cuộc đã gửi có chỉnh sửa, **Gửi cập nhật**. **Mở** cuộn đến bảng của nó.
- Thảo luận được daemon lưu lại. Chúng còn sau khi tải lại trang và khởi động lại. Nếu khởi động lại giữa lúc gửi, cuộc thảo luận trở về trạng thái mở: bấm **Kết thúc thảo luận** lần nữa. Tin nhắn bạn đã nhập được giữ lại.
- Cũng dùng được với các phiên của Side. Side giữ cuộc thảo luận và chạy các lượt của nó. Không có với Engine không thể fork (cùng giới hạn với câu hỏi bên lề).
- Các điểm không được liệt kê như phiên và không có **Giữ làm phiên**.
