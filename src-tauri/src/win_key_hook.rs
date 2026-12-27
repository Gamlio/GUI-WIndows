//! Zero-Flash Deferred Windows Key (VK_LWIN / VK_RWIN) Interceptor using WH_KEYBOARD_LL
//! + Self-Healing Periodic Re-Hook + UIPI Elevated-Window StartMenuExperienceHost Fallback.
//!
//! Guarantees native Windows 11 Start Menu NEVER hijacks solo Win key presses:
//! 1. Lock-free `mpsc` dispatch: `ll_keyboard_proc` NEVER calls Tokio/Tauri or `SendInput`
//!    synchronously, returning in <0.05ms so Windows 11 `LowLevelHooksTimeout` (300ms) never
//!    silently removes our hook.
//! 2. Fixed stuck-state machine: tracks `LAST_WIN_EVENT_MS` on EVERY Win DOWN/UP and resets
//!    stale `WIN_FORWARDED` / `COMBO_CONSUMED` whenever a previous combo lost its Win UP
//!    (e.g. Task View, UAC, Snipping Tool, elevated window switch).
//! 3. Self-healing 10-second `WM_TIMER` atomic re-hook: installs a fresh `WH_KEYBOARD_LL` hook
//!    before unhooking the previous one whenever Win isn't held, automatically recovering from
//!    Sleep/Hibernate/Display Switch and reclaiming top priority over ASUS ArmouryCrateKeyControl
//!    / AsusHotkey hooks.
//! 4. UIPI Safety Net (`check_and_redirect_native_start_menu`): when an elevated Administrator
//!    window has focus (where Windows UIPI blocks Medium-IL keyboard hooks), if native Windows 11
//!    `StartMenuExperienceHost.exe` opens and takes foreground uncloaked, we immediately dismiss
//!    it and open Aether Spotlight instead.

#[cfg(windows)]
pub mod imp {
    use crate::shell_hud::{
        is_lock_curtain_visible, log_line, set_lock_curtain_visible, set_spotlight_visible,
        toggle_spotlight_from_hotkey,
    };
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
    use std::sync::mpsc::{self, Sender};
    use std::sync::OnceLock;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Manager};
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
        KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetClassNameW, GetForegroundWindow, GetMessageW,
        GetWindowThreadProcessId, IsWindowVisible, KillTimer, SetTimer, SetWindowsHookExW,
        TranslateMessage, UnhookWindowsHookEx, HHOOK, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL,
        WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_TIMER,
    };

    const MASK_EXTRA_INFO: usize = 0xAE74;
    const VK_LWIN_CODE: u32 = 0x5B;
    const VK_RWIN_CODE: u32 = 0x5C;
    const VK_L_CODE: u32 = 0x4C;
    const VK_TAB_CODE: u32 = 0x09;
    const VK_ESCAPE_CODE: u32 = 0x1B;
    const VK_SPACE_CODE: u32 = 0x20;
    const VK_F4_CODE: u32 = 0x73;
    const LLKHF_EXTENDED_FLAG: u32 = 0x01;
    const LLKHF_ALTDOWN_FLAG: u32 = 0x20;
    const REHOOK_INTERVAL_MS: u32 = 10_000;

    #[derive(Debug, Clone, Copy)]
    enum HookAction {
        ToggleSpotlight,
        OpenLockCurtain,
        InjectCombo {
            win_vk: u16,
            comp_vk: u16,
            comp_scan: u16,
            comp_extended: bool,
        },
    }

    static WIN_HELD: AtomicBool = AtomicBool::new(false);
    static WIN_FORWARDED: AtomicBool = AtomicBool::new(false);
    static COMBO_CONSUMED: AtomicBool = AtomicBool::new(false);
    static LOCK_ACTIVE: AtomicBool = AtomicBool::new(false);
    static HELD_WIN_VK: AtomicU16 = AtomicU16::new(VK_LWIN_CODE as u16);
    static WIN_DOWN_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_WIN_EVENT_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_COMBO_FORWARD_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_START_REDIRECT_MS: AtomicU64 = AtomicU64::new(0);
    static WAS_NATIVE_START_FG: AtomicBool = AtomicBool::new(false);
    static ACTION_TX: OnceLock<Sender<HookAction>> = OnceLock::new();

    pub fn set_lock_hook_active(active: bool) {
        LOCK_ACTIVE.store(active, Ordering::SeqCst);
        if active {
            WIN_HELD.store(false, Ordering::SeqCst);
            WIN_FORWARDED.store(false, Ordering::SeqCst);
            COMBO_CONSUMED.store(false, Ordering::SeqCst);
        }
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    unsafe fn is_any_modifier_down() -> bool {
        (GetAsyncKeyState(0x10) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(0x11) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0
    }

    unsafe fn is_any_win_physically_down() -> bool {
        (GetAsyncKeyState(VK_LWIN_CODE as i32) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(VK_RWIN_CODE as i32) as u16 & 0x8000) != 0
    }

    unsafe fn inject_win_and_companion_down(
        win_vk: u16,
        comp_vk: u16,
        comp_scan: u16,
        comp_extended: bool,
    ) {
        let companion_flags = if comp_extended {
            KEYEVENTF_EXTENDEDKEY
        } else {
            KEYBD_EVENT_FLAGS(0)
        };
        let win_scan = if win_vk == VK_RWIN_CODE as u16 {
            0x5C
        } else {
            0x5B
        };

        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(win_vk),
                        wScan: win_scan,
                        dwFlags: KEYEVENTF_EXTENDEDKEY,
                        time: 0,
                        dwExtraInfo: MASK_EXTRA_INFO,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(comp_vk),
                        wScan: comp_scan,
                        dwFlags: companion_flags,
                        time: 0,
                        dwExtraInfo: MASK_EXTRA_INFO,
                    },
                },
            },
        ];
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }

    unsafe extern "system" fn ll_keyboard_proc(
        n_code: i32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        if n_code >= 0 {
            let kb = *(l_param.0 as *const KBDLLHOOKSTRUCT);

            // Never intercept our own tagged SendInput events (0xAE74).
            // NOTE: We intentionally do NOT blindly skip all LLKHF_INJECTED events because
            // ASUS ArmouryCrateKeyControl / AsusHotkey / keyboard macro filters may mark
            // remapped hardware Win presses as injected.
            if kb.dwExtraInfo == MASK_EXTRA_INFO {
                return CallNextHookEx(HHOOK::default(), n_code, w_param, l_param);
            }

            let msg = w_param.0 as u32;
            let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
            let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
            let is_win = kb.vkCode == VK_LWIN_CODE || kb.vkCode == VK_RWIN_CODE;
            let now = now_ms();

            // While Mẫu 4 Lock Curtain is active, block escape/switch combos
            if LOCK_ACTIVE.load(Ordering::SeqCst) {
                if is_win {
                    return LRESULT(1);
                }
                let alt_down = (kb.flags.0 & LLKHF_ALTDOWN_FLAG) != 0
                    || (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0;
                let ctrl_down = (GetAsyncKeyState(0x11) as u16 & 0x8000) != 0;
                if alt_down
                    && matches!(
                        kb.vkCode,
                        VK_TAB_CODE | VK_ESCAPE_CODE | VK_F4_CODE | VK_SPACE_CODE
                    )
                {
                    return LRESULT(1);
                }
                if ctrl_down && kb.vkCode == VK_ESCAPE_CODE {
                    return LRESULT(1);
                }
                return CallNextHookEx(HHOOK::default(), n_code, w_param, l_param);
            }

            // Watchdog for lost Win UP across UAC / Task View / elevated windows
            if WIN_HELD.load(Ordering::SeqCst) && !is_win {
                let elapsed = now.saturating_sub(LAST_WIN_EVENT_MS.load(Ordering::SeqCst));
                if elapsed > 2000 && !is_any_win_physically_down() {
                    WIN_HELD.store(false, Ordering::SeqCst);
                    WIN_FORWARDED.store(false, Ordering::SeqCst);
                    COMBO_CONSUMED.store(false, Ordering::SeqCst);
                }
            }

            if is_win {
                if is_down {
                    let prev_ev = LAST_WIN_EVENT_MS.swap(now, Ordering::SeqCst);
                    let gap = now.saturating_sub(prev_ev);
                    let was_held = WIN_HELD.swap(true, Ordering::SeqCst);

                    // Fresh Win press OR recovered after a lost Win UP (>550ms gap after forwarded/consumed combo):
                    // ALWAYS reset WIN_FORWARDED=false so solo Win taps are NEVER leaked to Windows Start Menu!
                    let stale_after_combo = was_held
                        && gap > 550
                        && (WIN_FORWARDED.load(Ordering::SeqCst)
                            || COMBO_CONSUMED.load(Ordering::SeqCst));

                    if !was_held || stale_after_combo {
                        WIN_FORWARDED.store(false, Ordering::SeqCst);
                        COMBO_CONSUMED.store(false, Ordering::SeqCst);
                        HELD_WIN_VK.store(kb.vkCode as u16, Ordering::SeqCst);
                        WIN_DOWN_MS.store(now, Ordering::SeqCst);
                    }

                    // Swallow initial + auto-repeat Win DOWN until we know whether it's a combo
                    if !WIN_FORWARDED.load(Ordering::SeqCst) {
                        return LRESULT(1);
                    }
                } else if is_up {
                    LAST_WIN_EVENT_MS.store(now, Ordering::SeqCst);
                    let was_held = WIN_HELD.swap(false, Ordering::SeqCst);
                    let was_forwarded = WIN_FORWARDED.swap(false, Ordering::SeqCst);
                    let was_consumed = COMBO_CONSUMED.swap(false, Ordering::SeqCst);

                    if was_held && !was_forwarded {
                        // Pure solo Win tap (or Win+L consumed): swallow Win UP completely!
                        if !was_consumed {
                            if let Some(tx) = ACTION_TX.get() {
                                let _ = tx.send(HookAction::ToggleSpotlight);
                            }
                        }
                        return LRESULT(1);
                    }
                }
            } else if is_down
                && WIN_HELD.load(Ordering::SeqCst)
                && !WIN_FORWARDED.load(Ordering::SeqCst)
            {
                // First companion key pressed while Win is held!
                // Unified Win + L -> opens Mẫu 4 OLED Lock Curtain
                if kb.vkCode == VK_L_CODE && !is_any_modifier_down() {
                    COMBO_CONSUMED.store(true, Ordering::SeqCst);
                    if let Some(tx) = ACTION_TX.get() {
                        let _ = tx.send(HookAction::OpenLockCurtain);
                    }
                    return LRESULT(1);
                }

                // All other Win+combos (Win+D, Win+E, Win+Shift+S, Win+Tab, Win+Arrows, Win+V):
                // Dispatch [Win DOWN, companion DOWN] cleanly off the hook callback!
                WIN_FORWARDED.store(true, Ordering::SeqCst);
                LAST_COMBO_FORWARD_MS.store(now, Ordering::SeqCst);
                let win_vk = HELD_WIN_VK.load(Ordering::SeqCst);
                if let Some(tx) = ACTION_TX.get() {
                    let _ = tx.send(HookAction::InjectCombo {
                        win_vk,
                        comp_vk: kb.vkCode as u16,
                        comp_scan: kb.scanCode as u16,
                        comp_extended: (kb.flags.0 & LLKHF_EXTENDED_FLAG) != 0,
                    });
                }
                return LRESULT(1);
            }
        }

        CallNextHookEx(HHOOK::default(), n_code, w_param, l_param)
    }

    /// UIPI / Elevated-Window Fallback:
    /// When the user presses `Win` while an Administrator window has focus, Windows UIPI blocks
    /// Medium-IL keyboard hooks and pops up native Windows 11 `StartMenuExperienceHost.exe`.
    /// This lightweight check detects an uncloaked foreground `StartMenuExperienceHost.exe`,
    /// dismisses it cleanly, and opens Aether Spotlight instead!
    pub fn check_and_redirect_native_start_menu(app: &AppHandle) {
        if is_lock_curtain_visible(app) {
            return;
        }
        // Only redirect while our Island Desktop Shell is active
        if app.get_webview_window("island").is_none() {
            return;
        }

        let now = now_ms();
        if now.saturating_sub(LAST_START_REDIRECT_MS.load(Ordering::SeqCst)) < 900 {
            return;
        }
        // Respect intentional Win+<Key> combos (such as Win+S Windows Search) for 1.8s
        if now.saturating_sub(LAST_COMBO_FORWARD_MS.load(Ordering::SeqCst)) < 1800 {
            return;
        }

        let is_native_start = unsafe {
            let fg: HWND = GetForegroundWindow();
            if fg.0.is_null() || !IsWindowVisible(fg).as_bool() {
                false
            } else {
                let mut cloaked: u32 = 0;
                let _ = DwmGetWindowAttribute(
                    fg,
                    DWMWA_CLOAKED,
                    (&mut cloaked as *mut u32).cast::<c_void>(),
                    std::mem::size_of::<u32>() as u32,
                );
                if cloaked != 0 {
                    false
                } else {
                    let mut cls_buf = [0u16; 96];
                    let cls_len = GetClassNameW(fg, &mut cls_buf);
                    let cls = if cls_len > 0 {
                        String::from_utf16_lossy(&cls_buf[..cls_len as usize])
                    } else {
                        String::new()
                    };
                    if cls != "Windows.UI.Core.CoreWindow" {
                        false
                    } else {
                        let mut pid: u32 = 0;
                        let _ = GetWindowThreadProcessId(fg, Some(&mut pid));
                        if pid == 0 {
                            false
                        } else if let Ok(hproc) =
                            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                        {
                            let mut path_buf = [0u16; 260];
                            let mut size = path_buf.len() as u32;
                            let ok = QueryFullProcessImageNameW(
                                hproc,
                                PROCESS_NAME_WIN32,
                                PWSTR(path_buf.as_mut_ptr()),
                                &mut size,
                            )
                            .is_ok();
                            let _ = CloseHandle(hproc);
                            if ok && size > 0 {
                                let full = String::from_utf16_lossy(&path_buf[..size as usize]);
                                let lower = full.to_ascii_lowercase();
                                lower.ends_with("\\startmenuexperiencehost.exe")
                                    || lower.ends_with("\\searchhost.exe")
                            } else {
                                false
                            }
                        } else {
                            false
                        }
                    }
                }
            }
        };

        let was_native = WAS_NATIVE_START_FG.swap(is_native_start, Ordering::SeqCst);

        // Rising-edge only: never loop if SearchHost/StartMenu stays open
        if is_native_start && !was_native {
            LAST_START_REDIRECT_MS.store(now, Ordering::SeqCst);
            log_line("UIPI fallback: native Start/SearchHost detected -> dismissing & opening Aether Spotlight");
            let app_bg = app.clone();
            tauri::async_runtime::spawn(async move {
                // 1. Dismiss native SearchHost / StartMenuExperienceHost cleanly with masked ESC
                unsafe {
                    let esc = [
                        INPUT {
                            r#type: INPUT_KEYBOARD,
                            Anonymous: INPUT_0 {
                                ki: KEYBDINPUT {
                                    wVk: VIRTUAL_KEY(VK_ESCAPE_CODE as u16),
                                    wScan: 0x01,
                                    dwFlags: KEYBD_EVENT_FLAGS(0),
                                    time: 0,
                                    dwExtraInfo: MASK_EXTRA_INFO,
                                },
                            },
                        },
                        INPUT {
                            r#type: INPUT_KEYBOARD,
                            Anonymous: INPUT_0 {
                                ki: KEYBDINPUT {
                                    wVk: VIRTUAL_KEY(VK_ESCAPE_CODE as u16),
                                    wScan: 0x01,
                                    dwFlags: KEYEVENTF_KEYUP,
                                    time: 0,
                                    dwExtraInfo: MASK_EXTRA_INFO,
                                },
                            },
                        },
                    ];
                    let _ = SendInput(&esc, std::mem::size_of::<INPUT>() as i32);
                }
                // 2. Wait 95ms so Windows finishes dismissing SearchHost before focusing Spotlight
                tokio::time::sleep(std::time::Duration::from_millis(95)).await;
                let app_ui = app_bg.clone();
                let _ = app_bg.run_on_main_thread(move || {
                    set_spotlight_visible(&app_ui, true);
                });
            });
        }
    }

    pub fn start_win_key_hook(app: AppHandle) {
        let (tx, rx) = mpsc::channel::<HookAction>();
        let _ = ACTION_TX.set(tx);

        // Dedicated non-blocking worker thread executes Spotlight/Lock/SendInput off the LL hook!
        let app_worker = app.clone();
        std::thread::spawn(move || {
            for action in rx {
                match action {
                    HookAction::ToggleSpotlight => {
                        let h = app_worker.clone();
                        let _ = app_worker.run_on_main_thread(move || {
                            let _ = toggle_spotlight_from_hotkey(&h);
                        });
                    }
                    HookAction::OpenLockCurtain => {
                        let h = app_worker.clone();
                        let _ = app_worker.run_on_main_thread(move || {
                            set_lock_curtain_visible(&h, true);
                        });
                    }
                    HookAction::InjectCombo {
                        win_vk,
                        comp_vk,
                        comp_scan,
                        comp_extended,
                    } => unsafe {
                        inject_win_and_companion_down(win_vk, comp_vk, comp_scan, comp_extended);
                    },
                }
            }
        });

        // Dedicated Win32 message-pump thread for WH_KEYBOARD_LL + 10s self-healing re-hook timer
        std::thread::spawn(|| unsafe {
            let mut active_hook: Option<HHOOK> =
                match SetWindowsHookExW(WH_KEYBOARD_LL, Some(ll_keyboard_proc), HINSTANCE::default(), 0) {
                    Ok(h) => {
                        log_line("WH_KEYBOARD_LL Deferred-LWin Zero-Flash Start replacement hook active (self-healing 10s)");
                        Some(h)
                    }
                    Err(e) => {
                        log_line(&format!("WH_KEYBOARD_LL initial install failed: {}", e));
                        None
                    }
                };

            let timer_id = SetTimer(None, 0, REHOOK_INTERVAL_MS, None);
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).into() {
                if msg.message == WM_TIMER {
                    // Self-heal & reclaim top of hook chain when Win key is idle
                    if !WIN_HELD.load(Ordering::SeqCst) && !is_any_win_physically_down() {
                        if let Ok(fresh_hook) = SetWindowsHookExW(
                            WH_KEYBOARD_LL,
                            Some(ll_keyboard_proc),
                            HINSTANCE::default(),
                            0,
                        ) {
                            if let Some(old) = active_hook.replace(fresh_hook) {
                                let _ = UnhookWindowsHookEx(old);
                            }
                        }
                    }
                    continue;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if timer_id != 0 {
                let _ = KillTimer(None, timer_id);
            }
            if let Some(h) = active_hook {
                let _ = UnhookWindowsHookEx(h);
            }
        });
    }
}

#[cfg(not(windows))]
pub mod imp {
    use tauri::AppHandle;
    pub fn start_win_key_hook(_app: AppHandle) {}
    pub fn set_lock_hook_active(_active: bool) {}
    pub fn check_and_redirect_native_start_menu(_app: &AppHandle) {}
}
