mod disk_analyzer;
mod fs_engine;
mod lock_screen;
mod quick_controls;
mod shell_hud;
mod sys_monitor;
mod taskbar_v2;
mod tuf_audio_studio;
mod tuf_hardware;
mod win_key_hook;

use taskbar_v2::{
    list_background_apps_sync, list_pinned_taskbar_apps_sync, load_island_config_sync,
    open_windows_native_tray_sync, quit_background_app_sync, save_island_config_sync,
    BackgroundAppItem, IslandConfig, PinnedAppItem,
};
use lock_screen::{
    get_lock_public_state_sync, get_system_idle_seconds_win, load_lock_config_sync,
    save_lock_settings_sync, set_lock_auth_mode_sync, set_lock_pin_sync,
    sync_native_win_lockscreen_wallpaper, verify_lock_credential_sync, LockIdleState,
    LockPublicState,
};
use quick_controls::{
    connect_wifi_sync, disconnect_wifi_sync, get_audio_overview_win, get_wifi_overview_sync,
    set_brightness_win, set_default_audio_device_win, set_master_mute_win, set_master_volume_win,
    AudioOverview, WifiOverview,
};
use tuf_audio_studio::{
    get_audio_studio_snapshot_win, set_app_session_audio_win, set_channel_balance_win,
    set_mic_state_win, write_eq_apo_bands, AudioStudioSnapshot, DTS_APP_URI, REALTEK_APP_URI,
};
use tuf_hardware::{
    apply_gamma_ramp_win, set_display_refresh_rate_win, ColorGradeParams, KeyboardRgbConfig,
    TabLinkItem, ThermalPolicy, TufPerfConfig, TufScenario, TufState, TufTelemetry,
};

use disk_analyzer::{
    find_duplicates_sync, scan_disk_sync, scan_safe_temp_clean_sync, CleanCategory, DiskScanResult,
    DuplicateReport, ScanCancelState,
};
use fs_engine::{
    compute_folder_size_sync, create_folder_sync, delete_to_trash_sync, fuzzy_search_sync,
    get_drives, get_quick_access, list_directory_sync, open_with_default_sync, preview_file_sync,
    rename_item_sync, reveal_in_explorer_sync, DirListing, DriveInfo, FilePreview, QuickAccessItem,
    SearchHit,
};
use shell_hud::{
    activate_window_win, apply_backdrop_mode, apply_silk_wallpaper_win, collapse_island_manual,
    ensure_native_taskbar_stays_hidden, focus_main_and_switch, get_active_window_title,
    get_hud_status_impl, hide_calendar_flyout, hide_perf_bento, hide_quick_flyout,
    hide_tray_overflow, is_lock_curtain_visible, launch_target_sync, list_installed_apps_sync,
    list_open_windows_win, log_line, mark_as_tool_window, open_quick_flyout, quick_file_search_sync,
    set_autostart_win, set_lock_curtain_visible, set_native_taskbar_hidden,
    set_obsidian_desktop_bundle, set_spotlight_visible, set_z_order_win,
    sync_island_fullscreen_state, system_power_action_win, toggle_calendar_flyout,
    toggle_hud_window_impl, toggle_perf_bento, toggle_tray_overflow,
    BackdropState, HudStatus, InstalledApp, OpenWindowItem,
};
use std::sync::atomic::Ordering;
use sys_monitor::{
    get_mini_telemetry, get_snapshot, kill_process_by_pid, set_process_priority_win, MiniTelemetry,
    MonitorState, SystemSnapshot,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

// ================= FILE EXPLORER COMMANDS =================

#[tauri::command]
fn cmd_get_drives() -> Vec<DriveInfo> {
    get_drives()
}

#[tauri::command]
fn cmd_get_quick_access() -> Vec<QuickAccessItem> {
    get_quick_access()
}

#[tauri::command]
async fn cmd_list_directory(path: String, show_hidden: bool) -> Result<DirListing, String> {
    tokio::task::spawn_blocking(move || list_directory_sync(path, show_hidden))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_preview_file(path: String) -> Result<FilePreview, String> {
    tokio::task::spawn_blocking(move || preview_file_sync(path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_fuzzy_search(
    root: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    let limit = max_results.unwrap_or(50);
    tokio::task::spawn_blocking(move || fuzzy_search_sync(root, query, limit))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_folder_size(path: String) -> Result<(u64, u64), String> {
    tokio::task::spawn_blocking(move || compute_folder_size_sync(path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
fn cmd_create_folder(parent: String, name: String) -> Result<String, String> {
    create_folder_sync(parent, name)
}

#[tauri::command]
fn cmd_rename_item(path: String, new_name: String) -> Result<String, String> {
    rename_item_sync(path, new_name)
}

#[tauri::command]
fn cmd_delete_to_trash(paths: Vec<String>) -> Result<usize, String> {
    delete_to_trash_sync(paths)
}

#[tauri::command]
fn cmd_open_item(path: String) -> Result<(), String> {
    open_with_default_sync(path)
}

#[tauri::command]
fn cmd_reveal_in_explorer(path: String) -> Result<(), String> {
    reveal_in_explorer_sync(path)
}

// ================= TASK MANAGER COMMANDS =================

#[tauri::command]
async fn cmd_system_snapshot(state: State<'_, MonitorState>) -> Result<SystemSnapshot, String> {
    get_snapshot(&state)
}

#[tauri::command]
fn cmd_mini_telemetry(state: State<'_, MonitorState>) -> Result<MiniTelemetry, String> {
    let active = get_active_window_title();
    get_mini_telemetry(&state, active)
}

#[tauri::command]
fn cmd_kill_process(state: State<'_, MonitorState>, pid: u32) -> Result<bool, String> {
    kill_process_by_pid(&state, pid)
}

#[tauri::command]
fn cmd_set_priority(pid: u32, level: String) -> Result<(), String> {
    set_process_priority_win(pid, level)
}

// ================= DISK ANALYZER & CLEANER COMMANDS =================

#[tauri::command]
async fn cmd_scan_disk(
    app: AppHandle,
    cancel_state: State<'_, ScanCancelState>,
    root_path: String,
) -> Result<DiskScanResult, String> {
    let cancel = cancel_state.0.clone();
    tokio::task::spawn_blocking(move || scan_disk_sync(&app, cancel, root_path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
fn cmd_cancel_disk_scan(cancel_state: State<'_, ScanCancelState>) {
    cancel_state.0.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn cmd_find_duplicates(
    root_path: String,
    min_size_bytes: Option<u64>,
) -> Result<DuplicateReport, String> {
    let min_sz = min_size_bytes.unwrap_or(512 * 1024);
    tokio::task::spawn_blocking(move || find_duplicates_sync(root_path, min_sz))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_scan_temp_clean() -> Result<Vec<CleanCategory>, String> {
    tokio::task::spawn_blocking(scan_safe_temp_clean_sync)
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

// ================= OBSIDIAN SILK DESKTOP SHELL COMMANDS (ALL ASYNC = ZERO WEBVIEW2 DEADLOCK) =================

#[tauri::command]
async fn cmd_reveal_hud(window: WebviewWindow) {
    let label = window.label().to_string();
    if label != "spotlight"
        && label != "tray_overflow"
        && label != "lock_curtain"
        && label != "quick_flyout"
        && label != "perf_bento"
    {
        let _ = window.show();
    }
    mark_as_tool_window(&window);
    if label == "desktop_clock" || label == "pill" {
        set_z_order_win(&window, false);
    } else if label == "island" {
        set_z_order_win(&window, true);
    }
}

#[tauri::command]
async fn cmd_toggle_perf_bento(app: AppHandle) -> Result<bool, String> {
    toggle_perf_bento(&app)
}

#[tauri::command]
async fn cmd_hide_perf_bento(app: AppHandle) {
    hide_perf_bento(&app);
}

#[tauri::command]
async fn cmd_tuf_get_config(state: State<'_, TufState>) -> Result<TufPerfConfig, String> {
    Ok(state.get_config())
}

#[tauri::command]
async fn cmd_tuf_get_telemetry(state: State<'_, TufState>) -> Result<TufTelemetry, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.get_telemetry())
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_tuf_apply_scenario(
    state: State<'_, TufState>,
    scenario_id: String,
) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.apply_scenario(&scenario_id))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_set_asus_mode(
    state: State<'_, TufState>,
    mode: u8,
) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.set_asus_mode(mode))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_set_power_tuning(
    state: State<'_, TufState>,
    cpu_boost: u8,
    max_cpu_pct: u8,
    gpu_eco: bool,
    battery_limit: u8,
) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || {
        st.set_power_tuning(cpu_boost, max_cpu_pct, gpu_eco, battery_limit)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_set_thermal_policy(
    state: State<'_, TufState>,
    policy: ThermalPolicy,
) -> Result<TufPerfConfig, String> {
    state.set_thermal_policy(policy)
}

#[tauri::command]
async fn cmd_tuf_set_refresh_rate(hz: u32) -> Result<u32, String> {
    tokio::task::spawn_blocking(move || set_display_refresh_rate_win(hz))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_set_overdrive(
    state: State<'_, TufState>,
    enabled: bool,
) -> Result<TufPerfConfig, String> {
    state.set_display_overdrive(enabled)
}

#[tauri::command]
async fn cmd_tuf_apply_color_grade(
    state: State<'_, TufState>,
    params: ColorGradeParams,
) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.apply_color_grade(params))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_reset_color_grade(state: State<'_, TufState>) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.reset_color_grade())
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_apply_keyboard_rgb(
    state: State<'_, TufState>,
    kb: KeyboardRgbConfig,
) -> Result<TufPerfConfig, String> {
    let st = state.inner().clone();
    tokio::task::spawn_blocking(move || st.apply_keyboard_rgb(kb))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_tuf_open_scenario_tabs(
    state: State<'_, TufState>,
    scenario_id: String,
) -> Result<usize, String> {
    state.open_scenario_tabs(&scenario_id)
}

#[tauri::command]
async fn cmd_tuf_save_automation(
    state: State<'_, TufState>,
    scenario_id: String,
    auto_open_tabs: bool,
    tabs: Vec<TabLinkItem>,
    auto_switch_games: bool,
    restore_after_game: bool,
    game_processes: Vec<String>,
) -> Result<TufPerfConfig, String> {
    state.save_automation_and_tabs(
        scenario_id,
        auto_open_tabs,
        tabs,
        auto_switch_games,
        restore_after_game,
        game_processes,
    )
}

#[tauri::command]
async fn cmd_tuf_upsert_scenario(
    state: State<'_, TufState>,
    scenario: TufScenario,
) -> Result<TufPerfConfig, String> {
    state.upsert_custom_scenario(scenario)
}

#[tauri::command]
async fn cmd_tuf_delete_scenario(
    state: State<'_, TufState>,
    id: String,
) -> Result<TufPerfConfig, String> {
    state.delete_custom_scenario(&id)
}

#[tauri::command]
async fn cmd_audio_studio_snapshot() -> Result<AudioStudioSnapshot, String> {
    tokio::task::spawn_blocking(get_audio_studio_snapshot_win)
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_audio_set_balance(balance: f32) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_channel_balance_win(balance))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_audio_set_mic(volume: Option<u8>, mute: Option<bool>) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_mic_state_win(volume, mute))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_audio_set_app_session(
    pid: u32,
    volume: Option<u8>,
    mute: Option<bool>,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_app_session_audio_win(pid, volume, mute))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_audio_apply_eq(
    state: State<'_, TufState>,
    preset: String,
    bands_db: Vec<f64>,
) -> Result<bool, String> {
    let mut arr = [0.0f64; 10];
    for (i, v) in bands_db.into_iter().take(10).enumerate() {
        arr[i] = v.clamp(-12.0, 12.0);
    }
    if let Ok(mut g) = state.0.lock() {
        g.config.eq_preset = preset;
        g.config.eq_bands_db = arr;
        let _ = tuf_hardware::save_tuf_config(&g.config);
    }
    write_eq_apo_bands(&arr)
}

#[tauri::command]
async fn cmd_audio_open_dts() -> Result<(), String> {
    launch_target_sync(DTS_APP_URI.to_string())
}

#[tauri::command]
async fn cmd_audio_open_realtek() -> Result<(), String> {
    launch_target_sync(REALTEK_APP_URI.to_string())
}

#[tauri::command]
async fn cmd_open_quick_flyout(app: AppHandle, tab: String) -> Result<bool, String> {
    open_quick_flyout(&app, &tab)
}

#[tauri::command]
async fn cmd_hide_quick_flyout(app: AppHandle) {
    hide_quick_flyout(&app);
}

#[tauri::command]
async fn cmd_get_wifi_overview(rescan: Option<bool>) -> Result<WifiOverview, String> {
    let do_scan = rescan.unwrap_or(false);
    tokio::task::spawn_blocking(move || get_wifi_overview_sync(do_scan))
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_connect_wifi(
    ssid: String,
    password: Option<String>,
    open: Option<bool>,
) -> Result<String, String> {
    let is_open = open.unwrap_or(false);
    tokio::task::spawn_blocking(move || connect_wifi_sync(ssid, password, is_open))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_disconnect_wifi() -> Result<(), String> {
    tokio::task::spawn_blocking(disconnect_wifi_sync)
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_get_audio_overview(include_brightness: Option<bool>) -> Result<AudioOverview, String> {
    let inc_b = include_brightness.unwrap_or(false);
    tokio::task::spawn_blocking(move || get_audio_overview_win(inc_b))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_set_master_volume(percent: u8) -> Result<u8, String> {
    tokio::task::spawn_blocking(move || set_master_volume_win(percent))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_set_master_mute(mute: bool) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || set_master_mute_win(mute))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_set_default_audio_device(device_id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || set_default_audio_device_win(&device_id))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_set_brightness(percent: u8) -> Result<u8, String> {
    tokio::task::spawn_blocking(move || set_brightness_win(percent))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_open_lock_curtain(app: AppHandle) {
    set_lock_curtain_visible(&app, true);
}

#[tauri::command]
async fn cmd_unlock_curtain(app: AppHandle, pin: Option<String>) -> Result<bool, String> {
    let secret = pin.unwrap_or_default();
    let ok = tokio::task::spawn_blocking(move || verify_lock_credential_sync(&secret))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;
    if ok {
        set_lock_curtain_visible(&app, false);
    }
    Ok(ok)
}

#[tauri::command]
async fn cmd_set_lock_auth_mode(mode: String) -> Result<LockPublicState, String> {
    set_lock_auth_mode_sync(mode)
}

#[tauri::command]
async fn cmd_get_lock_state() -> Result<LockPublicState, String> {
    Ok(get_lock_public_state_sync())
}

#[tauri::command]
async fn cmd_save_lock_settings(
    idle_state: State<'_, LockIdleState>,
    display_name: String,
    show_on_startup: bool,
    idle_minutes: u32,
) -> Result<LockPublicState, String> {
    save_lock_settings_sync(display_name, show_on_startup, idle_minutes, &idle_state.0)
}

#[tauri::command]
async fn cmd_set_lock_pin(new_pin: String) -> Result<LockPublicState, String> {
    set_lock_pin_sync(new_pin)
}

#[tauri::command]
async fn cmd_sync_win_lock_wallpaper() -> Result<String, String> {
    tokio::task::spawn_blocking(sync_native_win_lockscreen_wallpaper)
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_hide_spotlight(app: AppHandle) {
    set_spotlight_visible(&app, false);
}

#[tauri::command]
async fn cmd_get_island_config() -> Result<IslandConfig, String> {
    Ok(load_island_config_sync())
}

#[tauri::command]
async fn cmd_save_island_config(app: AppHandle, config: IslandConfig) -> Result<IslandConfig, String> {
    let saved = save_island_config_sync(config)?;
    let _ = app.emit("island-config-changed", &saved);
    Ok(saved)
}

#[tauri::command]
async fn cmd_list_pinned_apps(force_rescan: Option<bool>) -> Result<Vec<PinnedAppItem>, String> {
    let force = force_rescan.unwrap_or(false);
    tokio::task::spawn_blocking(move || list_pinned_taskbar_apps_sync(force))
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_list_background_apps() -> Result<Vec<BackgroundAppItem>, String> {
    tokio::task::spawn_blocking(list_background_apps_sync)
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_quit_background_app(exe_name: String) -> Result<usize, String> {
    tokio::task::spawn_blocking(move || quit_background_app_sync(exe_name))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_open_native_tray(app: AppHandle) -> Result<(), String> {
    hide_tray_overflow(&app);
    tokio::task::spawn_blocking(open_windows_native_tray_sync)
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn cmd_toggle_tray_overflow(app: AppHandle) -> Result<bool, String> {
    toggle_tray_overflow(&app)
}

#[tauri::command]
async fn cmd_hide_tray_overflow(app: AppHandle) {
    hide_tray_overflow(&app);
}

#[tauri::command]
async fn cmd_toggle_calendar_flyout(app: AppHandle) -> Result<bool, String> {
    toggle_calendar_flyout(&app)
}

#[tauri::command]
async fn cmd_hide_calendar_flyout(app: AppHandle) {
    hide_calendar_flyout(&app);
}

#[tauri::command]
async fn cmd_collapse_island(app: AppHandle) {
    collapse_island_manual(&app);
}

#[tauri::command]
async fn cmd_quick_file_search(query: String) -> Result<Vec<SearchHit>, String> {
    tokio::task::spawn_blocking(move || quick_file_search_sync(query))
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_set_backdrop(
    app: AppHandle,
    backdrop_state: State<'_, BackdropState>,
    mode: String,
) -> Result<String, String> {
    let win = app
        .get_webview_window("main")
        .ok_or("Không tìm thấy cửa sổ chính")?;
    let applied = apply_backdrop_mode(&win, &mode)?;
    if let Ok(mut guard) = backdrop_state.0.lock() {
        *guard = applied.clone();
    }
    Ok(applied)
}

#[tauri::command]
async fn cmd_toggle_hud(app: AppHandle, kind: String) -> Result<bool, String> {
    toggle_hud_window_impl(&app, &kind)
}

#[tauri::command]
async fn cmd_set_desktop_bundle(app: AppHandle, enable: bool) -> Result<bool, String> {
    set_obsidian_desktop_bundle(&app, enable)
}

#[tauri::command]
async fn cmd_apply_silk_wallpaper() -> Result<String, String> {
    apply_silk_wallpaper_win()
}

#[tauri::command]
async fn cmd_set_autostart(enable: bool) -> Result<bool, String> {
    set_autostart_win(enable)
}

#[tauri::command]
async fn cmd_get_hud_status(app: AppHandle, backdrop_state: State<'_, BackdropState>) -> Result<HudStatus, String> {
    Ok(get_hud_status_impl(&app, &backdrop_state))
}

#[tauri::command]
async fn cmd_focus_main_module(app: AppHandle, module: String) -> Result<(), String> {
    focus_main_and_switch(&app, module)
}

#[tauri::command]
async fn cmd_list_installed_apps() -> Result<Vec<InstalledApp>, String> {
    tokio::task::spawn_blocking(list_installed_apps_sync)
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_list_open_windows() -> Result<Vec<OpenWindowItem>, String> {
    tokio::task::spawn_blocking(list_open_windows_win)
        .await
        .map_err(|e| format!("Task join error: {}", e))
}

#[tauri::command]
async fn cmd_activate_window(hwnd: isize) -> Result<(), String> {
    activate_window_win(hwnd)
}

#[tauri::command]
async fn cmd_system_power(app: AppHandle, action: String) -> Result<(), String> {
    if action == "lock" {
        set_lock_curtain_visible(&app, false);
    }
    system_power_action_win(&action)
}

#[tauri::command]
async fn cmd_launch_target(target: String) -> Result<(), String> {
    launch_target_sync(target)
}

struct PerfOnlyMode(pub bool);

#[tauri::command]
fn cmd_is_perf_only(mode: State<'_, PerfOnlyMode>) -> bool {
    mode.0
}

#[tauri::command]
async fn cmd_quit_app(app: AppHandle) {
    set_native_taskbar_hidden(false);
    app.exit(0);
}

#[cfg(windows)]
fn try_focus_existing_perf_window() -> bool {
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE, SW_SHOW,
    };
    unsafe {
        if let Ok(hwnd) = FindWindowW(None, w!("Aether Hiệu năng")) {
            if !hwnd.0.is_null() {
                let _ = ShowWindow(hwnd, SW_SHOW);
                let _ = ShowWindow(hwnd, SW_RESTORE);
                let _ = SetForegroundWindow(hwnd);
                return true;
            }
        }
    }
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let is_perf_only = std::env::args().any(|a| a == "--perf-only");
    let is_minimized = std::env::args().any(|a| a == "--minimized");
    let is_startup_mode = !is_perf_only && std::env::args().any(|a| a == "--startup");

    // Single-instance handoff when clicking "Aether Hiệu năng" shortcut while already running in background
    #[cfg(windows)]
    if is_perf_only && !is_minimized && try_focus_existing_perf_window() {
        return;
    }

    log_line(&format!(
        "=== AetherSilk started (startup={}, perf_only={}, minimized={}) ===",
        is_startup_mode, is_perf_only, is_minimized
    ));

    let tuf_state = TufState::new();
    let tuf_for_setup = tuf_state.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(MonitorState::new())
        .manage(ScanCancelState::new())
        .manage(BackdropState::new())
        .manage(LockIdleState::new())
        .manage(PerfOnlyMode(is_perf_only))
        .manage(tuf_state)
        .setup(move |app| {
            tuf_for_setup.spawn_background_loops();
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = apply_backdrop_mode(&main_win, "mica");

                let app_handle = app.handle().clone();
                let main_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        let hud_active = is_perf_only
                            || app_handle.get_webview_window("island").is_some()
                            || app_handle.get_webview_window("pill").is_some()
                            || app_handle.get_webview_window("desktop_clock").is_some();
                        if hud_active {
                            api.prevent_close();
                            let _ = main_clone.hide();
                        }
                    }
                });

                if is_perf_only {
                    set_native_taskbar_hidden(false);
                    let _ = main_win.set_title("Aether Hiệu năng");
                    let _ = shell_hud::ensure_hud_window(app.handle(), "perf_bento", false);
                    if is_minimized {
                        let _ = main_win.hide();
                    } else {
                        let _ = main_win.show();
                        let _ = main_win.set_focus();
                    }
                } else if is_startup_mode {
                    let _ = main_win.hide();
                    let _ = set_obsidian_desktop_bundle(app.handle(), true);
                    if load_lock_config_sync().show_on_startup {
                        let h_boot = app.handle().clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(std::time::Duration::from_millis(650)).await;
                            set_lock_curtain_visible(&h_boot, true);
                        });
                    }
                }
            }

            // ONLY activate Win-key replacement, Desktop Shell watchdogs, Lock Curtain & Shell hotkeys
            // when NOT in Performance-Only mode!
            if !is_perf_only {
                // Start solo Win-key hook so pressing Win replaces default Windows 11 Start Menu!
                win_key_hook::imp::start_win_key_hook(app.handle().clone());

                // Lightweight watchdog:
                // 1) Auto-hides Island Taskbar during fullscreen movies/games (with bottom-edge mouse peek!)
                // 2) Keeps native Windows taskbar hidden while Obsidian Silk Island is active
                // 3) UIPI fallback: if StartMenuExperienceHost opens (e.g. Win pressed in an elevated app),
                //    immediately dismiss it and open Aether Spotlight!
                let h_watch = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let fs_hidden = std::sync::atomic::AtomicBool::new(false);
                    let mut tick_count: u32 = 0;
                    let mut interval = tokio::time::interval(std::time::Duration::from_millis(160));
                    loop {
                        interval.tick().await;
                        tick_count = tick_count.wrapping_add(1);
                        if h_watch.get_webview_window("island").is_some() {
                            win_key_hook::imp::check_and_redirect_native_start_menu(&h_watch);
                            if tick_count % 2 == 0 {
                                sync_island_fullscreen_state(&h_watch, &fs_hidden);
                            }
                            if tick_count % 10 == 0 {
                                ensure_native_taskbar_stays_hidden();
                            }
                        }
                    }
                });

                // Idle OLED Standby Curtain watcher (checks GetLastInputInfo every 5s with 0 disk I/O)
                let h_idle = app.handle().clone();
                let idle_cfg = app.state::<LockIdleState>().0.clone();
                tauri::async_runtime::spawn(async move {
                    let mut interval = tokio::time::interval(std::time::Duration::from_secs(5));
                    loop {
                        interval.tick().await;
                        let mins = idle_cfg.load(Ordering::SeqCst);
                        if mins > 0 && !is_lock_curtain_visible(&h_idle) {
                            let idle_secs = get_system_idle_seconds_win();
                            if idle_secs >= (mins as u64) * 60 {
                                set_lock_curtain_visible(&h_idle, true);
                            }
                        }
                    }
                });

                // Register BOTH Alt+Space AND Ctrl+Shift+Space so Spotlight ALWAYS works even if another app grabs Alt+Space!
                let h1 = app.handle().clone();
                match app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::ALT), Code::Space),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h1.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = toggle_hud_window_impl(&h, "spotlight");
                            });
                        }
                    },
                ) {
                    Ok(_) => log_line("Hotkey registered: Alt+Space"),
                    Err(e) => log_line(&format!("Hotkey Alt+Space busy: {}", e)),
                }

                let h2 = app.handle().clone();
                match app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h2.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = toggle_hud_window_impl(&h, "spotlight");
                            });
                        }
                    },
                ) {
                    Ok(_) => log_line("Hotkey registered: Ctrl+Shift+Space"),
                    Err(e) => log_line(&format!("Hotkey Ctrl+Shift+Space err: {}", e)),
                }

                let h_lock = app.handle().clone();
                let r_l = app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::ALT), Code::KeyL),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h_lock.clone();
                            tauri::async_runtime::spawn(async move {
                                if !is_lock_curtain_visible(&h) {
                                    set_lock_curtain_visible(&h, true);
                                }
                            });
                        }
                    },
                );
                log_line(&format!("Hotkey Alt+L (OLED Lock Curtain): {:?}", r_l.is_ok()));

                let h_exp = app.handle().clone();
                let r_e = app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyE),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h_exp.clone();
                            tauri::async_runtime::spawn(async move {
                                if !is_lock_curtain_visible(&h) {
                                    let _ = focus_main_and_switch(&h, "explorer".into());
                                }
                            });
                        }
                    },
                );
                log_line(&format!("Hotkey Ctrl+Shift+E: {:?}", r_e.is_ok()));

                let h_tm = app.handle().clone();
                let r_m = app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyM),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h_tm.clone();
                            tauri::async_runtime::spawn(async move {
                                if !is_lock_curtain_visible(&h) {
                                    let _ = focus_main_and_switch(&h, "taskmgr".into());
                                }
                            });
                        }
                    },
                );
                log_line(&format!("Hotkey Ctrl+Shift+M: {:?}", r_m.is_ok()));

                let h_disk = app.handle().clone();
                let r_d = app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyD),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let h = h_disk.clone();
                            tauri::async_runtime::spawn(async move {
                                if !is_lock_curtain_visible(&h) {
                                    let _ = focus_main_and_switch(&h, "disk".into());
                                }
                            });
                        }
                    },
                );
                log_line(&format!("Hotkey Ctrl+Shift+D: {:?}", r_d.is_ok()));
            }

            let h_perf = app.handle().clone();
            let r_p = app.global_shortcut().on_shortcut(
                Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyP),
                move |_a, _s, ev| {
                    if ev.state() == ShortcutState::Pressed {
                        let h = h_perf.clone();
                        tauri::async_runtime::spawn(async move {
                            if !is_lock_curtain_visible(&h) {
                                let _ = toggle_perf_bento(&h);
                            }
                        });
                    }
                },
            );
            log_line(&format!("Hotkey Ctrl+Shift+P (Performance Bento): {:?}", r_p.is_ok()));

            // Global TUF Scenario hotkeys: Ctrl+Alt+1..5
            let scenario_keys = [
                (Code::Digit1, "gaming"),
                (Code::Digit2, "coding"),
                (Code::Digit3, "research"),
                (Code::Digit4, "relax"),
                (Code::Digit5, "cinema"),
            ];
            for (code, sc_id) in scenario_keys {
                let tuf_hk = tuf_for_setup.clone();
                let sc_name = sc_id.to_string();
                let _ = app.global_shortcut().on_shortcut(
                    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), code),
                    move |_a, _s, ev| {
                        if ev.state() == ShortcutState::Pressed {
                            let st = tuf_hk.clone();
                            let id = sc_name.clone();
                            tauri::async_runtime::spawn_blocking(move || {
                                let _ = st.apply_scenario(&id);
                            });
                        }
                    },
                );
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cmd_get_drives,
            cmd_get_quick_access,
            cmd_list_directory,
            cmd_preview_file,
            cmd_fuzzy_search,
            cmd_folder_size,
            cmd_create_folder,
            cmd_rename_item,
            cmd_delete_to_trash,
            cmd_open_item,
            cmd_reveal_in_explorer,
            cmd_system_snapshot,
            cmd_mini_telemetry,
            cmd_kill_process,
            cmd_set_priority,
            cmd_scan_disk,
            cmd_cancel_disk_scan,
            cmd_find_duplicates,
            cmd_scan_temp_clean,
            cmd_reveal_hud,
            cmd_toggle_perf_bento,
            cmd_hide_perf_bento,
            cmd_tuf_get_config,
            cmd_tuf_get_telemetry,
            cmd_tuf_apply_scenario,
            cmd_tuf_set_asus_mode,
            cmd_tuf_set_power_tuning,
            cmd_tuf_set_thermal_policy,
            cmd_tuf_set_refresh_rate,
            cmd_tuf_set_overdrive,
            cmd_tuf_apply_color_grade,
            cmd_tuf_reset_color_grade,
            cmd_tuf_apply_keyboard_rgb,
            cmd_tuf_open_scenario_tabs,
            cmd_tuf_save_automation,
            cmd_tuf_upsert_scenario,
            cmd_tuf_delete_scenario,
            cmd_audio_studio_snapshot,
            cmd_audio_set_balance,
            cmd_audio_set_mic,
            cmd_audio_set_app_session,
            cmd_audio_apply_eq,
            cmd_audio_open_dts,
            cmd_audio_open_realtek,
            cmd_open_quick_flyout,
            cmd_hide_quick_flyout,
            cmd_get_wifi_overview,
            cmd_connect_wifi,
            cmd_disconnect_wifi,
            cmd_get_audio_overview,
            cmd_set_master_volume,
            cmd_set_master_mute,
            cmd_set_default_audio_device,
            cmd_set_brightness,
            cmd_open_lock_curtain,
            cmd_unlock_curtain,
            cmd_get_lock_state,
            cmd_save_lock_settings,
            cmd_set_lock_pin,
            cmd_set_lock_auth_mode,
            cmd_sync_win_lock_wallpaper,
            cmd_hide_spotlight,
            cmd_get_island_config,
            cmd_save_island_config,
            cmd_list_pinned_apps,
            cmd_list_background_apps,
            cmd_quit_background_app,
            cmd_open_native_tray,
            cmd_toggle_tray_overflow,
            cmd_hide_tray_overflow,
            cmd_toggle_calendar_flyout,
            cmd_hide_calendar_flyout,
            cmd_collapse_island,
            cmd_quick_file_search,
            cmd_set_backdrop,
            cmd_toggle_hud,
            cmd_set_desktop_bundle,
            cmd_apply_silk_wallpaper,
            cmd_set_autostart,
            cmd_get_hud_status,
            cmd_focus_main_module,
            cmd_list_installed_apps,
            cmd_list_open_windows,
            cmd_activate_window,
            cmd_system_power,
            cmd_launch_target,
            cmd_is_perf_only,
            cmd_quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Aether")
        .run(|_app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                set_native_taskbar_hidden(false);
                let _ = apply_gamma_ramp_win(&ColorGradeParams::default());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn test_windows_core_engines() {
        let drives = get_drives();
        assert!(!drives.is_empty(), "Should detect at least one Windows drive");
        let qa = get_quick_access();
        assert!(!qa.is_empty(), "Should detect Quick Access folders");
        let listing = list_directory_sync(drives[0].mount_point.clone(), false)
            .expect("Should list root drive");
        assert!(listing.elapsed_ms < 500.0);
        let monitor = MonitorState::new();
        let snap = get_snapshot(&monitor).expect("Should read system snapshot");
        assert!(snap.process_count > 10);
        let _ports = sys_monitor::collect_windows_ports(&HashMap::new());
        let apps = list_installed_apps_sync();
        assert!(!apps.is_empty(), "Should index Start Menu apps");
        let _open_wins = list_open_windows_win();
        let _clean = scan_safe_temp_clean_sync();
        let pinned_apps = list_pinned_taskbar_apps_sync(false);
        assert!(pinned_apps.len() <= 64);
        let bg_apps = list_background_apps_sync();
        assert!(bg_apps.len() <= 16);
        let lock_st = get_lock_public_state_sync();
        assert!(!lock_st.display_name.is_empty());
        let bad_win_pwd = lock_screen::verify_windows_password_win("__aether_invalid_probe__")
            .expect("LogonUserW should execute cleanly without privilege error");
        assert!(!bad_win_pwd, "Bogus Windows password must be rejected");
        let empty_ok = verify_lock_credential_sync("").expect("Empty check should succeed");
        assert!(!empty_ok, "Empty credential must never unlock");
        let _idle = get_system_idle_seconds_win();
        let wifi = get_wifi_overview_sync(false);
        assert!(!wifi.interface_name.is_empty());
        let audio = get_audio_overview_win(false).expect("Core Audio should read");
        assert!(audio.volume_percent <= 100);
        let tuf = TufState::new();
        let tel = tuf.get_telemetry();
        assert!(!tel.supported_hz.is_empty());
        let ramp = tuf_hardware::build_gamma_ramp(&ColorGradeParams::default());
        assert_eq!(ramp[0], 0);
        assert_eq!(ramp[255], 65535);
        let studio = get_audio_studio_snapshot_win().expect("Audio studio snapshot");
        assert!(studio.master_volume <= 100);
    }
}
