import { invoke } from "@tauri-apps/api/core";
import type {
  AudioOverview,
  AudioStudioSnapshot,
  BackdropMode,
  BackgroundAppItem,
  CleanCategory,
  ColorGradeParams,
  DirListing,
  DiskScanResult,
  DriveInfo,
  DuplicateReport,
  FilePreview,
  HudStatus,
  HudWindowKind,
  InstalledApp,
  IslandConfig,
  KeyboardRgbConfig,
  LockPublicState,
  MiniTelemetry,
  OpenWindowItem,
  PinnedAppItem,
  QuickAccessItem,
  SearchHit,
  SystemSnapshot,
  TabLinkItem,
  ThermalPolicy,
  TufPerfConfig,
  TufScenario,
  TufTelemetry,
  WifiOverview,
} from "./types";

export const api = {
  // Explorer
  getDrives: () => invoke<DriveInfo[]>("cmd_get_drives"),
  getQuickAccess: () => invoke<QuickAccessItem[]>("cmd_get_quick_access"),
  listDirectory: (path: string, showHidden: boolean) =>
    invoke<DirListing>("cmd_list_directory", { path, showHidden }),
  previewFile: (path: string) => invoke<FilePreview>("cmd_preview_file", { path }),
  fuzzySearch: (root: string, query: string, maxResults = 50) =>
    invoke<SearchHit[]>("cmd_fuzzy_search", { root, query, maxResults }),
  folderSize: (path: string) => invoke<[number, number]>("cmd_folder_size", { path }),
  createFolder: (parent: string, name: string) =>
    invoke<string>("cmd_create_folder", { parent, name }),
  renameItem: (path: string, newName: string) =>
    invoke<string>("cmd_rename_item", { path, newName }),
  deleteToTrash: (paths: string[]) => invoke<number>("cmd_delete_to_trash", { paths }),
  openItem: (path: string) => invoke<void>("cmd_open_item", { path }),
  revealInExplorer: (path: string) => invoke<void>("cmd_reveal_in_explorer", { path }),

  // Task Manager
  getSystemSnapshot: () => invoke<SystemSnapshot>("cmd_system_snapshot"),
  getMiniTelemetry: () => invoke<MiniTelemetry>("cmd_mini_telemetry"),
  killProcess: (pid: number) => invoke<boolean>("cmd_kill_process", { pid }),
  setPriority: (pid: number, level: string) =>
    invoke<void>("cmd_set_priority", { pid, level }),

  // Disk Analyzer & Cleaner
  scanDisk: (rootPath: string) => invoke<DiskScanResult>("cmd_scan_disk", { rootPath }),
  cancelDiskScan: () => invoke<void>("cmd_cancel_disk_scan"),
  findDuplicates: (rootPath: string, minSizeBytes = 512 * 1024) =>
    invoke<DuplicateReport>("cmd_find_duplicates", { rootPath, minSizeBytes }),
  scanTempClean: () => invoke<CleanCategory[]>("cmd_scan_temp_clean"),

  // Obsidian Silk Desktop Shell
  revealHud: () => invoke<void>("cmd_reveal_hud"),
  togglePerfBento: () => invoke<boolean>("cmd_toggle_perf_bento"),
  hidePerfBento: () => invoke<void>("cmd_hide_perf_bento"),
  tufGetConfig: () => invoke<TufPerfConfig>("cmd_tuf_get_config"),
  tufGetTelemetry: () => invoke<TufTelemetry>("cmd_tuf_get_telemetry"),
  tufApplyScenario: (scenarioId: string) =>
    invoke<TufPerfConfig>("cmd_tuf_apply_scenario", { scenarioId }),
  tufSetAsusMode: (mode: number) => invoke<TufPerfConfig>("cmd_tuf_set_asus_mode", { mode }),
  tufSetPowerTuning: (
    cpuBoost: number,
    maxCpuPct: number,
    gpuEco: boolean,
    batteryLimit: number
  ) =>
    invoke<TufPerfConfig>("cmd_tuf_set_power_tuning", {
      cpuBoost,
      maxCpuPct,
      gpuEco,
      batteryLimit,
    }),
  tufSetThermalPolicy: (policy: ThermalPolicy) =>
    invoke<TufPerfConfig>("cmd_tuf_set_thermal_policy", { policy }),
  tufSetRefreshRate: (hz: number) => invoke<number>("cmd_tuf_set_refresh_rate", { hz }),
  tufSetOverdrive: (enabled: boolean) =>
    invoke<TufPerfConfig>("cmd_tuf_set_overdrive", { enabled }),
  tufApplyColorGrade: (params: ColorGradeParams) =>
    invoke<TufPerfConfig>("cmd_tuf_apply_color_grade", { params }),
  tufResetColorGrade: () => invoke<TufPerfConfig>("cmd_tuf_reset_color_grade"),
  tufApplyKeyboardRgb: (kb: KeyboardRgbConfig) =>
    invoke<TufPerfConfig>("cmd_tuf_apply_keyboard_rgb", { kb }),
  tufOpenScenarioTabs: (scenarioId: string) =>
    invoke<number>("cmd_tuf_open_scenario_tabs", { scenarioId }),
  tufSaveAutomation: (
    scenarioId: string,
    autoOpenTabs: boolean,
    tabs: TabLinkItem[],
    autoSwitchGames: boolean,
    restoreAfterGame: boolean,
    gameProcesses: string[]
  ) =>
    invoke<TufPerfConfig>("cmd_tuf_save_automation", {
      scenarioId,
      autoOpenTabs,
      tabs,
      autoSwitchGames,
      restoreAfterGame,
      gameProcesses,
    }),
  tufUpsertScenario: (scenario: TufScenario) =>
    invoke<TufPerfConfig>("cmd_tuf_upsert_scenario", { scenario }),
  tufDeleteScenario: (id: string) => invoke<TufPerfConfig>("cmd_tuf_delete_scenario", { id }),
  audioStudioSnapshot: () => invoke<AudioStudioSnapshot>("cmd_audio_studio_snapshot"),
  audioSetBalance: (balance: number) => invoke<void>("cmd_audio_set_balance", { balance }),
  audioSetMic: (volume?: number, mute?: boolean) =>
    invoke<void>("cmd_audio_set_mic", { volume: volume ?? null, mute: mute ?? null }),
  audioSetAppSession: (pid: number, volume?: number, mute?: boolean) =>
    invoke<void>("cmd_audio_set_app_session", {
      pid,
      volume: volume ?? null,
      mute: mute ?? null,
    }),
  audioApplyEq: (preset: string, bandsDb: number[]) =>
    invoke<boolean>("cmd_audio_apply_eq", { preset, bandsDb }),
  audioOpenDts: () => invoke<void>("cmd_audio_open_dts"),
  audioOpenRealtek: () => invoke<void>("cmd_audio_open_realtek"),
  openQuickFlyout: (tab: "wifi" | "audio") => invoke<boolean>("cmd_open_quick_flyout", { tab }),
  hideQuickFlyout: () => invoke<void>("cmd_hide_quick_flyout"),
  getWifiOverview: (rescan = false) => invoke<WifiOverview>("cmd_get_wifi_overview", { rescan }),
  connectWifi: (ssid: string, password?: string, open = false) =>
    invoke<string>("cmd_connect_wifi", { ssid, password: password ?? null, open }),
  disconnectWifi: () => invoke<void>("cmd_disconnect_wifi"),
  getAudioOverview: (includeBrightness = false) =>
    invoke<AudioOverview>("cmd_get_audio_overview", { includeBrightness }),
  setMasterVolume: (percent: number) => invoke<number>("cmd_set_master_volume", { percent }),
  setMasterMute: (mute: boolean) => invoke<boolean>("cmd_set_master_mute", { mute }),
  setDefaultAudioDevice: (deviceId: string) =>
    invoke<void>("cmd_set_default_audio_device", { deviceId }),
  setBrightness: (percent: number) => invoke<number>("cmd_set_brightness", { percent }),
  openLockCurtain: () => invoke<void>("cmd_open_lock_curtain"),
  unlockCurtain: (pin?: string) => invoke<boolean>("cmd_unlock_curtain", { pin: pin ?? "" }),
  getLockState: () => invoke<LockPublicState>("cmd_get_lock_state"),
  saveLockSettings: (displayName: string, showOnStartup: boolean, idleMinutes: number) =>
    invoke<LockPublicState>("cmd_save_lock_settings", {
      displayName,
      showOnStartup,
      idleMinutes,
    }),
  setLockPin: (newPin: string) => invoke<LockPublicState>("cmd_set_lock_pin", { newPin }),
  setLockAuthMode: (mode: "windows" | "custom") =>
    invoke<LockPublicState>("cmd_set_lock_auth_mode", { mode }),
  syncWinLockWallpaper: () => invoke<string>("cmd_sync_win_lock_wallpaper"),
  hideSpotlight: () => invoke<void>("cmd_hide_spotlight"),
  getIslandConfig: () => invoke<IslandConfig>("cmd_get_island_config"),
  saveIslandConfig: (config: IslandConfig) =>
    invoke<IslandConfig>("cmd_save_island_config", { config }),
  listPinnedApps: (forceRescan = false) =>
    invoke<PinnedAppItem[]>("cmd_list_pinned_apps", { forceRescan }),
  listBackgroundApps: () => invoke<BackgroundAppItem[]>("cmd_list_background_apps"),
  quitBackgroundApp: (exeName: string) =>
    invoke<number>("cmd_quit_background_app", { exeName }),
  openNativeTray: () => invoke<void>("cmd_open_native_tray"),
  toggleTrayOverflow: () => invoke<boolean>("cmd_toggle_tray_overflow"),
  hideTrayOverflow: () => invoke<void>("cmd_hide_tray_overflow"),
  toggleCalendarFlyout: () => invoke<boolean>("cmd_toggle_calendar_flyout"),
  hideCalendarFlyout: () => invoke<void>("cmd_hide_calendar_flyout"),
  collapseIsland: () => invoke<void>("cmd_collapse_island"),
  quickFileSearch: (query: string) => invoke<SearchHit[]>("cmd_quick_file_search", { query }),
  setBackdrop: (mode: BackdropMode) => invoke<string>("cmd_set_backdrop", { mode }),
  toggleHud: (kind: HudWindowKind) => invoke<boolean>("cmd_toggle_hud", { kind }),
  setDesktopBundle: (enable: boolean) => invoke<boolean>("cmd_set_desktop_bundle", { enable }),
  applySilkWallpaper: () => invoke<string>("cmd_apply_silk_wallpaper"),
  setAutostart: (enable: boolean) => invoke<boolean>("cmd_set_autostart", { enable }),
  getHudStatus: () => invoke<HudStatus>("cmd_get_hud_status"),
  focusMainModule: (module: string) => invoke<void>("cmd_focus_main_module", { module }),
  listInstalledApps: () => invoke<InstalledApp[]>("cmd_list_installed_apps"),
  listOpenWindows: () => invoke<OpenWindowItem[]>("cmd_list_open_windows"),
  activateWindow: (hwnd: number) => invoke<void>("cmd_activate_window", { hwnd }),
  systemPower: (action: string) => invoke<void>("cmd_system_power", { action }),
  launchTarget: (target: string) => invoke<void>("cmd_launch_target", { target }),
  isPerfOnly: () => invoke<boolean>("cmd_is_perf_only"),
  quitApp: () => invoke<void>("cmd_quit_app"),
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeedKbs(kbs: number): string {
  if (!Number.isFinite(kbs) || kbs < 0.1) return "0 KB/s";
  if (kbs >= 1024) return `${(kbs / 1024).toFixed(1)} MB/s`;
  return `${kbs.toFixed(0)} KB/s`;
}

export function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatTimestamp(ts: number): string {
  if (!ts) return "—";
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}
