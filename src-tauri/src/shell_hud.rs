use jwalk::WalkDir;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use sysinfo::{ProcessesToUpdate, System};
use tauri::{
    window::Color, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    pub name: String,
    pub path: String,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWindowItem {
    pub hwnd: isize,
    pub title: String,
    pub process_name: String,
    pub pid: u32,
    pub is_focused: bool,
    pub is_minimized: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudStatus {
    pub island_open: bool,
    pub pill_open: bool,
    pub clock_open: bool,
    pub spotlight_open: bool,
    pub backdrop_mode: String,
    pub autostart_enabled: bool,
}

pub struct BackdropState(pub Mutex<String>);

impl BackdropState {
    pub fn new() -> Self {
        Self(Mutex::new("mica".to_string()))
    }
}

pub fn log_line(msg: &str) {
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(local).join("AetherSilk");
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("aether.log"))
        {
            let ts = chrono::Local::now().format("%H:%M:%S");
            let _ = writeln!(f, "[{}] {}", ts, msg);
        }
    }
}

/// Reliably places window at HWND_TOPMOST or HWND_BOTTOM.
#[cfg(windows)]
pub fn set_z_order_win(window: &WebviewWindow, topmost: bool) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_BOTTOM, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    if let Ok(raw) = window.hwnd() {
        let hwnd = HWND(raw.0 as isize as *mut c_void);
        unsafe {
            let order = if topmost { HWND_TOPMOST } else { HWND_BOTTOM };
            let _ = SetWindowPos(
                hwnd,
                order,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(not(windows))]
pub fn set_z_order_win(_window: &WebviewWindow, _topmost: bool) {}

/// Keeps Shell_TrayWnd hidden if Windows tries to wake it back up during Win+combo shortcuts.
#[cfg(windows)]
pub fn ensure_native_taskbar_stays_hidden() {
    if crate::taskbar_v2::is_native_tray_grace_active() {
        return;
    }
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, IsWindowVisible, ShowWindow, SW_HIDE};
    unsafe {
        if let Ok(tray) = FindWindowW(w!("Shell_TrayWnd"), None) {
            if !tray.0.is_null() && IsWindowVisible(tray).as_bool() {
                let _ = ShowWindow(tray, SW_HIDE);
            }
        }
        if let Ok(sec) = FindWindowW(w!("Shell_SecondaryTrayWnd"), None) {
            if !sec.0.is_null() && IsWindowVisible(sec).as_bool() {
                let _ = ShowWindow(sec, SW_HIDE);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn ensure_native_taskbar_stays_hidden() {}

/// Detects whether the current foreground window is a true fullscreen video/game (Edge/Chrome/VLC/DirectX)
/// while excluding normal maximized apps (which retain WS_CAPTION + WS_THICKFRAME) and Desktop/Shell windows.
/// Returns (is_fullscreen, cursor_near_bottom_edge, cursor_in_dock_zone).
#[cfg(windows)]
pub fn check_fullscreen_and_cursor_win(self_pid: u32) -> (bool, bool, bool) {
    use windows::Win32::Foundation::{POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, GWL_STYLE, WS_CAPTION, WS_THICKFRAME,
    };

    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return (false, false, false);
        }

        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == self_pid {
            return (false, false, false);
        }

        let mut cls_buf = [0u16; 128];
        let cls_len = GetClassNameW(fg, &mut cls_buf);
        let cls = if cls_len > 0 {
            String::from_utf16_lossy(&cls_buf[..cls_len as usize])
        } else {
            String::new()
        };
        if matches!(
            cls.as_str(),
            "Progman"
                | "WorkerW"
                | "Shell_TrayWnd"
                | "Shell_SecondaryTrayWnd"
                | "Windows.UI.Core.CoreWindow"
                | "ApplicationManager_ImmersiveShellWindow"
        ) {
            return (false, false, false);
        }

        let hmon = MonitorFromWindow(fg, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
            return (false, false, false);
        }
        let mon = mi.rcMonitor;

        let mut rect = RECT::default();
        if GetWindowRect(fg, &mut rect).is_err() {
            return (false, false, false);
        }

        let covers_monitor = rect.left <= mon.left
            && rect.top <= mon.top
            && rect.right >= mon.right
            && rect.bottom >= mon.bottom;

        let style = GetWindowLongW(fg, GWL_STYLE) as u32;
        let has_caption = (style & WS_CAPTION.0) == WS_CAPTION.0;
        let has_thick = (style & WS_THICKFRAME.0) != 0;
        let is_borderless_fs = covers_monitor && (!has_caption || !has_thick);

        let is_d3d_fs = SHQueryUserNotificationState()
            .map(|st| st == QUNS_RUNNING_D3D_FULL_SCREEN)
            .unwrap_or(false);

        let is_fs = is_borderless_fs || is_d3d_fs;
        if !is_fs {
            return (false, false, false);
        }

        let mut pt = POINT::default();
        let _ = GetCursorPos(&mut pt);
        let near_edge = pt.y >= mon.bottom - 3;
        let in_dock_zone = pt.y >= mon.bottom - 86;
        (true, near_edge, in_dock_zone)
    }
}

#[cfg(not(windows))]
pub fn check_fullscreen_and_cursor_win(_self_pid: u32) -> (bool, bool, bool) {
    (false, false, false)
}

#[cfg(windows)]
fn cursor_near_bottom_edge_win() -> bool {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    unsafe {
        let mut pt = POINT::default();
        if GetCursorPos(&mut pt).is_err() {
            return false;
        }
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
            return false;
        }
        pt.y >= mi.rcMonitor.bottom - 3
    }
}

#[cfg(not(windows))]
fn cursor_near_bottom_edge_win() -> bool {
    false
}

static MANUAL_ISLAND_HIDDEN: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
static LAST_MANUAL_HIDE: std::sync::OnceLock<Mutex<Option<std::time::Instant>>> =
    std::sync::OnceLock::new();

/// Quickly collapses Island Taskbar on user click (`⌄` button).
/// Moving the cursor to the bottom 3px edge of the screen or opening Start/Flyout restores it immediately.
pub fn collapse_island_manual(app: &AppHandle) {
    use std::sync::atomic::Ordering;
    MANUAL_ISLAND_HIDDEN.store(true, Ordering::SeqCst);
    let lock = LAST_MANUAL_HIDE.get_or_init(|| Mutex::new(None));
    if let Ok(mut g) = lock.lock() {
        *g = Some(std::time::Instant::now());
    }
    for m in ["tray_overflow", "quick_flyout", "calendar_flyout", "perf_bento"] {
        if let Some(mw) = app.get_webview_window(m) {
            let _ = mw.hide();
        }
    }
    if let Some(island) = app.get_webview_window("island") {
        let _ = island.hide();
    }
    log_line("island collapsed manually");
}

/// Automatically hides Island Taskbar during fullscreen movies/games OR manual collapse,
/// with smooth bottom-edge mouse peek!
pub fn sync_island_fullscreen_state(app: &AppHandle, hidden_by_fs: &std::sync::atomic::AtomicBool) {
    use std::sync::atomic::Ordering;

    if is_lock_curtain_visible(app) {
        if let Some(lock_win) = app.get_webview_window("lock_curtain") {
            set_z_order_win(&lock_win, true);
            if !lock_win.is_focused().unwrap_or(true) {
                force_foreground_win(&lock_win);
            }
        }
        return;
    }

    let Some(island) = app.get_webview_window("island") else {
        return;
    };

    let overlay_open = [
        "spotlight",
        "tray_overflow",
        "quick_flyout",
        "calendar_flyout",
        "perf_bento",
    ]
        .iter()
        .any(|lbl| {
            app.get_webview_window(lbl)
                .and_then(|w| w.is_visible().ok())
                .unwrap_or(false)
        });

    if MANUAL_ISLAND_HIDDEN.load(Ordering::SeqCst) {
        let grace_elapsed = LAST_MANUAL_HIDE
            .get_or_init(|| Mutex::new(None))
            .lock()
            .ok()
            .and_then(|g| g.map(|ts| ts.elapsed().as_millis() >= 900))
            .unwrap_or(true);

        if overlay_open || (grace_elapsed && cursor_near_bottom_edge_win()) {
            MANUAL_ISLAND_HIDDEN.store(false, Ordering::SeqCst);
            hidden_by_fs.store(false, Ordering::SeqCst);
            let _ = island.show();
            mark_as_tool_window(&island);
            set_z_order_win(&island, true);
        }
        return;
    }

    let (is_fs, near_edge, in_dock_zone) = check_fullscreen_and_cursor_win(std::process::id());
    let was_hidden = hidden_by_fs.load(Ordering::SeqCst);

    if is_fs && !overlay_open {
        if was_hidden {
            if near_edge {
                // User pushed mouse to very bottom edge -> peek Island cleanly!
                let _ = island.show();
                mark_as_tool_window(&island);
                set_z_order_win(&island, true);
                hidden_by_fs.store(false, Ordering::SeqCst);
            }
        } else if !in_dock_zone {
            // Fullscreen movie/game active & mouse is up on the content -> hide Island completely!
            let _ = island.hide();
            hidden_by_fs.store(true, Ordering::SeqCst);
        }
    } else if was_hidden {
        // Exited fullscreen (or user opened Start/QuickFlyout/Tray) -> restore Island immediately!
        let _ = island.show();
        mark_as_tool_window(&island);
        set_z_order_win(&island, true);
        hidden_by_fs.store(false, Ordering::SeqCst);
    }
}

static LAST_OVERLAY_BLUR: std::sync::OnceLock<Mutex<Option<(String, std::time::Instant)>>> =
    std::sync::OnceLock::new();
static LAST_OVERLAY_OPEN: std::sync::OnceLock<Mutex<Option<(String, std::time::Instant)>>> =
    std::sync::OnceLock::new();

fn record_overlay_open(label: &str) {
    let lock = LAST_OVERLAY_OPEN.get_or_init(|| Mutex::new(None));
    if let Ok(mut g) = lock.lock() {
        *g = Some((label.to_string(), std::time::Instant::now()));
    }
}

fn opened_recently(label: &str, within_ms: u128) -> bool {
    let lock = LAST_OVERLAY_OPEN.get_or_init(|| Mutex::new(None));
    if let Ok(g) = lock.lock() {
        if let Some((ref lbl, ts)) = *g {
            if lbl == label && ts.elapsed().as_millis() <= within_ms {
                return true;
            }
        }
    }
    false
}

fn record_overlay_blur(label: &str) {
    let lock = LAST_OVERLAY_BLUR.get_or_init(|| Mutex::new(None));
    if let Ok(mut g) = lock.lock() {
        *g = Some((label.to_string(), std::time::Instant::now()));
    }
}

fn blurred_recently(label: &str, within_ms: u128) -> bool {
    let lock = LAST_OVERLAY_BLUR.get_or_init(|| Mutex::new(None));
    if let Ok(mut g) = lock.lock() {
        if let Some((ref lbl, ts)) = *g {
            if lbl == label && ts.elapsed().as_millis() <= within_ms {
                *g = None;
                return true;
            }
        }
    }
    false
}

static LAST_FLYOUT_TAB: std::sync::OnceLock<Mutex<String>> = std::sync::OnceLock::new();

fn set_last_flyout_tab(tab: &str) {
    let lock = LAST_FLYOUT_TAB.get_or_init(|| Mutex::new("wifi".to_string()));
    if let Ok(mut g) = lock.lock() {
        *g = tab.to_string();
    }
}

fn get_last_flyout_tab() -> String {
    let lock = LAST_FLYOUT_TAB.get_or_init(|| Mutex::new("wifi".to_string()));
    lock.lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "wifi".to_string())
}

/// Opens or toggles the Obsidian Silk Quick Settings Flyout ("wifi" or "audio") right above the Island Taskbar.
pub fn open_quick_flyout(app: &AppHandle, tab: &str) -> Result<bool, String> {
    if is_lock_curtain_visible(app) {
        return Ok(false);
    }
    let clean_tab = if tab == "audio" { "audio" } else { "wifi" };
    let prev_tab = get_last_flyout_tab();

    if app.get_webview_window("quick_flyout").is_none() {
        let _ = ensure_hud_window(app, "quick_flyout", false)?;
    }

    if let Some(win) = app.get_webview_window("quick_flyout") {
        let visible = win.is_visible().unwrap_or(false);
        if visible && prev_tab == clean_tab {
            let _ = win.hide();
            return Ok(false);
        }
        if !visible && prev_tab == clean_tab && blurred_recently("quick_flyout", 240) {
            return Ok(false);
        }

        // Hide center modals cleanly if open
        for m in ["spotlight", "tray_overflow", "calendar_flyout", "perf_bento"] {
            if let Some(mw) = app.get_webview_window(m) {
                let _ = mw.hide();
            }
        }

        set_last_flyout_tab(clean_tab);
        record_overlay_open("quick_flyout");
        let _ = win.show();
        mark_as_tool_window(&win);
        set_z_order_win(&win, true);
        force_foreground_win(&win);
        let _ = win.emit("quick_flyout-opened", clean_tab);
        log_line(&format!("quick_flyout opened (tab={})", clean_tab));
        return Ok(true);
    }
    Ok(false)
}

pub fn hide_quick_flyout(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("quick_flyout") {
        let _ = win.hide();
    }
}

pub fn toggle_perf_bento(app: &AppHandle) -> Result<bool, String> {
    if is_lock_curtain_visible(app) {
        return Ok(false);
    }
    if app.get_webview_window("perf_bento").is_none() {
        let _ = ensure_hud_window(app, "perf_bento", false)?;
    }
    if let Some(win) = app.get_webview_window("perf_bento") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
            return Ok(false);
        }
        if blurred_recently("perf_bento", 240) {
            return Ok(false);
        }
        for m in ["spotlight", "tray_overflow", "quick_flyout", "calendar_flyout"] {
            if let Some(mw) = app.get_webview_window(m) {
                let _ = mw.hide();
            }
        }
        record_overlay_open("perf_bento");
        let _ = win.show();
        mark_as_tool_window(&win);
        set_z_order_win(&win, true);
        force_foreground_win(&win);
        let _ = win.emit("perf_bento-opened", ());
        log_line("perf_bento opened");
        return Ok(true);
    }
    Ok(false)
}

pub fn hide_perf_bento(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("perf_bento") {
        let _ = win.hide();
    }
}

pub fn toggle_tray_overflow(app: &AppHandle) -> Result<bool, String> {
    if is_lock_curtain_visible(app) {
        return Ok(false);
    }
    if app.get_webview_window("tray_overflow").is_none() {
        let _ = ensure_hud_window(app, "tray_overflow", false)?;
    }
    if let Some(win) = app.get_webview_window("tray_overflow") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
            return Ok(false);
        }
        if blurred_recently("tray_overflow", 240) {
            return Ok(false);
        }
        for m in ["spotlight", "quick_flyout", "calendar_flyout", "perf_bento"] {
            if let Some(mw) = app.get_webview_window(m) {
                let _ = mw.hide();
            }
        }
        record_overlay_open("tray_overflow");
        let _ = win.show();
        mark_as_tool_window(&win);
        set_z_order_win(&win, true);
        force_foreground_win(&win);
        let _ = win.emit("tray_overflow-opened", ());
        log_line("tray_overflow opened");
        return Ok(true);
    }
    Ok(false)
}

pub fn hide_tray_overflow(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("tray_overflow") {
        let _ = win.hide();
    }
}

pub fn toggle_calendar_flyout(app: &AppHandle) -> Result<bool, String> {
    if is_lock_curtain_visible(app) {
        return Ok(false);
    }
    if app.get_webview_window("calendar_flyout").is_none() {
        let _ = ensure_hud_window(app, "calendar_flyout", false)?;
    }
    if let Some(win) = app.get_webview_window("calendar_flyout") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
            return Ok(false);
        }
        if blurred_recently("calendar_flyout", 240) {
            return Ok(false);
        }
        for m in ["spotlight", "tray_overflow", "quick_flyout", "perf_bento"] {
            if let Some(mw) = app.get_webview_window(m) {
                let _ = mw.hide();
            }
        }
        record_overlay_open("calendar_flyout");
        let _ = win.show();
        mark_as_tool_window(&win);
        set_z_order_win(&win, true);
        force_foreground_win(&win);
        let _ = win.emit("calendar_flyout-opened", ());
        log_line("calendar_flyout opened");
        return Ok(true);
    }
    Ok(false)
}

pub fn hide_calendar_flyout(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("calendar_flyout") {
        let _ = win.hide();
    }
}

/// Shows or hides Spotlight Start Menu while cleanly hiding/restoring Desktop Clock!
pub fn set_overlay_visible(app: &AppHandle, target_label: &str, show: bool) {
    if show {
        if let Some(clk) = app.get_webview_window("desktop_clock") {
            let _ = clk.hide();
        }
        for other in ["tray_overflow", "quick_flyout", "calendar_flyout", "perf_bento"] {
            if other != target_label {
                if let Some(other_win) = app.get_webview_window(other) {
                    let _ = other_win.hide();
                }
            }
        }
        if let Some(win) = app.get_webview_window(target_label) {
            record_overlay_open(target_label);
            let _ = win.show();
            mark_as_tool_window(&win);
            set_z_order_win(&win, true);
            force_foreground_win(&win);
            let _ = win.emit(&format!("{}-opened", target_label), ());
        }
    } else {
        if let Some(win) = app.get_webview_window(target_label) {
            let _ = win.hide();
        }
        if let Some(clk) = app.get_webview_window("desktop_clock") {
            let _ = clk.show();
            set_z_order_win(&clk, false);
            mark_as_tool_window(&clk);
        }
    }
}

pub fn set_spotlight_visible(app: &AppHandle, show: bool) {
    set_overlay_visible(app, "spotlight", show);
}

/// Deterministic Spotlight toggle for physical Win key / global hotkeys (bypasses mouse-blur debounce).
pub fn toggle_spotlight_from_hotkey(app: &AppHandle) -> Result<bool, String> {
    log_line("toggle_spotlight_from_hotkey");
    if is_lock_curtain_visible(app) {
        return Ok(false);
    }
    if let Some(existing) = app.get_webview_window("spotlight") {
        let visible = existing.is_visible().unwrap_or(false);
        if visible {
            set_overlay_visible(app, "spotlight", false);
            return Ok(false);
        } else {
            set_overlay_visible(app, "spotlight", true);
            return Ok(true);
        }
    }
    let _ = ensure_hud_window(app, "spotlight", false)?;
    set_overlay_visible(app, "spotlight", true);
    Ok(true)
}

pub fn is_lock_curtain_visible(app: &AppHandle) -> bool {
    app.get_webview_window("lock_curtain")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

/// Covers the exact physical primary monitor rectangle edge-to-edge at HWND_TOPMOST (zero DPI rounding gap).
#[cfg(windows)]
fn cover_primary_monitor_win(window: &WebviewWindow) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_SHOWWINDOW};

    if let Ok(raw) = window.hwnd() {
        let hwnd = HWND(raw.0 as isize as *mut c_void);
        unsafe {
            let hmon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if GetMonitorInfoW(hmon, &mut mi).as_bool() {
                let r = mi.rcMonitor;
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOPMOST,
                    r.left,
                    r.top,
                    r.right - r.left,
                    r.bottom - r.top,
                    SWP_SHOWWINDOW,
                );
            }
        }
    }
}

#[cfg(not(windows))]
fn cover_primary_monitor_win(_window: &WebviewWindow) {}

/// Shows or hides the full-screen Mẫu 4 Ambient OLED Standby Lock Curtain cleanly.
pub fn set_lock_curtain_visible(app: &AppHandle, show: bool) {
    crate::win_key_hook::imp::set_lock_hook_active(show);

    if show {
        for lbl in [
            "spotlight",
            "tray_overflow",
            "quick_flyout",
            "calendar_flyout",
            "perf_bento",
            "desktop_clock",
            "island",
            "pill",
        ] {
            if let Some(w) = app.get_webview_window(lbl) {
                let _ = w.hide();
            }
        }
        if app.get_webview_window("lock_curtain").is_none() {
            let _ = ensure_hud_window(app, "lock_curtain", false);
        }
        if let Some(win) = app.get_webview_window("lock_curtain") {
            let (screen_w, screen_h) = monitor_logical_size(app);
            let _ = win.set_size(LogicalSize::new(screen_w, screen_h));
            let _ = win.set_position(LogicalPosition::new(0.0, 0.0));
            let _ = win.show();
            mark_as_tool_window(&win);
            cover_primary_monitor_win(&win);
            force_foreground_win(&win);
            let _ = win.emit("lock_curtain-opened", ());
            log_line("lock_curtain shown");
        }
    } else {
        if let Some(win) = app.get_webview_window("lock_curtain") {
            let _ = win.hide();
        }
        MANUAL_ISLAND_HIDDEN.store(false, std::sync::atomic::Ordering::SeqCst);
        if let Some(island) = app.get_webview_window("island") {
            let _ = island.show();
            mark_as_tool_window(&island);
            set_z_order_win(&island, true);
        }
        for lbl in ["pill", "desktop_clock"] {
            if let Some(w) = app.get_webview_window(lbl) {
                let _ = w.show();
                mark_as_tool_window(&w);
                set_z_order_win(&w, false);
            }
        }
        log_line("lock_curtain unlocked");
    }
}

/// Fast local file search across Desktop, Downloads, Documents for Start Menu!
pub fn quick_file_search_sync(query: String) -> Vec<crate::fs_engine::SearchHit> {
    use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
    use nucleo_matcher::{Config, Matcher, Utf32Str};

    let q = query.trim();
    if q.len() < 2 {
        return Vec::new();
    }

    let roots: Vec<PathBuf> = [dirs::desktop_dir(), dirs::download_dir(), dirs::document_dir()]
        .into_iter()
        .flatten()
        .filter(|p| p.exists())
        .collect();

    let mut matcher = Matcher::new(Config::DEFAULT.match_paths());
    let pattern = Pattern::parse(q, CaseMatching::Ignore, Normalization::Smart);
    let mut buf = Vec::new();
    let mut hits = Vec::new();
    let mut visited = 0usize;

    'outer: for root in roots {
        for entry in WalkDir::new(&root)
            .max_depth(3)
            .skip_hidden(true)
            .into_iter()
            .flatten()
        {
            visited += 1;
            if visited > 14_000 {
                break 'outer;
            }
            if entry.depth() == 0 {
                continue;
            }
            let name = entry.file_name().to_string_lossy();
            let hay = Utf32Str::new(&name, &mut buf);
            if let Some(score) = pattern.score(hay, &mut matcher) {
                let is_dir = entry.file_type().is_dir();
                let size = if is_dir {
                    0
                } else {
                    entry.metadata().map(|m| m.len()).unwrap_or(0)
                };
                hits.push(crate::fs_engine::SearchHit {
                    name: name.to_string(),
                    path: entry.path().to_string_lossy().to_string(),
                    is_dir,
                    size,
                    score,
                });
            }
        }
    }

    hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.name.len().cmp(&b.name.len())));
    hits.truncate(8);
    hits
}

/// Reliably brings a window to the Windows 11 foreground even from background hotkeys,
/// toolbars, or when dismissing Windows 11 StartMenuExperienceHost / SearchHost.
#[cfg(windows)]
pub fn force_foreground_win(window: &WebviewWindow) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
        KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId,
        IsIconic, SetForegroundWindow, ShowWindow, ASFW_ANY, SW_RESTORE, SW_SHOW,
    };

    if let Ok(raw) = window.hwnd() {
        let hwnd = HWND(raw.0 as isize as *mut c_void);
        unsafe {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let fg = GetForegroundWindow();
            let fg_tid = if !fg.0.is_null() {
                GetWindowThreadProcessId(fg, None)
            } else {
                0
            };
            let win_tid = GetWindowThreadProcessId(hwnd, None);
            let cur_tid = GetCurrentThreadId();

            let att_win = fg_tid != 0
                && win_tid != 0
                && win_tid != fg_tid
                && AttachThreadInput(win_tid, fg_tid, true).as_bool();
            let att_cur = fg_tid != 0
                && cur_tid != fg_tid
                && cur_tid != win_tid
                && AttachThreadInput(cur_tid, fg_tid, true).as_bool();

            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOW);
            }
            let _ = BringWindowToTop(hwnd);
            let _ = SetForegroundWindow(hwnd);

            // If Windows 11 Foreground Lock still held focus (e.g. SearchHost/StartMenu or another app),
            // pulse a masked Alt (VK_MENU, dwExtraInfo=0xAE74) to unlock SetForegroundWindow cleanly.
            if GetForegroundWindow() != hwnd {
                let alt_pulse = [
                    INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: VIRTUAL_KEY(0x12), // VK_MENU
                                wScan: 0x38,
                                dwFlags: KEYEVENTF_EXTENDEDKEY,
                                time: 0,
                                dwExtraInfo: 0xAE74,
                            },
                        },
                    },
                    INPUT {
                        r#type: INPUT_KEYBOARD,
                        Anonymous: INPUT_0 {
                            ki: KEYBDINPUT {
                                wVk: VIRTUAL_KEY(0x12),
                                wScan: 0x38,
                                dwFlags: KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP,
                                time: 0,
                                dwExtraInfo: 0xAE74,
                            },
                        },
                    },
                ];
                let _ = SendInput(&alt_pulse, std::mem::size_of::<INPUT>() as i32);
                let _ = BringWindowToTop(hwnd);
                let _ = SetForegroundWindow(hwnd);
            }

            if att_cur {
                let _ = AttachThreadInput(cur_tid, fg_tid, false);
            }
            if att_win {
                let _ = AttachThreadInput(win_tid, fg_tid, false);
            }
        }
    }
    let _ = window.set_focus();
}

#[cfg(not(windows))]
pub fn force_foreground_win(window: &WebviewWindow) {
    let _ = window.set_focus();
}

/// Hides or shows the native Windows 11 taskbar cleanly via Win32 Shell_TrayWnd + SHAppBarMessage.
#[cfg(windows)]
pub fn set_native_taskbar_hidden(hide: bool) {
    use windows::core::w;
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA};
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, ShowWindow, SW_HIDE, SW_SHOW};

    unsafe {
        if let Ok(tray) = FindWindowW(w!("Shell_TrayWnd"), None) {
            if !tray.0.is_null() {
                let mut abd = APPBARDATA {
                    cbSize: std::mem::size_of::<APPBARDATA>() as u32,
                    hWnd: tray,
                    lParam: LPARAM(if hide { ABS_AUTOHIDE as isize } else { 0 }),
                    ..Default::default()
                };
                let _ = SHAppBarMessage(ABM_SETSTATE, &mut abd);
                let _ = ShowWindow(tray, if hide { SW_HIDE } else { SW_SHOW });
            }
        }
        if let Ok(sec) = FindWindowW(w!("Shell_SecondaryTrayWnd"), None) {
            if !sec.0.is_null() {
                let _ = ShowWindow(sec, if hide { SW_HIDE } else { SW_SHOW });
            }
        }
    }
}

#[cfg(not(windows))]
pub fn set_native_taskbar_hidden(_hide: bool) {}

/// Forces Win32 WS_EX_TOOLWINDOW (and strips WS_EX_APPWINDOW) so HUD overlays NEVER show in Taskbar or Alt+Tab.
#[cfg(windows)]
pub fn mark_as_tool_window(window: &WebviewWindow) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };

    if let Ok(raw) = window.hwnd() {
        let hwnd = HWND(raw.0 as isize as *mut c_void);
        unsafe {
            let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let new_ex = (ex | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0;
            let _ = SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex as i32);
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
    let _ = window.set_skip_taskbar(true);
}

#[cfg(not(windows))]
pub fn mark_as_tool_window(_window: &WebviewWindow) {}

#[cfg(windows)]
pub fn apply_win11_dwm_chrome(window: &WebviewWindow, rounded: bool) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
        DWMWCP_DONOTROUND, DWMWCP_ROUND,
    };

    if let Ok(raw) = window.hwnd() {
        let hwnd = HWND(raw.0 as isize as *mut c_void);
        unsafe {
            let dark: i32 = 1;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                &dark as *const i32 as *const c_void,
                std::mem::size_of::<i32>() as u32,
            );
            let pref = if rounded { DWMWCP_ROUND } else { DWMWCP_DONOTROUND };
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const _ as *const c_void,
                std::mem::size_of_val(&pref) as u32,
            );
        }
    }
}

#[cfg(not(windows))]
pub fn apply_win11_dwm_chrome(_window: &WebviewWindow, _rounded: bool) {}

#[cfg(windows)]
pub fn apply_backdrop_mode(window: &WebviewWindow, mode: &str) -> Result<String, String> {
    use window_vibrancy::{
        apply_acrylic, apply_mica, apply_tabbed, clear_acrylic, clear_mica, clear_tabbed,
    };

    let _ = clear_mica(window);
    let _ = clear_tabbed(window);
    let _ = clear_acrylic(window);
    apply_win11_dwm_chrome(window, true);

    match mode {
        "mica" => {
            if apply_mica(window, Some(true)).is_err() {
                let _ = apply_acrylic(window, Some((14, 16, 22, 185)));
            }
            Ok("mica".to_string())
        }
        "mica_alt" => {
            if apply_tabbed(window, Some(true)).is_err() {
                let _ = apply_mica(window, Some(true));
            }
            Ok("mica_alt".to_string())
        }
        "acrylic" => {
            let _ = apply_acrylic(window, Some((14, 16, 22, 178)));
            Ok("acrylic".to_string())
        }
        "solid" => Ok("solid".to_string()),
        _ => Err(format!("Chế độ nền không hỗ trợ: {}", mode)),
    }
}

#[cfg(not(windows))]
pub fn apply_backdrop_mode(_window: &WebviewWindow, mode: &str) -> Result<String, String> {
    Ok(mode.to_string())
}

#[cfg(windows)]
pub fn get_active_window_title() -> String {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW};
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return "Desktop".into();
        }
        let mut buf = [0u16; 256];
        let len = GetWindowTextW(hwnd, &mut buf);
        if len > 0 {
            let title = String::from_utf16_lossy(&buf[..len as usize]);
            let trimmed = title.trim();
            if !trimmed.is_empty() && !trimmed.starts_with("Aether ") {
                return trimmed.to_string();
            }
        }
    }
    "Desktop".into()
}

#[cfg(not(windows))]
pub fn get_active_window_title() -> String {
    "Desktop".into()
}

#[cfg(windows)]
pub fn list_open_windows_win() -> Vec<OpenWindowItem> {
    use std::ffi::c_void;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE,
        GW_OWNER, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    struct CollectCtx {
        fg: isize,
        self_pid: u32,
        raw: Vec<(isize, String, u32, bool, bool)>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut CollectCtx);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }

        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TOOLWINDOW.0) != 0 || (ex_style & WS_EX_NOACTIVATE.0) != 0 {
            return BOOL(1);
        }

        let owner = GetWindow(hwnd, GW_OWNER).unwrap_or(HWND(std::ptr::null_mut()));
        if !owner.0.is_null() && (ex_style & WS_EX_APPWINDOW.0) == 0 {
            return BOOL(1);
        }

        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        );
        if cloaked != 0 {
            return BOOL(1);
        }

        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return BOOL(1);
        }

        let mut buf = vec![0u16; (len as usize) + 1];
        let written = GetWindowTextW(hwnd, &mut buf);
        if written <= 0 {
            return BOOL(1);
        }
        let title = String::from_utf16_lossy(&buf[..written as usize])
            .trim()
            .to_string();
        if title.is_empty()
            || title == "Program Manager"
            || title == "Windows Input Experience"
            || title.starts_with("Aether")
        {
            return BOOL(1);
        }

        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == ctx.self_pid {
            return BOOL(1);
        }

        let raw_h = hwnd.0 as isize;
        let is_focused = raw_h == ctx.fg;
        let is_minimized = IsIconic(hwnd).as_bool();
        ctx.raw.push((raw_h, title, pid, is_focused, is_minimized));

        BOOL(1)
    }

    let mut ctx = CollectCtx {
        fg: unsafe { GetForegroundWindow().0 as isize },
        self_pid: std::process::id(),
        raw: Vec::with_capacity(24),
    };

    unsafe {
        let _ = EnumWindows(
            Some(enum_proc),
            LPARAM(&mut ctx as *mut CollectCtx as isize),
        );
    }

    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, false);
    let pid_map: HashMap<u32, String> = sys
        .processes()
        .iter()
        .map(|(p, proc_)| (p.as_u32(), proc_.name().to_string_lossy().to_string()))
        .collect();

    ctx.raw
        .into_iter()
        .take(12)
        .map(|(hwnd, title, pid, is_focused, is_minimized)| {
            let pname = pid_map
                .get(&pid)
                .cloned()
                .unwrap_or_else(|| "App".to_string());
            OpenWindowItem {
                hwnd,
                title,
                process_name: pname,
                pid,
                is_focused,
                is_minimized,
            }
        })
        .collect()
}

#[cfg(not(windows))]
pub fn list_open_windows_win() -> Vec<OpenWindowItem> {
    Vec::new()
}

#[cfg(windows)]
pub fn activate_window_win(hwnd_raw: isize) -> Result<(), String> {
    use std::ffi::c_void;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId,
        IsIconic, SetForegroundWindow, ShowWindow, ASFW_ANY, SW_MINIMIZE, SW_RESTORE, SW_SHOW,
    };

    let hwnd = HWND(hwnd_raw as *mut c_void);
    unsafe {
        let fg = GetForegroundWindow();
        if fg == hwnd && !IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_MINIMIZE);
        } else {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let fg_tid = if !fg.0.is_null() {
                GetWindowThreadProcessId(fg, None)
            } else {
                0
            };
            let cur_tid = GetCurrentThreadId();
            let attached = fg_tid != 0 && fg_tid != cur_tid
                && AttachThreadInput(cur_tid, fg_tid, true).as_bool();

            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOW);
            }
            let _ = BringWindowToTop(hwnd);
            let _ = SetForegroundWindow(hwnd);

            if attached {
                let _ = AttachThreadInput(cur_tid, fg_tid, false);
            }
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn activate_window_win(_hwnd_raw: isize) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
pub fn system_power_action_win(action: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    log_line(&format!("system_power: {}", action));

    match action {
        "lock" => {
            std::process::Command::new("rundll32.exe")
                .args(["user32.dll,LockWorkStation"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "sleep" => {
            std::process::Command::new("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "restart" => {
            set_native_taskbar_hidden(false);
            std::process::Command::new("shutdown.exe")
                .args(["/r", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "shutdown" => {
            set_native_taskbar_hidden(false);
            std::process::Command::new("shutdown.exe")
                .args(["/s", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        "wifi" => launch_target_sync("ms-settings:network-wifi".into())?,
        "sound" => launch_target_sync("ms-settings:sound".into())?,
        "bluetooth" => launch_target_sync("ms-settings:bluetooth".into())?,
        "display" => launch_target_sync("ms-settings:display".into())?,
        "taskbar_settings" => launch_target_sync("ms-settings:taskbar".into())?,
        "settings" => launch_target_sync("ms-settings:".into())?,
        _ => return Err(format!("Hành động không hỗ trợ: {}", action)),
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn system_power_action_win(_action: &str) -> Result<(), String> {
    Ok(())
}

pub fn list_installed_apps_sync() -> Vec<InstalledApp> {
    let mut dirs_to_scan: Vec<PathBuf> = Vec::new();
    if let Ok(pd) = std::env::var("ProgramData") {
        dirs_to_scan.push(
            PathBuf::from(pd)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    if let Ok(ad) = std::env::var("APPDATA") {
        dirs_to_scan.push(
            PathBuf::from(ad)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }

    let mut seen = HashSet::<String>::new();
    let mut apps = Vec::new();

    for root in dirs_to_scan {
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(&root).max_depth(4).into_iter().flatten() {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            if ext != "lnk" && ext != "exe" {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let lower = stem.to_lowercase();
            if lower.contains("uninstall")
                || lower.contains("readme")
                || lower.contains("help")
                || lower.contains("website")
            {
                continue;
            }
            if seen.insert(lower) {
                let category = path
                    .parent()
                    .and_then(|p| p.file_name())
                    .and_then(|s| s.to_str())
                    .unwrap_or("Apps")
                    .to_string();
                apps.push(InstalledApp {
                    name: stem.to_string(),
                    path: path.to_string_lossy().to_string(),
                    category,
                });
            }
        }
    }

    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

fn monitor_logical_size(app: &AppHandle) -> (f64, f64) {
    match app.primary_monitor() {
        Ok(Some(m)) => {
            let sf = m.scale_factor();
            let sz = m.size();
            (sz.width as f64 / sf, sz.height as f64 / sf)
        }
        _ => (1920.0, 1080.0),
    }
}

/// Ensures a HUD window exists. Spotlight is created hidden and shown/hidden on demand for 0ms latency!
pub fn ensure_hud_window(app: &AppHandle, kind: &str, auto_show: bool) -> Result<WebviewWindow, String> {
    let label = match kind {
        "island"
        | "pill"
        | "desktop_clock"
        | "spotlight"
        | "tray_overflow"
        | "lock_curtain"
        | "quick_flyout"
        | "calendar_flyout"
        | "perf_bento" => kind,
        _ => return Err(format!("HUD window không hợp lệ: {}", kind)),
    };

    if let Some(existing) = app.get_webview_window(label) {
        if auto_show {
            let _ = existing.show();
            mark_as_tool_window(&existing);
            if label == "spotlight" {
                force_foreground_win(&existing);
            }
        }
        return Ok(existing);
    }

    let (screen_w, screen_h) = monitor_logical_size(app);

    let (win_w, win_h, win_x, win_y, on_top, on_bottom) = match label {
        "island" => {
            let w = 968.0_f64.min(screen_w - 28.0);
            let h = 56.0;
            (w, h, (screen_w - w) / 2.0, screen_h - h - 10.0, true, false)
        }
        "pill" => {
            let w = 316.0;
            let h = 38.0;
            (w, h, screen_w - w - 20.0, 16.0, false, true)
        }
        "desktop_clock" => {
            let w = 520.0;
            let h = 270.0;
            (w, h, (screen_w - w) / 2.0, (screen_h * 0.14).max(74.0), false, true)
        }
        "spotlight" => {
            let w = 640.0_f64.min(screen_w - 40.0);
            let h = 496.0;
            (w, h, (screen_w - w) / 2.0, (screen_h * 0.14).max(68.0), true, false)
        }
        "tray_overflow" => {
            let island_w = 968.0_f64.min(screen_w - 28.0);
            let island_right = (screen_w + island_w) / 2.0;
            let w = 348.0_f64.min(screen_w - 24.0);
            let h = 412.0_f64.min(screen_h - 100.0);
            let x = (island_right - w - 120.0).max(12.0).min(screen_w - w - 12.0);
            let y = (screen_h - 66.0 - h - 10.0).max(16.0);
            (w, h, x, y, true, false)
        }
        "quick_flyout" => {
            let island_w = 968.0_f64.min(screen_w - 28.0);
            let island_right = (screen_w + island_w) / 2.0;
            let w = 382.0_f64.min(screen_w - 24.0);
            let h = 472.0_f64.min(screen_h - 100.0);
            let x = (island_right - w).max(12.0).min(screen_w - w - 12.0);
            let y = (screen_h - 66.0 - h - 10.0).max(16.0);
            (w, h, x, y, true, false)
        }
        "calendar_flyout" => {
            let island_w = 968.0_f64.min(screen_w - 28.0);
            let island_right = (screen_w + island_w) / 2.0;
            let w = 342.0_f64.min(screen_w - 24.0);
            let h = 422.0_f64.min(screen_h - 100.0);
            let x = (island_right - w).max(12.0).min(screen_w - w - 12.0);
            let y = (screen_h - 66.0 - h - 10.0).max(16.0);
            (w, h, x, y, true, false)
        }
        "perf_bento" => {
            let w = 936.0_f64.min(screen_w - 32.0);
            let h = 528.0_f64.min(screen_h - 96.0);
            let x = (screen_w - w) / 2.0;
            let y = (screen_h - 66.0 - h - 12.0).max(18.0);
            (w, h, x, y, true, false)
        }
        "lock_curtain" => (screen_w, screen_h, 0.0, 0.0, true, false),
        _ => (600.0, 400.0, 100.0, 100.0, true, false),
    };

    let url = WebviewUrl::App("index.html".into());
    let is_opaque_curtain = label == "lock_curtain";
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(format!("Aether {}", label))
        .decorations(false)
        .transparent(!is_opaque_curtain)
        .background_color(if is_opaque_curtain {
            Color(8, 10, 15, 255)
        } else {
            Color(0, 0, 0, 0)
        })
        .visible(false)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .inner_size(win_w, win_h)
        .position(win_x, win_y);

    if on_top {
        builder = builder.always_on_top(true);
    }
    if on_bottom {
        builder = builder.always_on_bottom(true);
    }

    let win = builder
        .build()
        .map_err(|e| format!("Không tạo được cửa sổ {}: {}", label, e))?;

    let _ = win.set_size(LogicalSize::new(win_w, win_h));
    let _ = win.set_position(LogicalPosition::new(win_x, win_y));
    mark_as_tool_window(&win);
    apply_win11_dwm_chrome(
        &win,
        label == "spotlight"
            || label == "tray_overflow"
            || label == "quick_flyout"
            || label == "calendar_flyout"
            || label == "perf_bento",
    );

    if label == "spotlight"
        || label == "tray_overflow"
        || label == "quick_flyout"
        || label == "calendar_flyout"
        || label == "perf_bento"
    {
        let app_for_blur = app.clone();
        let lbl = label.to_string();
        win.on_window_event(move |ev| {
            if let tauri::WindowEvent::Focused(false) = ev {
                if opened_recently(&lbl, 180) {
                    return;
                }
                if app_for_blur
                    .get_webview_window(&lbl)
                    .and_then(|w| w.is_visible().ok())
                    .unwrap_or(false)
                {
                    record_overlay_blur(&lbl);
                    if lbl == "quick_flyout" {
                        hide_quick_flyout(&app_for_blur);
                    } else if lbl == "calendar_flyout" {
                        hide_calendar_flyout(&app_for_blur);
                    } else if lbl == "perf_bento" {
                        hide_perf_bento(&app_for_blur);
                    } else if lbl == "tray_overflow" {
                        hide_tray_overflow(&app_for_blur);
                    } else {
                        set_overlay_visible(&app_for_blur, &lbl, false);
                    }
                }
            }
        });
    }

    if label == "lock_curtain" {
        let app_for_close = app.clone();
        win.on_window_event(move |ev| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = ev {
                if is_lock_curtain_visible(&app_for_close) {
                    api.prevent_close();
                }
            }
        });
    }

    if label == "island" {
        set_native_taskbar_hidden(true);
    }

    log_line(&format!("created hud window: {} (auto_show={})", label, auto_show));
    Ok(win)
}

pub fn toggle_hud_window_impl(app: &AppHandle, kind: &str) -> Result<bool, String> {
    log_line(&format!("toggle_hud: {}", kind));
    let label = match kind {
        "island"
        | "pill"
        | "desktop_clock"
        | "spotlight"
        | "tray_overflow"
        | "calendar_flyout"
        | "lock_curtain" => kind,
        _ => return Err(format!("HUD window không hợp lệ: {}", kind)),
    };

    if label == "lock_curtain" {
        set_lock_curtain_visible(app, true);
        return Ok(true);
    }

    if label == "tray_overflow" {
        return toggle_tray_overflow(app);
    }

    if label == "calendar_flyout" {
        return toggle_calendar_flyout(app);
    }

    // Never pop Spotlight on top of an active Lock Curtain!
    if is_lock_curtain_visible(app) && label == "spotlight" {
        return Ok(false);
    }

    // Spotlight uses 0ms show/hide AND cleanly hides/restores Desktop Clock!
    if label == "spotlight" {
        if let Some(existing) = app.get_webview_window(label) {
            let visible = existing.is_visible().unwrap_or(false);
            if visible {
                set_overlay_visible(app, label, false);
                return Ok(false);
            } else {
                if blurred_recently(label, 240) {
                    return Ok(false);
                }
                set_overlay_visible(app, label, true);
                return Ok(true);
            }
        }
        let _ = ensure_hud_window(app, label, false)?;
        set_overlay_visible(app, label, true);
        return Ok(true);
    }

    if let Some(existing) = app.get_webview_window(label) {
        let _ = existing.close();
        if label == "island" {
            set_native_taskbar_hidden(false);
        }
        return Ok(false);
    }
    let _ = ensure_hud_window(app, label, false)?;
    Ok(true)
}

pub fn set_obsidian_desktop_bundle(app: &AppHandle, enable: bool) -> Result<bool, String> {
    let windows = ["island", "pill", "desktop_clock"];
    if enable {
        set_native_taskbar_hidden(true);
        for w in windows {
            let _ = ensure_hud_window(app, w, false);
        }
        // Pre-warm spotlight, tray_overflow, quick_flyout, calendar_flyout, perf_bento & lock_curtain hidden for 0ms instant response!
        let _ = ensure_hud_window(app, "spotlight", false);
        let _ = ensure_hud_window(app, "tray_overflow", false);
        let _ = ensure_hud_window(app, "quick_flyout", false);
        let _ = ensure_hud_window(app, "calendar_flyout", false);
        let _ = ensure_hud_window(app, "perf_bento", false);
        let _ = ensure_hud_window(app, "lock_curtain", false);
        Ok(true)
    } else {
        for w in windows {
            if let Some(win) = app.get_webview_window(w) {
                let _ = win.close();
            }
        }
        for overlay in [
            "spotlight",
            "tray_overflow",
            "quick_flyout",
            "calendar_flyout",
            "perf_bento",
            "lock_curtain",
        ] {
            if let Some(w) = app.get_webview_window(overlay) {
                let _ = w.hide();
            }
        }
        set_native_taskbar_hidden(false);
        Ok(false)
    }
}

#[cfg(windows)]
pub fn apply_silk_wallpaper_win() -> Result<String, String> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER,
    };

    let exe_dir_wp = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("obsidian_silk_wallpaper.png")))
        .unwrap_or_default();

    let candidates = [
        exe_dir_wp,
        PathBuf::from(r"C:\Users\HACOM\.gemini\antigravity\scratch\aether-win\assets\obsidian_silk_wallpaper.png"),
    ];

    let wp = candidates
        .into_iter()
        .find(|p| p.exists())
        .ok_or("Không tìm thấy tệp hình nền obsidian_silk_wallpaper.png")?;

    let wide: Vec<u16> = wp
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(wide.as_ptr() as *mut c_void),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
        .map_err(|e| format!("Không thể đặt hình nền Windows: {}", e))?;
    }

    Ok(wp.to_string_lossy().to_string())
}

#[cfg(not(windows))]
pub fn apply_silk_wallpaper_win() -> Result<String, String> {
    Err("Chỉ hỗ trợ trên Windows".into())
}

#[cfg(windows)]
pub fn get_autostart_win() -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            "AetherObsidianSilk",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(not(windows))]
pub fn get_autostart_win() -> bool {
    false
}

#[cfg(windows)]
pub fn set_autostart_win(enable: bool) -> Result<bool, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    if enable {
        let exe = std::env::current_exe().map_err(|e| format!("Không xác định được exe: {}", e))?;
        let val = format!("\"{}\" --startup", exe.to_string_lossy());
        let out = std::process::Command::new("reg")
            .args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "AetherObsidianSilk",
                "/t",
                "REG_SZ",
                "/d",
                &val,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Không thể ghi Registry Startup: {}", e))?;
        if !out.status.success() {
            return Err("Ghi Registry Startup thất bại".into());
        }
        Ok(true)
    } else {
        let _ = std::process::Command::new("reg")
            .args([
                "delete",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "AetherObsidianSilk",
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        Ok(false)
    }
}

#[cfg(not(windows))]
pub fn set_autostart_win(_enable: bool) -> Result<bool, String> {
    Ok(false)
}

pub fn get_hud_status_impl(app: &AppHandle, backdrop: &BackdropState) -> HudStatus {
    let mode = backdrop
        .0
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "mica".to_string());
    let spotlight_open = app
        .get_webview_window("spotlight")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    HudStatus {
        island_open: app.get_webview_window("island").is_some(),
        pill_open: app.get_webview_window("pill").is_some(),
        clock_open: app.get_webview_window("desktop_clock").is_some(),
        spotlight_open,
        backdrop_mode: mode,
        autostart_enabled: get_autostart_win(),
    }
}

pub fn focus_main_and_switch(app: &AppHandle, module: String) -> Result<(), String> {
    log_line(&format!("focus_main_and_switch: {}", module));
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        force_foreground_win(&main_win);
        let _ = main_win.emit("switch-module", module);
    }
    Ok(())
}

pub fn launch_target_sync(target: String) -> Result<(), String> {
    log_line(&format!("launch_target: {}", target));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &target])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Không thể khởi chạy {}: {}", target, e))?;
    }
    Ok(())
}
