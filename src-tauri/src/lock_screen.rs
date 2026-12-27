use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

fn default_auth_mode() -> String {
    "windows".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockConfig {
    pub display_name: String,
    #[serde(default = "default_auth_mode")]
    pub auth_mode: String,
    pub pin_hash: String,
    pub pin_length: usize,
    pub show_on_startup: bool,
    pub idle_minutes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockPublicState {
    pub display_name: String,
    pub auth_mode: String,
    pub has_pin: bool,
    pub pin_length: usize,
    pub show_on_startup: bool,
    pub idle_minutes: u32,
}

pub struct LockIdleState(pub Arc<AtomicU32>);

impl LockIdleState {
    pub fn new() -> Self {
        let cfg = load_lock_config_sync();
        Self(Arc::new(AtomicU32::new(cfg.idle_minutes)))
    }
}

fn default_display_name() -> String {
    "Chủ nhân".to_string()
}

impl Default for LockConfig {
    fn default() -> Self {
        Self {
            display_name: default_display_name(),
            auth_mode: default_auth_mode(),
            pin_hash: String::new(),
            pin_length: 0,
            show_on_startup: false,
            idle_minutes: 0,
        }
    }
}

impl LockConfig {
    pub fn to_public(&self) -> LockPublicState {
        let mode = if self.auth_mode == "custom" {
            "custom".to_string()
        } else {
            "windows".to_string()
        };
        LockPublicState {
            display_name: if self.display_name.trim().is_empty() {
                default_display_name()
            } else {
                self.display_name.clone()
            },
            auth_mode: mode,
            has_pin: !self.pin_hash.is_empty(),
            pin_length: if self.pin_hash.is_empty() {
                0
            } else {
                self.pin_length.clamp(4, 32)
            },
            show_on_startup: self.show_on_startup,
            idle_minutes: self.idle_minutes,
        }
    }
}

fn config_path() -> Option<PathBuf> {
    std::env::var("LOCALAPPDATA")
        .ok()
        .map(|d| PathBuf::from(d).join("AetherSilk").join("lock_config.json"))
}

fn hash_pin(pin: &str) -> String {
    let salted = format!("aether-obsidian-silk-lock-v1:{}", pin);
    blake3::hash(salted.as_bytes()).to_hex().to_string()
}

pub fn load_lock_config_sync() -> LockConfig {
    let mut cfg = config_path()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<LockConfig>(&s).ok())
        .unwrap_or_default();
    if cfg.display_name.trim().is_empty() {
        cfg.display_name = default_display_name();
    }
    cfg
}

fn save_lock_config_raw(cfg: &LockConfig) -> Result<(), String> {
    let path = config_path().ok_or("Không tìm thấy LOCALAPPDATA")?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

pub fn get_lock_public_state_sync() -> LockPublicState {
    load_lock_config_sync().to_public()
}

pub fn save_lock_settings_sync(
    display_name: String,
    show_on_startup: bool,
    idle_minutes: u32,
    idle_atomic: &AtomicU32,
) -> Result<LockPublicState, String> {
    let mut cfg = load_lock_config_sync();
    let clean_name = display_name.trim().to_string();
    if !clean_name.is_empty() {
        cfg.display_name = clean_name;
    }
    cfg.show_on_startup = show_on_startup;
    cfg.idle_minutes = idle_minutes.min(120);
    save_lock_config_raw(&cfg)?;
    idle_atomic.store(cfg.idle_minutes, Ordering::SeqCst);
    Ok(cfg.to_public())
}

pub fn set_lock_auth_mode_sync(mode: String) -> Result<LockPublicState, String> {
    let mut cfg = load_lock_config_sync();
    cfg.auth_mode = if mode == "custom" {
        "custom".to_string()
    } else {
        "windows".to_string()
    };
    save_lock_config_raw(&cfg)?;
    Ok(cfg.to_public())
}

pub fn set_lock_pin_sync(new_secret: String) -> Result<LockPublicState, String> {
    let mut cfg = load_lock_config_sync();
    let trimmed = new_secret.trim();
    if trimmed.len() < 4 || trimmed.len() > 32 {
        return Err("Mật khẩu phải gồm 4 đến 32 ký tự".into());
    }
    cfg.pin_hash = hash_pin(trimmed);
    cfg.pin_length = trimmed.len();
    cfg.auth_mode = "custom".to_string();
    save_lock_config_raw(&cfg)?;
    Ok(cfg.to_public())
}

/// Validates the currently logged-in Windows user's real password via official Win32 LogonUserW.
/// Never stores any password on disk and closes the verification token immediately.
#[cfg(windows)]
pub fn verify_windows_password_win(password: &str) -> Result<bool, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_LOGON_FAILURE, HANDLE};
    use windows::Win32::Security::{
        LogonUserW, LOGON32_LOGON_INTERACTIVE, LOGON32_LOGON_UNLOCK, LOGON32_PROVIDER_DEFAULT,
    };

    if password.is_empty() {
        return Ok(false);
    }

    let username = std::env::var("USERNAME").map_err(|_| "Không xác định được tài khoản Windows".to_string())?;
    let user_w: Vec<u16> = std::ffi::OsStr::new(&username)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let domain_w: Vec<u16> = std::ffi::OsStr::new(".")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let pwd_w: Vec<u16> = std::ffi::OsStr::new(password)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        let mut token = HANDLE::default();
        if LogonUserW(
            PCWSTR(user_w.as_ptr()),
            PCWSTR(domain_w.as_ptr()),
            PCWSTR(pwd_w.as_ptr()),
            LOGON32_LOGON_UNLOCK,
            LOGON32_PROVIDER_DEFAULT,
            &mut token,
        )
        .is_ok()
        {
            if !token.is_invalid() {
                let _ = CloseHandle(token);
            }
            return Ok(true);
        }

        // Fallback to LOGON32_LOGON_INTERACTIVE for Microsoft / cached accounts if UNLOCK fails with non-1326 error
        let err = GetLastError();
        if err == ERROR_LOGON_FAILURE {
            return Ok(false);
        }

        let mut token2 = HANDLE::default();
        if LogonUserW(
            PCWSTR(user_w.as_ptr()),
            PCWSTR(domain_w.as_ptr()),
            PCWSTR(pwd_w.as_ptr()),
            LOGON32_LOGON_INTERACTIVE,
            LOGON32_PROVIDER_DEFAULT,
            &mut token2,
        )
        .is_ok()
        {
            if !token2.is_invalid() {
                let _ = CloseHandle(token2);
            }
            return Ok(true);
        }

        let err2 = GetLastError();
        if err2 == ERROR_LOGON_FAILURE {
            return Ok(false);
        }
        Err(format!("Lỗi xác thực Windows (mã {})", err2.0))
    }
}

#[cfg(not(windows))]
pub fn verify_windows_password_win(_password: &str) -> Result<bool, String> {
    Ok(false)
}

pub fn verify_lock_credential_sync(secret: &str) -> Result<bool, String> {
    if secret.is_empty() {
        return Ok(false);
    }
    let cfg = load_lock_config_sync();
    if cfg.auth_mode == "custom" {
        if cfg.pin_hash.is_empty() {
            return Ok(false);
        }
        return Ok(hash_pin(secret.trim()) == cfg.pin_hash);
    }
    verify_windows_password_win(secret)
}

/// Syncs our 4K Obsidian Silk wallpaper to the native Windows 11 Lock Screen via official WinRT API.
#[cfg(windows)]
pub fn sync_native_win_lockscreen_wallpaper() -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let exe_dir_wp = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("obsidian_silk_wallpaper.png")))
        .unwrap_or_default();

    let candidates = [
        exe_dir_wp,
        PathBuf::from(
            r"C:\Users\HACOM\.gemini\antigravity\scratch\aether-win\assets\obsidian_silk_wallpaper.png",
        ),
    ];

    let wp = candidates
        .into_iter()
        .find(|p| p.exists())
        .ok_or("Không tìm thấy tệp hình nền obsidian_silk_wallpaper.png")?;

    let wp_str = wp.to_string_lossy().replace('\'', "''");
    let ps_script = format!(
        r#"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0]
$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' }})[0]
[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.System.UserProfile.LockScreen, Windows.System.UserProfile, ContentType=WindowsRuntime] | Out-Null
$fileOp = [Windows.Storage.StorageFile]::GetFileFromPathAsync('{0}')
$fileTask = $asTaskGeneric.MakeGenericMethod([Windows.Storage.StorageFile]).Invoke($null, @($fileOp))
$fileTask.Wait()
$setOp = [Windows.System.UserProfile.LockScreen]::SetImageFileAsync($fileTask.Result)
$setTask = $asTaskAction.Invoke($null, @($setOp))
$setTask.Wait()
"#,
        wp_str
    );

    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Lỗi chạy WinRT LockScreen: {}", e))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Không thể đồng bộ màn hình Lock Windows: {}", stderr.trim()));
    }

    Ok(wp.to_string_lossy().to_string())
}

#[cfg(not(windows))]
pub fn sync_native_win_lockscreen_wallpaper() -> Result<String, String> {
    Err("Chỉ hỗ trợ trên Windows 11".into())
}

/// Returns how many seconds the user has been idle (no keyboard/mouse input) using Win32 GetLastInputInfo.
#[cfg(windows)]
pub fn get_system_idle_seconds_win() -> u64 {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    unsafe {
        let mut lii = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut lii).as_bool() {
            let now = GetTickCount();
            let diff_ms = now.wrapping_sub(lii.dwTime) as u64;
            return diff_ms / 1000;
        }
    }
    0
}

#[cfg(not(windows))]
pub fn get_system_idle_seconds_win() -> u64 {
    0
}
