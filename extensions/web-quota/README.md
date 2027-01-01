# PhoneBox Extended — Web quota (Chrome / Edge)

Tính năng thử nghiệm cho **ChatGPT Web** và **Gemini Web**, không dùng API riêng tư, không đọc cookie hay token đăng nhập. Chỉ đồng bộ số liệu **người dùng đã xác nhận** hiện trên trang Usage. Không phải công cụ tính số token tuyệt đối; không tự đếm tin nhắn hoặc dự đoán quota.

## Cài đặt một lần

1. Cập nhật PhoneBox Extended lên 0.14.1 hoặc mới hơn bằng Settings → General → Updates. Có thể tải ZIP/APK từ [Releases](https://github.com/detumjlo21/phonebox-extended/releases).
2. Tải file `PhoneBoxWebQuota-0.14.1-chromium.zip` ở bản phát hành này và giải nén vào một thư mục cố định. Mở `chrome://extensions` (Chrome) hoặc `edge://extensions` (Edge), bật Developer mode, chọn Load unpacked rồi chọn thư mục chứa `manifest.json`. Chỉ cài từ repo này, không tắt bảo mật trình duyệt. Ghim tiện ích.
3. Mở tiện ích, sao chép ID. Trong PhoneBox Settings → AI → AI quotas & CodexBar, bật **ChatGPT Web**, **Gemini Web**, dán ID vào **Web quota extension ID**, lưu. ID chỉ cấp quyền ghi số liệu vào một endpoint trên localhost, không cấp quyền đọc cài đặt, camera hoặc điều khiển PC. Nếu dùng một cổng khác 8765, điền cổng trong tiện ích.
4. Trên trang điện thoại, thêm widget **AI quotas** hoặc sửa Providers của widget đang dùng, chọn cả hai nguồn; có thể chọn List. Vẫn giữ Codex và Antigravity như cũ. Nếu bật nguồn web mà chưa gửi số, widget hiện "Sync the Usage page", không hiện 100%.

## Đồng bộ
- ChatGPT: vào Settings → Usage; Gemini: Settings → Usage Limits (nếu gói/phiên bản giao diện có mục đó).
- Bôi đen một hạn mức có phần trăm và chữ "còn lại/đã dùng", mở tiện ích rồi nhấn **Đọc vùng đã chọn**. Trình đọc thử hỗ trợ tiếng Việt và tiếng Anh. Không tự đọc cả trang. Nếu giao diện chỉ có thanh đồ họa hoặc khác định dạng, nhập **số % còn lại thực tế** mà trang hiển thị; nếu trang không có số thì không gửi.
- Kiểm tra loại hạn mức và thời điểm reset (không biết thì để trống), tích xác nhận và đồng bộ. Lặp lại cho từng hạn mức. Khi nhập sai chỉ cần gửi lại đúng hạn mức.
- Chỉ snapshot tại thời điểm gửi, **không tự refresh nền**. Mỗi số hết hạn sau 15 phút hoặc sau mốc reset, không tự đổi thành 100% còn lại. Khi agent khởi động lại, cần gửi lại.
- Với gói đã dùng chung quota ChatGPT/Codex, hai thẻ có thể phản ánh cùng một hạn mức; không cộng hai số lại. Gemini Web cũng không phải quota của Antigravity/Gemini API.
- Xóa ID trong Settings để tắt quyền ghi; bỏ chọn hai nguồn để ẩn thẻ. Xóa tiện ích nếu không còn dùng.

## Quyền và dữ liệu
Chỉ `activeTab` + `scripting` khi người dùng bấm Đọc, `storage` lưu cổng localhost, và quyền kết nối HTTP 127.0.0.1. Không có quyền host ChatGPT/Gemini thường trực, không background worker, không cookie, không gửi lịch sử trò chuyện hay dữ liệu ra máy chủ ngoài. Các trường gửi chính xác: provider, window, remaining, resetsAt.

## Kiểm thử
`node --test parser.test.cjs` kiểm tra nhận dạng, tính còn lại, từ chối dữ liệu mơ hồ và domain giả. Dữ liệu thử không phải số liệu tài khoản. Kiểm thử thực tế UI của mỗi tài khoản cần tự đăng nhập và làm theo hướng dẫn.
