# GUI-WIndows

**Aether** — Windows 11 Desktop Shell & 4-in-1 Native Utility Suite built with **Tauri v2 + Rust + React + TypeScript + Tailwind CSS**.

## Tính năng chính

### 1. Desktop Shell cho Windows 11
- **Floating Island Taskbar v2.1:**
  - Đồng bộ trực tiếp ứng dụng ghim trên Windows Taskbar (`User Pinned\TaskBar\*.lnk`) kèm icon PNG gốc và chỉ báo cửa sổ đang chạy/focus.
  - Đồng hồ 2 dòng có giây (`HH:MM:SS` + `DD/MM/YYYY`), chỉ số CPU · RAM gọn, nút ẩn nhanh thanh Taskbar (`⌄`) và tự ẩn khi xem phim/chơi game toàn màn hình (rê chuột xuống mép đáy để hiện lại).
  - **Khay ứng dụng chạy ngầm (`⌃`):** gom nhóm tiến trình chạy ngầm thực tế kèm icon gốc, dung lượng RAM, bấm mở/focus hoặc đóng nhanh (`✕`), kèm cầu nối mở khay gốc Windows (`Win+B`).
  - **Quick Flyout (`Wi-Fi` & `Âm thanh`):** quét/kết nối Wi-Fi qua `netsh` + `WlanScan`, chỉnh âm lượng & đổi thiết bị loa mặc định bằng Windows Core Audio COM (`IPolicyConfig`), thanh độ sáng màn hình WMI.
- **Zero-Flash Start Menu (`Win` / `Alt+Space` / `Ctrl+Shift+Space`):** Hook bàn phím `WH_KEYBOARD_LL` chặn hoàn toàn nháy Start mặc định trong khi giữ nguyên toàn bộ tổ hợp `Win+*`; tìm kiếm ứng dụng, tệp cục bộ (`jwalk` + `nucleo-matcher`), cài đặt Windows, phép tính nhanh và tìm web.
- **Màn hình khóa Mẫu 4 OLED (`Win+L` / `Alt+L`):** Giao diện vòng hào quang tối giản, xác thực trực tiếp bằng mật khẩu tài khoản Windows qua Win32 `LogonUserW` (hoặc mật khẩu riêng), chặn phím thoát khi đang khóa, đồng bộ hình nền 4K cho màn hình khóa Windows.
- **Tùy biến ẩn/hiện & An toàn:** Bật/tắt từng app ghim và từng thành phần ngay trong Cài đặt Desktop; đi kèm script khôi phục giao diện Windows mặc định (`restore-windows-default.ps1`).

### 2. Bộ 4 Ứng dụng Hệ thống (Rust Native)
- **File Explorer (`Ctrl+1`):** Multi-Tab, Dual-Pane, Quick Preview ảnh/code, tìm kiếm song song `jwalk` + `nucleo-matcher`, tính dung lượng thư mục.
- **Task Manager (`Ctrl+2`):** Đồ thị CPU/RAM/Mạng trực tiếp, tải từng nhân CPU, quản lý tiến trình & lọc cổng TCP/UDP (`:port`), đổi độ ưu tiên & Kill.
- **Disk Analyzer (`Ctrl+3`):** Quét song song `jwalk` + `rayon`, bản đồ Treemap & Sunburst, Top tệp lớn nhất, tìm file trùng bằng BLAKE3 và dọn Temp vào Recycle Bin.
- **Hiệu năng & TUF Studio (`Ctrl+4` / `Ctrl+Shift+P`):** Điều khiển quạt kép & nguồn ASUS TUF (`\\.\ATKACPI`), Smart Auto-Turbine, tần số quét màn hình (48–144Hz) + Gamma Ramp 16-bit, đèn bàn phím RGB 12 chế độ, WASAPI Per-App Audio Mixer + Stereo VU Meter + EQ 10 băng, kịch bản tự động theo Game (`Ctrl+Alt+1..5`).

## Khởi chạy & Biên dịch

```powershell
# Cài phụ thuộc frontend
npm install

# Chạy chế độ phát triển
.\run-aether.ps1 --dev

# Kiểm thử backend Rust
cargo test --manifest-path src-tauri\Cargo.toml --lib

# Biên dịch file thực thi release (.exe)
npx tauri build --no-bundle
```
