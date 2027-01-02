# PhoneBox Extended — Web quota (Chrome / Edge)

Tính năng thử nghiệm cho **ChatGPT Web** và **Gemini Web**, không dùng API riêng tư, không đọc cookie hay token đăng nhập. Đồng bộ số liệu **người dùng đã xác nhận** hiện trên trang Usage một lần, theo dõi trực tiếp hoặc chạy ngầm trong một tab riêng. Không phải công cụ tính số token tuyệt đối; không tự đếm tin nhắn hoặc dự đoán quota.

## Cài đặt một lần

1. Cập nhật PhoneBox Extended lên 0.14.3 bằng Settings → General → Updates để điện thoại nhận sự kiện hạn mức ngay. Có thể tải ZIP/APK từ [Releases](https://github.com/detumjlo21/phonebox-extended/releases). Agent và ứng dụng 0.14.2 cũng hỗ trợ sự kiện quota; 0.14.1 chỉ đọc lại theo chu kỳ cũ.
2. Tải file `PhoneBoxWebQuota-0.14.3-chromium.zip` và giải nén vào một thư mục cố định. Nếu đã cài bản trước, ghi đè vào chính thư mục tiện ích đang dùng rồi bấm Reload trên trang tiện ích để giữ nguyên ID. Mở `chrome://extensions` (Chrome) hoặc `edge://extensions` (Edge), bật Developer mode, chọn Load unpacked rồi chọn thư mục chứa `manifest.json`. Chỉ cài từ repo này, không tắt bảo mật trình duyệt. Ghim tiện ích.
3. Mở tiện ích, sao chép ID. Trong PhoneBox Settings → AI → AI quotas & CodexBar, bật **ChatGPT Web**, **Gemini Web**, dán ID vào **Web quota extension ID**, lưu. ID chỉ cấp quyền ghi số liệu vào một endpoint trên localhost, không cấp quyền đọc cài đặt, camera hoặc điều khiển PC. Nếu dùng một cổng khác 8765, điền cổng trong tiện ích.
4. Trên trang điện thoại, thêm widget **AI quotas** hoặc sửa Providers của widget đang dùng, chọn cả hai nguồn; có thể chọn List. Vẫn giữ Codex và Antigravity như cũ. Nếu bật nguồn web mà chưa gửi số, widget hiện "Sync the Usage page", không hiện 100%.

## Đồng bộ
- ChatGPT: vào Settings → Usage; Gemini: Settings → Usage Limits (nếu gói/phiên bản giao diện có mục đó).
- Bôi đen một hạn mức có phần trăm và chữ "còn lại/đã dùng", mở tiện ích rồi nhấn **Đọc vùng đã chọn**. Trình đọc thử hỗ trợ tiếng Việt và tiếng Anh. Không tự đọc cả trang. Nếu giao diện chỉ có thanh đồ họa hoặc khác định dạng, nhập **số % còn lại thực tế** mà trang hiển thị; nếu trang không có số thì không gửi.
- Kiểm tra loại hạn mức và thời điểm reset (không biết thì để trống), tích xác nhận và bấm **Đồng bộ PhoneBox** để gửi một lần.
- Muốn tự cập nhật: chọn một nhãn hạn mức có chữ và phần trăm (không chọn nhiều nhãn), nhấn **Đọc vùng đã chọn**, kiểm tra, tích xác nhận rồi bấm **Theo dõi trực tiếp**. Để trống reset cho chế độ này. Lặp lại với mỗi hạn mức và mỗi trang web. Chỉ theo dõi một tab cho mỗi nhà cung cấp/loại hạn mức.
- Giữ tab Usage và vùng hạn mức mở. Tiện ích phát hiện thay đổi DOM, kiểm tra lại mỗi 2 giây và gửi số thay đổi; nếu không đổi, gửi lại số đang hiển thị khoảng mỗi phút. Trình duyệt có thể hạn chế timer của tab nền. Các số này là quan sát của giao diện web, không phải số liệu trực tiếp từ máy chủ. Không tự reload trang, không truy cập API nhà cung cấp, không thể biết mức mới nếu website không hiển thị. Khi reload/đóng tab, vùng được thay thế hoặc nhãn đổi ngữ cảnh, theo dõi dừng; chọn lại vùng để tiếp tục.
- **Chạy ngầm:** sau khi đọc một vùng và tích xác nhận, chọn **Chạy ngầm · Làm mới mỗi phút**; chấp nhận quyền tùy chọn chỉ cho trang web đó. Tiện ích mở một tab nền riêng, ghim tab và tải lại khoảng mỗi 60 giây khi tab riêng không được chọn. Bạn có thể đóng tab Usage gốc. Mỗi nhà cung cấp dùng một URL và một tab nền, hỗ trợ nhiều hạn mức trên cùng trang. Nếu tab nền bị đóng, lần kiểm tra tiếp theo mở lại; khi khởi động lại trình duyệt, cấu hình được khôi phục (các tab ghim do trình duyệt tự phục hồi có thể còn mở). Không tải lại tab mà bạn đang dùng, không chiếm tab hiện tại.
- Chạy ngầm chỉ lưu URL cài đặt/Usage được xác nhận (không query hoặc đường dẫn hội thoại), vị trí DOM chính xác, mã băm nhãn và số đọc. Sau mỗi lần tải lại, nếu nhãn không khớp hoặc URL đổi, trạng thái báo tạm dừng; cần mở lại trang Usage, chọn lại vùng. Một số giao diện dùng hộp thoại không tồn tại sau khi tải lại: trường hợp này dùng Theo dõi trực tiếp. Không có số trên trang thì không gửi. Chrome/Edge phải còn chạy, và lịch báo thức có thể bị trì hoãn khi trình duyệt hoặc máy ngủ.
- Dừng tất cả theo dõi trong popup khi không cần: hủy lịch, xóa cấu hình theo dõi, thu hồi quyền site tùy chọn và đóng tab nền riêng chưa bị người dùng chọn hoặc điều hướng. Dữ liệu cuối vẫn hết hạn sau 15 phút hoặc sau mốc reset, không tự đổi thành 100% còn lại.
- Với gói đã dùng chung quota ChatGPT/Codex, hai thẻ có thể phản ánh cùng một hạn mức; không cộng hai số lại. Gemini Web cũng không phải quota của Antigravity/Gemini API.
- Xóa ID trong Settings để tắt quyền ghi; bỏ chọn hai nguồn để ẩn thẻ. Xóa tiện ích nếu không còn dùng.

## Quyền và dữ liệu
`activeTab` + `scripting` phục vụ thao tác Đọc; `storage` lưu cổng và trạng thái cục bộ; `alarms` phục vụ lịch chạy ngầm. Chỉ khi bạn bật chạy ngầm, tiện ích xin quyền host tùy chọn đối với đúng ChatGPT hoặc Gemini (không có quyền bắt buộc trên hai website). Tab nền tải lại thông qua trình duyệt, không gửi yêu cầu API riêng tư. Không đọc cookie, token, lịch sử trò chuyện hay chuyển dữ liệu ra máy chủ ngoài. Dừng tất cả thu hồi quyền site tùy chọn. Các trường gửi chính xác: provider, window, remaining, resetsAt.

## Kiểm thử
`node --test *.test.cjs` kiểm tra nhận dạng, cập nhật, xác nhận tab, từ chối dữ liệu mơ hồ và domain giả, đóng theo dõi khi mất quyền. Kiểm thử trình duyệt dùng trang giả lập, không phải tài khoản thực. Kiểm thử thực tế UI của mỗi tài khoản cần tự đăng nhập và làm theo hướng dẫn.
