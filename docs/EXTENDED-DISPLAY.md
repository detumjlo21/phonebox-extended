# PhoneBox Extended — Màn hình phụ (preview)

This is an independent MIT-licensed fork of [PhoneBox](https://github.com/ersinkoc/phonebox). The original project and all original settings remain intact. This experimental feature reuses its existing authenticated USB/Wi-Fi connection, H.264 screen stream and native Android playback. It does **not** include or install a display driver.

## Thiết lập trên Windows 10/11

1. Cài driver màn hình ảo có chữ ký từ [Virtual Display Driver – trang phát hành chính thức](https://github.com/VirtualDrivers/Virtual-Display-Driver/releases) nếu chưa có màn phụ. Chọn bản x64 hoặc ARM64 đúng hệ thống; không tắt Secure Boot hoặc các tính năng bảo mật để cài driver. Driver được cung cấp bởi dự án riêng.
2. Trong Windows Settings → System → Display, chọn **Extend these displays** (hoặc Win+P → Extend). Xác nhận Windows nhận thêm một màn hình độc lập. Chọn 1280×720 hoặc 1920×1080 cho màn hình ảo. Không chọn Duplicate nếu muốn kéo cửa sổ sang màn khác.
3. Cài FFmpeg đáng tin cậy và đặt đường dẫn tại Settings → General → Cameras, hoặc thêm FFmpeg vào PATH.
4. Tại Cameras, bật **Show this computer’s screen in Camera widgets**, nhấn **Add this computer’s screen**, rồi Save. Mặc định chỉ chia sẻ qua USB. Chỉ bật tùy chọn **Also to a phone over Wi-Fi** nếu thật sự cần mạng không dây.
5. Mở Pages → New page → **Extended display**. Nếu chưa có nguồn desktop, chọn nó trong tùy chọn Camera của widget. Save.
6. Ghép nối điện thoại bằng USB (USB debugging và Trust trong agent), hoặc Wi-Fi ghép cặp như hướng dẫn PhoneBox. Chuyển đến trang Extended display, chạm **Start** để mở toàn màn hình. Kéo cửa sổ từ PC sang màn hình 2. Hình ảnh chiếm toàn bộ khung; thao tác chạm, kéo và cuộn trực tiếp vẫn hoạt động. Các nút cần điều khiển, bàn phím và bảng nhớ tạm bị ẩn riêng ở trang này. Nút đóng nhỏ nằm ở góc trên phải; nếu có nhiều màn hình phụ, dùng nút màn hình để chuyển giữa các màn phụ. Chọn độ phân giải màn hình ảo có cùng tỷ lệ với điện thoại để không có viền đen (ví dụ 1640×720 cho điện thoại 2460×1080 xoay ngang).

## Hành vi và giới hạn

- Trang riêng không tự chụp trước khi người dùng chạm. Đóng trang sẽ dừng yêu cầu tiếp theo, như cơ chế Camera của PhoneBox.
- Chỉ yêu cầu màn hình thứ hai trở đi; nếu chưa có hoặc mất màn hình phụ, ảnh/video bị từ chối thay vì chuyển sang màn hình chính hoặc toàn bộ desktop.
- Screen sharing và Wi-Fi giữ nguyên các điều kiện opt-in của PhoneBox. Không có server truyền hình ảnh công cộng mới.
- Dùng bộ mã hóa H.264 sẵn có, các mức thích ứng 20–30 FPS (tối đa 1080p); JPEG dự phòng chậm hơn. 60 FPS và tự động tạo/gỡ màn hình ảo chưa được triển khai. Hiệu năng và driver cần được kiểm tra trên thiết bị thật.
- Màn hình ảo vẫn tồn tại sau khi đóng trang; tắt trong công cụ VDD/Windows nếu không dùng. Chế độ trang này không tự thay đổi cấu hình màn hình Windows. Chế độ chiếu màn chính vẫn dùng Camera gốc.
- Không dùng bản cài gốc để cập nhật fork: build từ repo này và tắt tự động cập nhật upstream khi thử nghiệm. APK debug ký bằng khóa khác có thể xung đột với APK PhoneBox chính thức; sao lưu bố cục/cấu hình trước khi đổi bản. Không cài đè hoặc gỡ app hiện tại nếu chưa sẵn sàng mất dữ liệu.

## Build / kiểm thử

Trên Windows với .NET 10 SDK, JDK 17, Android SDK Platform 36:

```powershell
dotnet test agent/PhoneBox.Agent.Tests --filter FullyQualifiedName~ScreenControlTests
dotnet publish agent/PhoneBox.Agent -c Release -f net10.0-windows10.0.19041.0 -r win-x64 --self-contained true -p:PublishSingleFile=true -o out
cd android
.\gradlew.bat assembleGithubDebug
```

Windows output: giữ cả thư mục out cùng các thư viện bên cạnh PhoneBoxAgent.exe. Android: android/app/build/outputs/apk/github/debug. Không phân phối APK hoặc EXE chưa kiểm thử như bản ổn định.
