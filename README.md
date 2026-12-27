# GUI-WIndows — Aether Silk Desktop Shell & 4-in-1 Rust System Suite

**Aether Silk** là bộ thay thế giao diện Desktop Windows 11 hiện đại (phong cách **Obsidian Silk** — Đen lụa `#101218`, Xanh băng `#8AB4F8`, Vàng champagne `#E2C285`) kết hợp **4 ứng dụng hệ thống viết bằng Rust + Tauri v2 + React + TypeScript + Tailwind CSS**.

---

## 1. Giao diện Desktop Shell (Thay Taskbar, Start & Màn hình khóa Windows 11)

### Thanh Floating Island Taskbar v2.1
- **App ghim gốc Windows:** Tự động quét thư mục `User Pinned\TaskBar\*.lnk`, trích xuất icon PNG sắc nét từ tệp `.exe`/`.lnk` và đồng bộ chỉ báo cửa sổ đang chạy / đang focus.
- **Tự ẩn thông minh khi xem phim / chơi game toàn màn hình:** Phát hiện chế độ full-screen thực (`SHQueryUserNotificationState` + kích thước cửa sổ không viền) để ẩn thanh dock gọn gàng; đưa chuột xuống mép dưới màn hình để hiện lại tức thì.
- **Khay chạy ngầm (`⌃` — `tray_overflow`):** Gom nhóm các tiến trình chạy ngầm thực tế kèm icon gốc và mức tiêu thụ RAM, bấm để kích hoạt hoặc đóng nhanh (`✕`), kèm nút mở khay gốc Windows (`Win+B`).
- **Wi-Fi & Âm thanh nhanh (`quick_flyout`):** Quét/kết nối/ngắt mạng Wi-Fi trực tiếp qua Win32 `WlanScan` + `netsh`; chỉnh âm lượng, tắt tiếng, đổi thiết bị phát mặc định bằng Windows Core Audio COM (`IPolicyConfig`), cuộn chuột ngay trên nút loa để tăng/giảm âm lượng và chỉnh độ sáng màn hình qua WMI.
- **Đồng hồ 2 dòng & Popup Lịch tương tác (`calendar_flyout`):**
  - Hiển thị `HH:MM:SS` và `DD/MM/YYYY` trên taskbar.
  - Bấm vào đồng hồ mở ngay **Popup Lịch (`342×422px`)**: giờ trực tiếp kèm ngày đầy đủ tiếng Việt, lưới 42 ngày (Thứ 2 → Chủ Nhật), bấm **Tháng** để chọn nhanh 12 tháng, bấm **Năm** để chọn bất kỳ năm nào (`1900–2199`), hỗ trợ cuộn chuột đổi tháng/năm, hiển thị khoảng cách ngày (`Hôm nay`, `Còn N ngày`, `Cách đây N ngày`), nút **Hôm nay** và nút mở nhanh Cài đặt Desktop.

### Zero-Flash Start Menu (`spotlight`)
- Dùng Win32 keyboard hook `WH_KEYBOARD_LL` (Deferred-LWin) để chặn hoàn toàn nháy Start Menu mặc định của Windows 11 khi bấm phím `Win` đơn lẻ, trong khi vẫn giữ nguyên toàn bộ tổ hợp hệ thống (`Win+D`, `Win+E`, `Win+Shift+S`, `Win+Tab`…).
- Tìm nhanh ứng dụng đã cài, tệp cục bộ (`jwalk` + `nucleo-matcher`), cài đặt Windows, phép tính trực tiếp (`=12*15`), tìm web và nút nguồn có xác nhận 2 bước.

### Màn hình khóa Mẫu 4 Ambient OLED (`lock_curtain`)
- Giao diện vòng hào quang tối giản với tên chủ sở hữu **`Chủ nhân`**, đồng bộ hình nền 4K vào màn hình khóa Windows.
- **Xác thực bảo mật thực:** Kiểm tra trực tiếp mật khẩu tài khoản Windows qua Win32 `LogonUserW` (chế độ mặc định) hoặc mật khẩu riêng băm `BLAKE3`; từ chối tuyệt đối khi bỏ trống mật khẩu, hỗ trợ tự khóa theo thời gian rảnh (`GetLastInputInfo`).

### Cài đặt Desktop (`DesktopShellModal`)
- Tùy chọn ẩn/hiện từng ứng dụng ghim trên Island, bật/tắt từng thành phần (`Island`, `Dynamic Pill`, `Đồng hồ Desktop`, `Nút Hiệu năng`, `Khay chạy ngầm`, `Chỉ số CPU·RAM`, `Đồng hồ có giây`, `Nút ẩn thanh`), chọn vật liệu kính (`Mica`, `Mica Alt`, `Acrylic`, `Solid`), tự khởi động cùng Windows và đồng bộ hình nền 4K.

---

## 2. Bộ 4 Ứng dụng Hệ thống (Rust Native)

| Ứng dụng | Phím tắt | Tính năng nổi bật |
| :--- | :--- | :--- |
| **File Explorer** | `Ctrl+1` / `Ctrl+Shift+E` | Duyệt tệp cực nhanh, đa tab, chia 2 khung (Dual-Pane), xem trước code/ảnh + mã băm `BLAKE3`, tìm mờ song song (`jwalk` + `nucleo-matcher`), tính dung lượng thư mục, xóa an toàn vào Recycle Bin |
| **Task Manager** | `Ctrl+2` / `Ctrl+Shift+M` | Đồ thị CPU/RAM/Mạng trực tiếp, tải từng nhân CPU, cây tiến trình, tra cứu & lọc cổng mở TCP/UDP (`:port`), đổi độ ưu tiên và kết thúc tiến trình |
| **Disk Analyzer** | `Ctrl+3` / `Ctrl+Shift+D` | Quét song song đa luồng (`jwalk` + `rayon`), biểu đồ **Treemap** & **Sunburst**, danh sách tệp lớn nhất, tìm tệp trùng 3 tầng `BLAKE3`, dọn rác Temp an toàn vào Recycle Bin |
| **Hiệu năng & TUF Studio** | `Ctrl+4` / `Ctrl+Shift+P` | 5 kịch bản chuyển nhanh (`Ctrl+Alt+1..5`) + kịch bản tùy chỉnh, điều khiển quạt & chế độ nguồn ASUS TUF (`\\.\ATKACPI`), giới hạn sạc pin, đổi tần số quét (48–144Hz) + 10 bộ lọc màu Gamma Ramp 16-bit, đèn phím RGB 12 chế độ, WASAPI Per-App Mixer + Stereo VU Meter + EQ 10 băng tần, tự chuyển chế độ khi mở Game |

---

## 3. Bảng Phím Tắt

| Phím tắt | Chức năng |
| :--- | :--- |
| `Win` / `Alt + Space` / `Ctrl + Shift + Space` | Mở / đóng Start Spotlight |
| `Win + L` / `Alt + L` | Khóa màn hình OLED (xác thực mật khẩu Windows / riêng) |
| `Ctrl + Shift + E` / `M` / `D` | Mở nhanh File Explorer / Task Manager / Disk Analyzer |
| `Ctrl + Shift + P` | Mở / đóng bảng Hiệu năng nhanh (`Perf Bento`) |
| `Ctrl + Alt + 1..5` | Chuyển nhanh 5 kịch bản hiệu năng |
| `Ctrl + K` (trong app chính) | Mở Command Palette |

---

## 4. Cấu Trúc Dự Án

```text
aether-win/
├── src/
│   ├── App.tsx                       # Định tuyến cửa sổ chính & 9 cửa sổ HUD
│   ├── components/                   # TitleBar, CommandPalette, DesktopShellModal
│   ├── hud/
│   │   ├── HudWindows.tsx            # Island Taskbar, Dynamic Pill, Desktop Clock, Spotlight
│   │   ├── CalendarFlyoutWindow.tsx  # Popup Lịch tương tác (Ngày / 12 Tháng / Năm 1900-2199)
│   │   ├── QuickFlyoutWindow.tsx     # Popup Wi-Fi & Âm thanh / Độ sáng
│   │   ├── TrayOverflowWindow.tsx    # Khay ứng dụng chạy ngầm
│   │   ├── PerfBentoWindow.tsx       # Bảng Hiệu năng nổi nhanh
│   │   └── LockCurtainWindow.tsx     # Màn hình khóa OLED xác thực mật khẩu
│   └── modules/                      # ExplorerView, TaskManagerView, DiskAnalyzerView, PerformanceView
├── src-tauri/
│   ├── capabilities/default.json     # Quyền Tauri v2 cho đầy đủ 10 cửa sổ
│   └── src/                          # fs_engine, sys_monitor, disk_analyzer, shell_hud, taskbar_v2,
│                                     # quick_controls, lock_screen, win_key_hook, tuf_perf, audio_studio
├── install-desktop-shell.ps1         # Cài chạy mặc định vào %LOCALAPPDATA%\AetherSilk
├── restore-windows-default.ps1       # Khôi phục nguyên trạng Taskbar & Start mặc định Windows 11
└── run-aether.ps1                    # Khởi chạy nhanh bản dev hoặc production
```

---

## 5. Yêu Cầu, Biên Dịch & Cài Đặt

### Yêu cầu hệ thống
- Windows 11 (x64), WebView2 Runtime (có sẵn trên Windows 11).
- Để biên dịch từ mã nguồn: **Node.js 20+**, **Rust stable (`rustup`)**, và **Visual Studio C++ Build Tools**.

### Lệnh biên dịch & kiểm thử
```powershell
# 1. Cài phụ thuộc Frontend
npm install

# 2. Chạy thử chế độ phát triển
.\run-aether.ps1 --dev

# 3. Kiểm thử unit test Rust
cargo test --manifest-path src-tauri\Cargo.toml --lib

# 4. Biên dịch bản phát hành (.exe nhúng sẵn dist/)
# Lưu ý: LUÔN dùng `npx tauri build --no-bundle` (không chạy `cargo build --release` trần)
# để Tauri v2 nhúng tài nguyên Frontend vào file thực thi.
npx tauri build --no-bundle
```

### Cài chạy mặc định & Khôi phục
```powershell
# Cài đặt chạy mặc định thay giao diện Windows
.\install-desktop-shell.ps1

# Khôi phục toàn bộ Taskbar & Start mặc định của Windows 11 bất cứ lúc nào
.\restore-windows-default.ps1
```
