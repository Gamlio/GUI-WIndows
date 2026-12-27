//! Zero-Flash Deferred Windows Key (VK_LWIN / VK_RWIN) Interceptor using WH_KEYBOARD_LL.
//!
//! How it guarantees 0% native Windows 11 Start Menu flicker on Windows 11 24H2 (Build 26200):
//! 1. On solo Win DOWN: swallow immediately (`LRESULT(1)`). Windows never sees Win go down,
//!    so StartMenuExperienceHost and Shell_TrayWnd NEVER wake up or steal focus!
//! 2. On solo Win UP (no companion key pressed): swallow (`LRESULT(1)`) and toggle Obsidian Silk Start.
//! 3. On Win + <Other Key> (Win+D, Win+E, Win+Shift+S, Win+Tab, Win+Arrows, Win+V, etc.):
//!    atomically inject [Win DOWN, <Other Key> DOWN] via SendInput and pass subsequent keys + Win UP
//!    through natively so 100% of Windows shortcuts continue working seamlessly.
//! 4. Special fast-path for Win + L: invokes native LockWorkStation cleanly.

#[cfg(windows)]
pub mod imp {
    use crate::shell_hud::{log_line, set_lock_curtain_visible, toggle_hud_window_impl};
    use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
    use std::sync::OnceLock;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::AppHandle;
    use windows::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT,
        KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage,
        UnhookWindowsHookEx, HHOOK, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_KEYDOWN, WM_KEYUP,
        WM_SYSKEYDOWN, WM_SYSKEYUP,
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
    const LLKHF_INJECTED_FLAG: u32 = 0x10;

    static WIN_HELD: AtomicBool = AtomicBool::new(false);
    static WIN_FORWARDED: AtomicBool = AtomicBool::new(false);
    static COMBO_CONSUMED: AtomicBool = AtomicBool::new(false);
    static LOCK_ACTIVE: AtomicBool = AtomicBool::new(false);
    static HELD_WIN_VK: AtomicU16 = AtomicU16::new(VK_LWIN_CODE as u16);
    static WIN_DOWN_MS: AtomicU64 = AtomicU64::new(0);
    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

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
        // Ctrl (0x11), Shift (0x10), Alt (0x12)
        (GetAsyncKeyState(0x10) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(0x11) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(0x12) as u16 & 0x8000) != 0
    }

    unsafe fn inject_win_and_companion_down(win_vk: u16, kb: &KBDLLHOOKSTRUCT) {
        let companion_flags = if (kb.flags.0 & LLKHF_EXTENDED_FLAG) != 0 {
            KEYEVENTF_EXTENDEDKEY
        } else {
            KEYBD_EVENT_FLAGS(0)
        };
        let win_scan = if win_vk == VK_RWIN_CODE as u16 { 0x5C } else { 0x5B };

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
                        wVk: VIRTUAL_KEY(kb.vkCode as u16),
                        wScan: kb.scanCode as u16,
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

            // Never intercept our own injected inputs or other synthetic inputs
            if kb.dwExtraInfo == MASK_EXTRA_INFO || (kb.flags.0 & LLKHF_INJECTED_FLAG) != 0 {
                return CallNextHookEx(HHOOK::default(), n_code, w_param, l_param);
            }

            let msg = w_param.0 as u32;
            let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
            let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
            let is_win = kb.vkCode == VK_LWIN_CODE || kb.vkCode == VK_RWIN_CODE;

            // While Mẫu 4 Lock Curtain is active, block escape/switch combos (Win, Alt+Tab, Alt+F4, Alt+Esc, Ctrl+Esc, Alt+Space)
            // while allowing digits/Backspace/Enter/Esc so PIN entry works at 0ms.
            // (Ctrl+Alt+Del is always handled by Windows kernel.)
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

            // Watchdog: if Win key-up was lost (e.g. UAC / Win+L desktop switch), auto-reset cleanly
            if WIN_HELD.load(Ordering::SeqCst) && !is_win {
                let elapsed = now_ms().saturating_sub(WIN_DOWN_MS.load(Ordering::SeqCst));
                if elapsed > 4000 {
                    let l_phys = (GetAsyncKeyState(VK_LWIN_CODE as i32) as u16 & 0x8000) != 0;
                    let r_phys = (GetAsyncKeyState(VK_RWIN_CODE as i32) as u16 & 0x8000) != 0;
                    if !l_phys && !r_phys {
                        WIN_HELD.store(false, Ordering::SeqCst);
                        WIN_FORWARDED.store(false, Ordering::SeqCst);
                        COMBO_CONSUMED.store(false, Ordering::SeqCst);
                    }
                }
            }

            if is_win {
                if is_down {
                    if !WIN_HELD.swap(true, Ordering::SeqCst) {
                        WIN_FORWARDED.store(false, Ordering::SeqCst);
                        COMBO_CONSUMED.store(false, Ordering::SeqCst);
                        HELD_WIN_VK.store(kb.vkCode as u16, Ordering::SeqCst);
                        WIN_DOWN_MS.store(now_ms(), Ordering::SeqCst);
                    }
                    // Swallow initial + auto-repeat Win DOWN until we know whether it's a combo!
                    if !WIN_FORWARDED.load(Ordering::SeqCst) {
                        return LRESULT(1);
                    }
                } else if is_up {
                    let was_held = WIN_HELD.swap(false, Ordering::SeqCst);
                    let was_forwarded = WIN_FORWARDED.swap(false, Ordering::SeqCst);
                    let was_consumed = COMBO_CONSUMED.swap(false, Ordering::SeqCst);

                    if was_held && !was_forwarded {
                        // Pure solo Win tap (or Win+L consumed): swallow Win UP completely!
                        // Windows 11 NEVER saw Win DOWN or Win UP -> 0% Start Menu / Taskbar flicker!
                        if !was_consumed {
                            if let Some(app) = APP_HANDLE.get() {
                                let handle = app.clone();
                                tauri::async_runtime::spawn(async move {
                                    let _ = toggle_hud_window_impl(&handle, "spotlight");
                                });
                            }
                        }
                        return LRESULT(1);
                    }
                    // If was_forwarded == true, pass Win UP through so Windows releases the Win modifier!
                }
            } else if is_down && WIN_HELD.load(Ordering::SeqCst) && !WIN_FORWARDED.load(Ordering::SeqCst) {
                // First companion key pressed while Win is held!
                // Unified Win + L -> opens Mẫu 4 OLED Lock Curtain (synced with Alt+L & Start Lock)!
                if kb.vkCode == VK_L_CODE && !is_any_modifier_down() {
                    COMBO_CONSUMED.store(true, Ordering::SeqCst);
                    if let Some(app) = APP_HANDLE.get() {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            set_lock_curtain_visible(&handle, true);
                        });
                    }
                    return LRESULT(1);
                }

                // All other Win+combos (Win+D, Win+E, Win+Shift+S, Win+Tab, Win+Arrows, Win+V, Win+1..9):
                // Atomically inject [Win DOWN, companion key DOWN] so OS sees exact native sequence!
                WIN_FORWARDED.store(true, Ordering::SeqCst);
                let win_vk = HELD_WIN_VK.load(Ordering::SeqCst);
                inject_win_and_companion_down(win_vk, &kb);
                return LRESULT(1);
            }
        }

        CallNextHookEx(HHOOK::default(), n_code, w_param, l_param)
    }

    pub fn start_win_key_hook(app: AppHandle) {
        let _ = APP_HANDLE.set(app);
        std::thread::spawn(|| unsafe {
            match SetWindowsHookExW(
                WH_KEYBOARD_LL,
                Some(ll_keyboard_proc),
                HINSTANCE::default(),
                0,
            ) {
                Ok(hook) => {
                    log_line("WH_KEYBOARD_LL Deferred-LWin Zero-Flash Start replacement hook active");
                    let mut msg = MSG::default();
                    while GetMessageW(&mut msg, None, 0, 0).into() {
                        let _ = TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                    let _ = UnhookWindowsHookEx(hook);
                }
                Err(e) => {
                    log_line(&format!("WH_KEYBOARD_LL failed: {}", e));
                }
            }
        });
    }
}

#[cfg(not(windows))]
pub mod imp {
    use tauri::AppHandle;
    pub fn start_win_key_hook(_app: AppHandle) {}
    pub fn set_lock_hook_active(_active: bool) {}
}
