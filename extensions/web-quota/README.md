# PhoneBox Extended — Web quota (Chrome / Edge)

Tính năng thử nghiệm cho **ChatGPT Web** và **Gemini Web**, không dùng API riêng tư, không đọc cookie hay token đăng nhập. Đồng bộ số liệu **người dùng đã xác nhận** hiện trên trang Usage một lần hoặc theo dõi sự thay đổi của vùng hạn mức đã xác nhận. Không phải công cụ tính số token tuyệt đối; không tự đếm tin nhắn hoặc dự đoán quota.

## Cài đặt một lần

1. Cập nhật PhoneBox Extended lên 0.14.2 bằng Settings → General → Updates để điện thoại nhận sự kiện hạn mức ngay. Có thể tải ZIP/APK từ [Releases](https://github.com/detumjlo21/phonebox-extended/releases). Agent 0.14.1 vẫn nhận được số liệu nhưng điện thoại đọc lại theo chu kỳ cũ.
2. Tải file `PhoneBoxWebQuota-0.14.2-chromium.zip` và giải nén vào một thư mục cố định. Nếu đã cài bản trước, ghi đè vào chính thư mục tiện ích đang dùng rồi bấm Reload trên trang tiện ích để giữ nguyên ID. Mở `chrome://extensions` (Chrome) hoặc `edge://extensions` (Edge), bật Developer mode, chọn Load unpacked rồi chọn thư mục chứa `manifest.json`. Chỉ cài từ repo này, không tắt bảo mật trình duyệt. Ghim tiện ích.
3. Mở tiện ích, sao chép ID. Trong PhoneBox Settings → AI → AI quotas & CodexBar, bật **ChatGPT Web**, **Gemini Web**, dán ID vào **Web quota extension ID**, lưu. ID chỉ cấp quyền ghi số liệu vào một endpoint trên localhost, không cấp quyền đọc cài đặt, camera hoặc điều khiển PC. Nếu dùng một cổng khác 8765, điền cổng trong tiện ích.
4. Trên trang điện thoại, thêm widget **AI quotas** hoặc sửa Providers của widget đang dùng, chọn cả hai nguồn; có thể chọn List. Vẫn giữ Codex và Antigravity như cũ. Nếu bật nguồn web mà chưa gửi số, widget hiện "Sync the Usage page", không hiện 100%.

## Đồng bộ
- ChatGPT: vào Settings → Usage; Gemini: Settings → Usage Limits (nếu gói/phiên bản giao diện có mục đó).
- Bôi đen một hạn mức có phần trăm và chữ "còn lại/đã dùng", mở tiện ích rồi nhấn **Đọc vùng đã chọn**. Trình đọc thử hỗ trợ tiếng Việt và tiếng Anh. Không tự đọc cả trang. Nếu giao diện chỉ có thanh đồ họa hoặc khác định dạng, nhập **số % còn lại thực tế** mà trang hiển thị; nếu trang không có số thì không gửi.
- Kiểm tra loại hạn mức và thời điểm reset (không biết thì để trống), tích xác nhận và bấm **Đồng bộ PhoneBox** để gửi một lần.
- Muốn tự cập nhật: chọn một nhãn hạn mức có chữ và phần trăm (không chọn nhiều nhãn), nhấn **Đọc vùng đã chọn**, kiểm tra, tích xác nhận rồi bấm **Theo dõi trực tiếp**. Để trống reset cho chế độ này. Lặp lại với mỗi hạn mức và mỗi trang web. Chỉ theo dõi một tab cho mỗi nhà cung cấp/loại hạn mức.
- Giữ tab Usage và vùng hạn mức mở. Tiện ích phát hiện thay đổi DOM, kiểm tra lại mỗi 2 giây và gửi số thay đổi; nếu không đổi, gửi lại số đang hiển thị khoảng mỗi phút. Trình duyệt có thể hạn chế timer của tab nền. Các số này là quan sát của giao diện web, không phải số liệu trực tiếp từ máy chủ. Không tự reload trang, không truy cập API nhà cung cấp, không thể biết mức mới nếu website không hiển thị. Khi reload/đóng tab, vùng được thay thế hoặc nhãn đổi ngữ cảnh, theo dõi dừng; chọn lại vùng để tiếp tục.
- Dừng tất cả theo dõi trong popup khi không cần. Dữ liệu cuối vẫn hết hạn sau 15 phút hoặc sau mốc reset, không tự đổi thành 100% còn lại.
- Với gói đã dùng chung quota ChatGPT/Codex, hai thẻ có thể phản ánh cùng một hạn mức; không cộng hai số lại. Gemini Web cũng không phải quota của Antigravity/Gemini API.
- Xóa ID trong Settings để tắt quyền ghi; bỏ chọn hai nguồn để ẩn thẻ. Xóa tiện ích nếu không còn dùng.

## Quyền và dữ liệu
Chỉ `activeTab` + `scripting` khi người dùng bấm Đọc, `storage` lưu cổng localhost và trạng thái theo dõi theo phiên trình duyệt, và quyền kết nối HTTP 127.0.0.1. Service worker chỉ nhận số từ các tab được cấp quyền rõ ràng, không gửi yêu cầu đến website. Không có quyền host ChatGPT/Gemini thường trực, không cookie, không gửi lịch sử trò chuyện hay dữ liệu ra máy chủ ngoài. Các trường gửi chính xác: provider, window, remaining, resetsAt.

## Kiểm thử
`node --test *.test.cjs` kiểm tra nhận dạng, cập nhật, xác nhận tab, từ chối dữ liệu mơ hồ và domain giả, đóng theo dõi khi mất quyền. Kiểm thử trình duyệt dùng trang giả lập, không phải tài khoản thực. Kiểm thử thực tế UI của mỗi tài khoản cần tự đăng nhập và làm theo hướng dẫn.
