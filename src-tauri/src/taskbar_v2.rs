//! Island Taskbar v2.1 Backend:
//! - Persistent Island visibility & pin configuration (`island_config.json`)
//! - Real Windows Taskbar pinned shortcuts (`User Pinned\TaskBar\*.lnk`) with cached 32x32 PNG icons
//! - Smart Background / Tray Apps grouping with real icons, summed RAM (MB), Focus & Quit
//! - Native Windows Tray (`Win+B`) bridge with temporary taskbar watchdog grace window

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IslandConfig {
    pub show_pinned_apps: bool,
    pub hidden_pinned_names: Vec<String>,
    pub show_perf_button: bool,
    pub show_tray_button: bool,
    pub show_hide_button: bool,
    pub show_telemetry_pill: bool,
    pub show_clock_seconds: bool,
}

impl Default for IslandConfig {
    fn default() -> Self {
        Self {
            show_pinned_apps: true,
            hidden_pinned_names: Vec::new(),
            show_perf_button: true,
            show_tray_button: true,
            show_hide_button: true,
            show_telemetry_pill: true,
            show_clock_seconds: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinnedAppItem {
    pub name: String,
    pub lnk_path: String,
    pub target_path: String,
    pub process_key: String,
    pub icon_data_uri: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundAppItem {
    pub name: String,
    pub exe_name: String,
    pub exe_path: String,
    pub ram_mb: f64,
    pub process_count: usize,
    pub hwnd: Option<isize>,
    pub is_tray_only: bool,
    pub icon_data_uri: Option<String>,
}

static NATIVE_TRAY_GRACE_UNTIL_MS: AtomicU64 = AtomicU64::new(0);
static PINNED_CACHE: OnceLock<Mutex<Option<Vec<PinnedAppItem>>>> = OnceLock::new();
static ICON_MEM_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn is_native_tray_grace_active() -> bool {
    now_epoch_ms() < NATIVE_TRAY_GRACE_UNTIL_MS.load(Ordering::SeqCst)
}

fn app_data_dir() -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("AetherSilk");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn icon_cache_dir() -> PathBuf {
    let dir = app_data_dir().join("icon_cache");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn island_config_path() -> PathBuf {
    app_data_dir().join("island_config.json")
}

pub fn load_island_config_sync() -> IslandConfig {
    let path = island_config_path();
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(cfg) = serde_json::from_str::<IslandConfig>(&text) {
            return cfg;
        }
    }
    IslandConfig::default()
}

pub fn save_island_config_sync(cfg: IslandConfig) -> Result<IslandConfig, String> {
    let path = island_config_path();
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("Không thể lưu cấu hình Taskbar: {}", e))?;
    Ok(cfg)
}

fn sanitize_cache_key(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        "app".to_string()
    } else {
        out
    }
}

fn read_png_data_uri_cached(cache_key: &str, png_path: &Path) -> Option<String> {
    let mem = ICON_MEM_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(g) = mem.lock() {
        if let Some(uri) = g.get(cache_key) {
            return Some(uri.clone());
        }
    }
    let bytes = std::fs::read(png_path).ok()?;
    if bytes.is_empty() {
        return None;
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let uri = format!("data:image/png;base64,{}", encoded);
    if let Ok(mut g) = mem.lock() {
        g.insert(cache_key.to_string(), uri.clone());
    }
    Some(uri)
}

fn derive_process_key(target_path: &str, fallback_name: &str) -> String {
    let p = Path::new(target_path);
    if let Some(stem) = p.file_stem().and_then(|s| s.to_str()) {
        let low = stem.trim().to_ascii_lowercase();
        if !low.is_empty() {
            return low;
        }
    }
    fallback_name.trim().to_ascii_lowercase()
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawPinnedLnk {
    name: String,
    lnk_path: String,
    #[serde(default)]
    target_path: String,
    #[serde(default)]
    icon_file: String,
}

#[cfg(windows)]
pub fn list_pinned_taskbar_apps_sync(force_rescan: bool) -> Vec<PinnedAppItem> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let cache = PINNED_CACHE.get_or_init(|| Mutex::new(None));
    if !force_rescan {
        if let Ok(g) = cache.lock() {
            if let Some(ref items) = *g {
                return items.clone();
            }
        }
    } else if let Ok(mut mem) = ICON_MEM_CACHE.get_or_init(|| Mutex::new(HashMap::new())).lock() {
        mem.clear();
    }

    let Ok(appdata) = std::env::var("APPDATA") else {
        return Vec::new();
    };
    let pinned_dir = PathBuf::from(appdata)
        .join("Microsoft")
        .join("Internet Explorer")
        .join("Quick Launch")
        .join("User Pinned")
        .join("TaskBar");

    if !pinned_dir.exists() {
        return Vec::new();
    }

    let cache_dir = icon_cache_dir();
    let force_flag = if force_rescan { "$true" } else { "$false" };
    let dir_escaped = pinned_dir.to_string_lossy().replace('\'', "''");
    let cache_escaped = cache_dir.to_string_lossy().replace('\'', "''");

    let ps_script = format!(
        r#"[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$dir = '{dir}'
$cache = '{cache}'
$force = {force}
$shell = New-Object -ComObject WScript.Shell
$items = @()
$lnks = Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -ErrorAction SilentlyContinue | Sort-Object Name
foreach ($f in $lnks) {{
  $target = ''
  $iconSrc = ''
  try {{
    $sc = $shell.CreateShortcut($f.FullName)
    $target = [string]$sc.TargetPath
    $il = [string]$sc.IconLocation
    if ($il -and $il.Contains(',')) {{
      $cand = $il.Split(',')[0].Trim()
      if ($cand -and (Test-Path -LiteralPath $cand)) {{ $iconSrc = $cand }}
    }}
  }} catch {{}}
  if (-not $iconSrc) {{
    if ($target -and (Test-Path -LiteralPath $target)) {{ $iconSrc = $target }}
    else {{ $iconSrc = $f.FullName }}
  }}
  $safe = ($f.BaseName.ToLower() -replace '[^a-z0-9]', '_')
  if (-not $safe) {{ $safe = 'app' }}
  $pngPath = Join-Path $cache ("pin_" + $safe + ".png")
  if ($force -or -not (Test-Path -LiteralPath $pngPath)) {{
    try {{
      $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($iconSrc)
      if ($ico) {{
        $bmp = New-Object System.Drawing.Bitmap(32, 32)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.Clear([System.Drawing.Color]::Transparent)
        $g.DrawIcon($ico, (New-Object System.Drawing.Rectangle(0, 0, 32, 32)))
        $bmp.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $g.Dispose()
        $bmp.Dispose()
        $ico.Dispose()
      }}
    }} catch {{}}
  }}
  $items += [PSCustomObject]@{{
    name = $f.BaseName
    lnkPath = $f.FullName
    targetPath = $target
    iconFile = $(if (Test-Path -LiteralPath $pngPath) {{ $pngPath }} else {{ '' }})
  }}
}}
if ($items.Count -eq 0) {{ '[]' }} else {{ ConvertTo-Json -InputObject @($items) -Compress -Depth 3 }}"#,
        dir = dir_escaped,
        cache = cache_escaped,
        force = force_flag
    );

    let out = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &ps_script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let mut result = Vec::new();
    if let Ok(o) = out {
        let stdout = String::from_utf8_lossy(&o.stdout);
        let trimmed = stdout.trim();
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
            let raw_list: Vec<RawPinnedLnk> = match val {
                serde_json::Value::Array(arr) => arr
                    .into_iter()
                    .filter_map(|v| serde_json::from_value(v).ok())
                    .collect(),
                serde_json::Value::Object(_) => serde_json::from_value::<RawPinnedLnk>(val)
                    .map(|one| vec![one])
                    .unwrap_or_default(),
                _ => Vec::new(),
            };

            for raw in raw_list {
                let pkey = derive_process_key(&raw.target_path, &raw.name);
                let icon_uri = if !raw.icon_file.is_empty() {
                    let ckey = format!("pin_{}", sanitize_cache_key(&raw.name));
                    read_png_data_uri_cached(&ckey, Path::new(&raw.icon_file))
                } else {
                    None
                };
                result.push(PinnedAppItem {
                    name: raw.name,
                    lnk_path: raw.lnk_path,
                    target_path: raw.target_path,
                    process_key: pkey,
                    icon_data_uri: icon_uri,
                });
            }
        }
    }

    if let Ok(mut g) = cache.lock() {
        *g = Some(result.clone());
    }
    result
}

#[cfg(not(windows))]
pub fn list_pinned_taskbar_apps_sync(_force_rescan: bool) -> Vec<PinnedAppItem> {
    Vec::new()
}

#[cfg(windows)]
fn extract_missing_exe_icons_batch(missing: &[(String, String)]) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    if missing.is_empty() {
        return;
    }

    let mut lines = String::from("Add-Type -AssemblyName System.Drawing\n");
    for (exe_path, png_path) in missing.iter().take(12) {
        let ep = exe_path.replace('\'', "''");
        let pp = png_path.replace('\'', "''");
        lines.push_str(&format!(
            r#"try {{
  if (Test-Path -LiteralPath '{ep}') {{
    $ico = [System.Drawing.Icon]::ExtractAssociatedIcon('{ep}')
    if ($ico) {{
      $bmp = New-Object System.Drawing.Bitmap(32, 32)
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.Clear([System.Drawing.Color]::Transparent)
      $g.DrawIcon($ico, (New-Object System.Drawing.Rectangle(0, 0, 32, 32)))
      $bmp.Save('{pp}', [System.Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose(); $bmp.Dispose(); $ico.Dispose()
    }}
  }}
}} catch {{}}
"#,
            ep = ep,
            pp = pp
        ));
    }

    let _ = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &lines,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(windows)]
fn collect_window_map_by_pid() -> (HashMap<u32, isize>, HashSet<u32>) {
    use std::ffi::c_void;
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId,
        IsWindowVisible, GWL_EXSTYLE, GW_OWNER, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW,
    };

    struct Ctx {
        hwnd_by_pid: HashMap<u32, isize>,
        visible_taskbar_pids: HashSet<u32>,
    }

    unsafe extern "system" fn proc_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut Ctx);
        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return BOOL(1);
        }

        let vis = IsWindowVisible(hwnd).as_bool();
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let owner = GetWindow(hwnd, GW_OWNER).unwrap_or(HWND(std::ptr::null_mut()));
        let len = GetWindowTextLengthW(hwnd);

        let mut cloaked: u32 = 0;
        let _ = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED,
            &mut cloaked as *mut u32 as *mut c_void,
            std::mem::size_of::<u32>() as u32,
        );

        let is_taskbar_win = vis
            && cloaked == 0
            && len > 0
            && (ex & WS_EX_TOOLWINDOW.0) == 0
            && (ex & WS_EX_NOACTIVATE.0) == 0
            && (owner.0.is_null() || (ex & WS_EX_APPWINDOW.0) != 0);

        if is_taskbar_win {
            ctx.visible_taskbar_pids.insert(pid);
            ctx.hwnd_by_pid.insert(pid, hwnd.0 as isize);
        } else if len > 0 && owner.0.is_null() {
            ctx.hwnd_by_pid.entry(pid).or_insert(hwnd.0 as isize);
        }
        BOOL(1)
    }

    let mut ctx = Ctx {
        hwnd_by_pid: HashMap::new(),
        visible_taskbar_pids: HashSet::new(),
    };
    unsafe {
        let _ = EnumWindows(Some(proc_cb), LPARAM(&mut ctx as *mut Ctx as isize));
    }
    (ctx.hwnd_by_pid, ctx.visible_taskbar_pids)
}

fn friendly_app_name(exe_name: &str) -> String {
    let stem = Path::new(exe_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(exe_name);
    match stem.to_ascii_lowercase().as_str() {
        "memreduct" => "Mem Reduct".to_string(),
        "msedge" => "Microsoft Edge".to_string(),
        "code" => "Visual Studio Code".to_string(),
        "winword" => "Microsoft Word".to_string(),
        "excel" => "Microsoft Excel".to_string(),
        "powerpnt" => "PowerPoint".to_string(),
        "docker desktop" => "Docker Desktop".to_string(),
        "antigravity" => "Antigravity".to_string(),
        "onedrive" => "OneDrive".to_string(),
        "discord" => "Discord".to_string(),
        "telegram" => "Telegram".to_string(),
        "zalo" => "Zalo".to_string(),
        "steam" => "Steam".to_string(),
        "spotify" => "Spotify".to_string(),
        "unikeynt" => "UniKey".to_string(),
        "evkey64" | "evkey32" => "EVKey".to_string(),
        "everything" => "Everything".to_string(),
        "obs64" => "OBS Studio".to_string(),
        "nvidia app" => "NVIDIA App".to_string(),
        _ => {
            let mut chars = stem.chars();
            match chars.next() {
                None => stem.to_string(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        }
    }
}

fn is_excluded_background_process(exe_lower: &str, path_lower: &str) -> bool {
    if exe_lower.is_empty() || path_lower.is_empty() {
        return true;
    }
    if path_lower.contains("\\windows\\system32\\")
        || path_lower.contains("\\windows\\syswow64\\")
        || path_lower.contains("\\windows\\systemapps\\")
        || path_lower.contains("\\windows\\immersivecontrolpanel\\")
        || path_lower.contains("\\windows\\winsxs\\")
        || path_lower.ends_with("\\windows\\explorer.exe")
    {
        return true;
    }

    const BLOCKED_SUBSTRINGS: &[&str] = &[
        "aethersilk",
        "aether-win",
        "msedgewebview2",
        "webview2",
        "crashpad",
        "crashhandler",
        "updater",
        "update.exe",
        "elevation_service",
        "language_server",
        "rust-analyzer",
        "com.docker.",
        "docker-buildx",
        "vpnkit",
        "wslservice",
        "wslhost",
        "vmmem",
        "conhost",
        "openconsole",
        "runtimebroker",
        "dllhost",
        "svchost",
        "sihost",
        "ctfmon",
        "searchhost",
        "textinputhost",
        "startmenuexperiencehost",
        "shellexperiencehost",
        "backgroundtaskhost",
        "applicationframehost",
        "taskhostw",
        "widgetservice",
        "widgets.exe",
        "phoneexperiencehost",
        "securityhealth",
        "nvcontainer",
        "nvdisplay",
        "nvtelemetry",
        "nvidia web helper",
        "nvsphelper",
        "armourycrate.",
        "asusoptimization",
        "asussystemanalysis",
        "asusframework",
        "asusswitch",
        "rogliveservice",
        "lightingservice",
        "acpowernotification",
        "igfx",
        "oneapp.igcc",
        "realtek",
        "ravbg",
        "rtkaud",
        "nahimic",
        "dtsapo",
        "officeclicktorun",
        "sdxhelper",
        "ai.exe",
        "crossdeviceresume",
        "microsoftedgeupdate",
        "identity_helper",
        "node.exe",
        "git.exe",
        "rg.exe",
        "esbuild.exe",
        "cargo.exe",
        "rustc.exe",
        "powershell.exe",
        "pwsh.exe",
        "cmd.exe",
        "ssh-agent",
        "gpg-agent",
        "subprocess",
        "helper.exe",
        "service.exe",
        "daemon.exe",
        "broker.exe",
        "installer",
        "setup.exe",
    ];

    // Keep well-known user tray apps even if their path is unusual
    const ALLOWED_USER_APPS: &[&str] = &[
        "docker desktop.exe",
        "memreduct.exe",
        "unikeynt.exe",
        "evkey64.exe",
        "evkey32.exe",
        "discord.exe",
        "telegram.exe",
        "zalo.exe",
        "steam.exe",
        "spotify.exe",
        "onedrive.exe",
        "everything.exe",
        "sharex.exe",
        "powertoys.exe",
        "obs64.exe",
        "idman.exe",
        "qbittorrent.exe",
        "dropbox.exe",
        "slack.exe",
        "notion.exe",
        "antigravity.exe",
        "code.exe",
        "msedge.exe",
        "chrome.exe",
        "firefox.exe",
        "brave.exe",
        "winword.exe",
        "excel.exe",
        "nvidia app.exe",
    ];
    if ALLOWED_USER_APPS.contains(&exe_lower) {
        return false;
    }

    BLOCKED_SUBSTRINGS.iter().any(|s| exe_lower.contains(s))
}

#[cfg(windows)]
pub fn list_background_apps_sync() -> Vec<BackgroundAppItem> {
    let self_pid = std::process::id();
    let (hwnd_by_pid, visible_taskbar_pids) = collect_window_map_by_pid();

    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        false,
        ProcessRefreshKind::nothing()
            .with_memory()
            .with_exe(UpdateKind::OnlyIfNotSet),
    );

    struct Group {
        exe_name: String,
        exe_path: String,
        ram_bytes: u64,
        count: usize,
        hwnd: Option<isize>,
        has_visible_window: bool,
    }

    let mut groups: HashMap<String, Group> = HashMap::new();
    for (pid, proc_) in sys.processes() {
        let p_u32 = pid.as_u32();
        if p_u32 == self_pid {
            continue;
        }
        let exe_name = proc_.name().to_string_lossy().to_string();
        let exe_path = proc_
            .exe()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let exe_lower = exe_name.to_ascii_lowercase();
        let path_lower = exe_path.to_ascii_lowercase();

        if is_excluded_background_process(&exe_lower, &path_lower) {
            continue;
        }

        let is_vis = visible_taskbar_pids.contains(&p_u32);
        let win_h = hwnd_by_pid.get(&p_u32).copied();

        let entry = groups.entry(exe_lower).or_insert_with(|| Group {
            exe_name: exe_name.clone(),
            exe_path: exe_path.clone(),
            ram_bytes: 0,
            count: 0,
            hwnd: None,
            has_visible_window: false,
        });
        entry.ram_bytes = entry.ram_bytes.saturating_add(proc_.memory());
        entry.count += 1;
        if is_vis {
            entry.has_visible_window = true;
            if let Some(h) = win_h {
                entry.hwnd = Some(h);
            }
        } else if entry.hwnd.is_none() {
            entry.hwnd = win_h;
        }
    }

    let mut ranked: Vec<Group> = groups.into_values().collect();
    // Tray/background-only apps first, then by RAM descending
    ranked.sort_by(|a, b| {
        a.has_visible_window
            .cmp(&b.has_visible_window)
            .then_with(|| b.ram_bytes.cmp(&a.ram_bytes))
    });
    ranked.truncate(16);

    let cache_dir = icon_cache_dir();
    let mut missing_icons: Vec<(String, String)> = Vec::new();
    for g in &ranked {
        let ckey = format!("exe_{}", sanitize_cache_key(&g.exe_name));
        let png = cache_dir.join(format!("{}.png", ckey));
        if !png.exists() && !g.exe_path.is_empty() {
            missing_icons.push((g.exe_path.clone(), png.to_string_lossy().to_string()));
        }
    }
    if !missing_icons.is_empty() {
        extract_missing_exe_icons_batch(&missing_icons);
    }

    ranked
        .into_iter()
        .map(|g| {
            let ckey = format!("exe_{}", sanitize_cache_key(&g.exe_name));
            let png = cache_dir.join(format!("{}.png", ckey));
            let icon_uri = read_png_data_uri_cached(&ckey, &png);
            let ram_mb = ((g.ram_bytes as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0;
            BackgroundAppItem {
                name: friendly_app_name(&g.exe_name),
                exe_name: g.exe_name,
                exe_path: g.exe_path,
                ram_mb,
                process_count: g.count,
                hwnd: g.hwnd,
                is_tray_only: !g.has_visible_window,
                icon_data_uri: icon_uri,
            }
        })
        .collect()
}

#[cfg(not(windows))]
pub fn list_background_apps_sync() -> Vec<BackgroundAppItem> {
    Vec::new()
}

pub fn quit_background_app_sync(exe_name: String) -> Result<usize, String> {
    let target = exe_name.trim().to_ascii_lowercase();
    if target.is_empty() {
        return Err("Tên tiến trình trống".into());
    }
    const PROTECTED: &[&str] = &[
        "explorer.exe",
        "dwm.exe",
        "csrss.exe",
        "winlogon.exe",
        "wininit.exe",
        "lsass.exe",
        "services.exe",
        "smss.exe",
        "svchost.exe",
        "aethersilk.exe",
        "aether-win.exe",
    ];
    if PROTECTED.contains(&target.as_str()) {
        return Err("Không thể tắt tiến trình hệ thống cốt lõi".into());
    }

    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        false,
        ProcessRefreshKind::nothing(),
    );

    let mut killed = 0usize;
    for proc_ in sys.processes().values() {
        if proc_.name().to_string_lossy().to_ascii_lowercase() == target {
            if proc_.kill() {
                killed += 1;
            }
        }
    }
    Ok(killed)
}

/// Briefly reveals native Windows Taskbar (8s grace window) and triggers Win+B
/// so the user can still access any legacy Win32 tray icon context menu if ever needed.
#[cfg(windows)]
pub fn open_windows_native_tray_sync() -> Result<(), String> {
    use windows::core::w;
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
        KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, SetForegroundWindow, ShowWindow, SW_SHOW,
    };

    NATIVE_TRAY_GRACE_UNTIL_MS.store(now_epoch_ms().saturating_add(8000), Ordering::SeqCst);

    unsafe {
        if let Ok(tray) = FindWindowW(w!("Shell_TrayWnd"), None) {
            if !tray.0.is_null() {
                let _ = ShowWindow(tray, SW_SHOW);
                let _ = SetForegroundWindow(tray);
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(70));

        let inputs = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0x5B), // VK_LWIN
                        wScan: 0x5B,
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
                        wVk: VIRTUAL_KEY(0x42), // 'B'
                        wScan: 0x30,
                        dwFlags: KEYBD_EVENT_FLAGS(0),
                        time: 0,
                        dwExtraInfo: 0xAE74,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0x42),
                        wScan: 0x30,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0xAE74,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0x5B),
                        wScan: 0x5B,
                        dwFlags: KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0xAE74,
                    },
                },
            },
        ];
        let _ = SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_windows_native_tray_sync() -> Result<(), String> {
    Ok(())
}
