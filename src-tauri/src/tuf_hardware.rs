//! Pure Rust ASUS TUF Gaming F15 (FX506HF) Hardware Control & Orchestration Engine.
//! Zero-Admin direct interfaces:
//! - \\.\ATKACPI (DeviceIoControl 0x0022240C, DSTS/DEVS) for Performance Modes, Dual-Fan RPM,
//!   GPU Eco Mode, Battery Charge Limit (60-100%), Panel Overdrive, and 12-Mode TUF RGB Keyboard.
//! - PowrProf.dll for Windows Power Overlay, CPU Turbo Boost Policy, and Max CPU State %.
//! - User32 / GDI32 for 48-144Hz Refresh Rate switching & 16-bit Monotonic Color LUT Gamma Ramp.
//! - Smart Auto-Turbine with Hysteresis + Game Auto-Switch Watcher + 5 Built-in Scenarios.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorGradeParams {
    pub preset_id: String,
    pub kelvin: i32,
    pub gamma: f64,
    pub contrast: f64,
    pub black_lift: f64,
    pub filmic_s_curve: f64,
    pub white_ceiling: f64,
    pub red_gain: f64,
    pub green_gain: f64,
    pub blue_gain: f64,
}

impl Default for ColorGradeParams {
    fn default() -> Self {
        Self {
            preset_id: "srgb".into(),
            kelvin: 6500,
            gamma: 1.0,
            contrast: 1.0,
            black_lift: 0.0,
            filmic_s_curve: 0.0,
            white_ceiling: 1.0,
            red_gain: 1.0,
            green_gain: 1.0,
            blue_gain: 1.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardRgbConfig {
    /// 0=Static, 1=Breathe, 2=ColorCycle, 10=Strobe,
    /// 100=SmoothRainbow, 101=DualWave, 102=DualBreathe, 103=DualFlash,
    /// 104=ThermalHeatmap, 105=BatteryGlow, 106=WarmCandle, 107=AudioReactive
    pub effect: u16,
    pub color1: String,
    pub color2: String,
    pub brightness: u8, // 0..3
    pub speed: u8,      // 0=Slow, 1=Normal, 2=Fast
    pub awake: bool,
    pub boot: bool,
    pub sleep: bool,
    pub shutdown: bool,
}

impl Default for KeyboardRgbConfig {
    fn default() -> Self {
        Self {
            effect: 101,
            color1: "#8AB4F8".into(),
            color2: "#E2C285".into(),
            brightness: 2,
            speed: 1,
            awake: true,
            boot: true,
            sleep: false,
            shutdown: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabLinkItem {
    pub title: String,
    pub url: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThermalPolicy {
    pub smart_enabled: bool,
    pub balanced_temp_c: u8,
    pub turbo_temp_c: u8,
    pub max_temp_c: u8,
    pub hysteresis_c: u8,
}

impl Default for ThermalPolicy {
    fn default() -> Self {
        Self {
            smart_enabled: true,
            balanced_temp_c: 58,
            turbo_temp_c: 75,
            max_temp_c: 86,
            hysteresis_c: 5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TufScenario {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub icon: String,
    pub hotkey_slot: u8,     // 1..5
    pub asus_mode: u8,       // 0=Balanced, 1=Turbo, 2=Silent, 3=FullSpeed
    pub power_overlay: u8,   // 0=Efficiency, 1=Balanced, 2=Performance
    pub cpu_boost: u8,       // 0=Disabled, 1=Enabled, 2=Aggressive, 3=EffEnabled, 4=EffAggressive
    pub max_cpu_pct: u8,     // 25..100
    pub smart_turbine: bool,
    pub refresh_hz: u32,
    pub brightness: u8,
    pub overdrive: bool,
    pub color: ColorGradeParams,
    pub eq_preset: String,
    pub kb_effect: u16,
    pub kb_color1: String,
    pub kb_color2: String,
    pub sync_kb_rgb: bool,
    pub auto_open_tabs: bool,
    pub tabs: Vec<TabLinkItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TufPerfConfig {
    pub active_scenario_id: String,
    pub asus_mode: u8,
    pub power_overlay: u8,
    pub cpu_boost: u8,
    pub max_cpu_pct: u8,
    pub battery_limit: u8,
    pub gpu_eco: bool,
    pub overdrive: bool,
    pub thermal_policy: ThermalPolicy,
    pub color: ColorGradeParams,
    pub keyboard: KeyboardRgbConfig,
    pub auto_switch_games: bool,
    pub restore_after_game: bool,
    pub game_processes: Vec<String>,
    pub eq_preset: String,
    pub eq_bands_db: [f64; 10],
    pub scenarios: Vec<TufScenario>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TufTelemetry {
    pub acpi_connected: bool,
    pub cpu_temp_c: f32,
    pub gpu_temp_c: f32,
    pub gpu_power_w: f32,
    pub gpu_clock_mhz: u32,
    pub gpu_vram_used_mb: u32,
    pub gpu_vram_total_mb: u32,
    pub cpu_fan_rpm: i32,
    pub gpu_fan_rpm: i32,
    pub battery_percent: u8,
    pub is_charging: bool,
    pub refresh_hz: u32,
    pub supported_hz: Vec<u32>,
    pub brightness: u8,
    pub active_asus_mode: u8,
    pub active_scenario_id: String,
    pub kb_live_hex: String,
    pub auto_switched_game: Option<String>,
}

pub fn default_scenarios() -> Vec<TufScenario> {
    vec![
        TufScenario {
            id: "gaming".into(),
            name: "Chơi game".into(),
            subtitle: "Turbo · 144Hz · FPS Shadow Boost".into(),
            icon: "gamepad".into(),
            hotkey_slot: 1,
            asus_mode: 1,
            power_overlay: 2,
            cpu_boost: 2,
            max_cpu_pct: 100,
            smart_turbine: false,
            refresh_hz: 144,
            brightness: 95,
            overdrive: true,
            color: ColorGradeParams {
                preset_id: "fps".into(),
                kelvin: 6600,
                gamma: 1.16,
                contrast: 1.04,
                black_lift: 0.14,
                filmic_s_curve: 0.0,
                white_ceiling: 1.0,
                red_gain: 1.02,
                green_gain: 1.02,
                blue_gain: 1.0,
            },
            eq_preset: "fps".into(),
            kb_effect: 103,
            kb_color1: "#F28B82".into(),
            kb_color2: "#8AB4F8".into(),
            sync_kb_rgb: true,
            auto_open_tabs: false,
            tabs: vec![],
        },
        TufScenario {
            id: "coding".into(),
            name: "Công việc Code".into(),
            subtitle: "Smart Turbine · 144Hz · 5900K".into(),
            icon: "code".into(),
            hotkey_slot: 2,
            asus_mode: 0,
            power_overlay: 1,
            cpu_boost: 4,
            max_cpu_pct: 98,
            smart_turbine: true,
            refresh_hz: 144,
            brightness: 78,
            overdrive: true,
            color: ColorGradeParams {
                preset_id: "coding".into(),
                kelvin: 5900,
                gamma: 0.99,
                contrast: 1.0,
                black_lift: 0.0,
                filmic_s_curve: 0.0,
                white_ceiling: 0.96,
                red_gain: 1.0,
                green_gain: 1.0,
                blue_gain: 0.98,
            },
            eq_preset: "flat".into(),
            kb_effect: 101,
            kb_color1: "#8AB4F8".into(),
            kb_color2: "#E2C285".into(),
            sync_kb_rgb: true,
            auto_open_tabs: false,
            tabs: vec![
                TabLinkItem {
                    title: "GitHub".into(),
                    url: "https://github.com".into(),
                    enabled: true,
                },
                TabLinkItem {
                    title: "MDN Web Docs".into(),
                    url: "https://developer.mozilla.org".into(),
                    enabled: true,
                },
            ],
        },
        TufScenario {
            id: "research".into(),
            name: "Nghiên cứu".into(),
            subtitle: "Im lặng · 75Hz · Giấy ấm 4800K".into(),
            icon: "book".into(),
            hotkey_slot: 3,
            asus_mode: 2,
            power_overlay: 1,
            cpu_boost: 3,
            max_cpu_pct: 85,
            smart_turbine: true,
            refresh_hz: 75,
            brightness: 68,
            overdrive: false,
            color: ColorGradeParams {
                preset_id: "research".into(),
                kelvin: 4800,
                gamma: 0.98,
                contrast: 0.96,
                black_lift: 0.0,
                filmic_s_curve: 0.0,
                white_ceiling: 0.93,
                red_gain: 1.0,
                green_gain: 0.99,
                blue_gain: 0.96,
            },
            eq_preset: "voice".into(),
            kb_effect: 0,
            kb_color1: "#E2C285".into(),
            kb_color2: "#8AB4F8".into(),
            sync_kb_rgb: true,
            auto_open_tabs: false,
            tabs: vec![
                TabLinkItem {
                    title: "Google Scholar".into(),
                    url: "https://scholar.google.com".into(),
                    enabled: true,
                },
                TabLinkItem {
                    title: "arXiv".into(),
                    url: "https://arxiv.org".into(),
                    enabled: true,
                },
            ],
        },
        TufScenario {
            id: "relax".into(),
            name: "Nghỉ & Đọc truyện".into(),
            subtitle: "Tắt Boost · 60Hz · 3900K · YouTube".into(),
            icon: "coffee".into(),
            hotkey_slot: 4,
            asus_mode: 2,
            power_overlay: 0,
            cpu_boost: 0,
            max_cpu_pct: 65,
            smart_turbine: false,
            refresh_hz: 60,
            brightness: 55,
            overdrive: false,
            color: ColorGradeParams {
                preset_id: "night_book".into(),
                kelvin: 3900,
                gamma: 0.96,
                contrast: 0.95,
                black_lift: 0.0,
                filmic_s_curve: 0.0,
                white_ceiling: 0.88,
                red_gain: 1.0,
                green_gain: 0.97,
                blue_gain: 0.93,
            },
            eq_preset: "night".into(),
            kb_effect: 106,
            kb_color1: "#FFB055".into(),
            kb_color2: "#FF6A22".into(),
            sync_kb_rgb: true,
            auto_open_tabs: false,
            tabs: vec![
                TabLinkItem {
                    title: "YouTube".into(),
                    url: "https://www.youtube.com".into(),
                    enabled: true,
                },
                TabLinkItem {
                    title: "TruyenFull".into(),
                    url: "https://truyenfull.vision".into(),
                    enabled: true,
                },
                TabLinkItem {
                    title: "MangaDex".into(),
                    url: "https://mangadex.org".into(),
                    enabled: true,
                },
            ],
        },
        TufScenario {
            id: "cinema".into(),
            name: "Xem phim".into(),
            subtitle: "Cinema S-Curve · 60Hz · LED Nhạc".into(),
            icon: "film".into(),
            hotkey_slot: 5,
            asus_mode: 2,
            power_overlay: 1,
            cpu_boost: 3,
            max_cpu_pct: 80,
            smart_turbine: true,
            refresh_hz: 60,
            brightness: 85,
            overdrive: false,
            color: ColorGradeParams {
                preset_id: "cinema".into(),
                kelvin: 6400,
                gamma: 0.96,
                contrast: 1.08,
                black_lift: 0.0,
                filmic_s_curve: 0.45,
                white_ceiling: 0.98,
                red_gain: 1.01,
                green_gain: 1.0,
                blue_gain: 0.98,
            },
            eq_preset: "cinema".into(),
            kb_effect: 107,
            kb_color1: "#8AB4F8".into(),
            kb_color2: "#E2C285".into(),
            sync_kb_rgb: true,
            auto_open_tabs: false,
            tabs: vec![
                TabLinkItem {
                    title: "YouTube".into(),
                    url: "https://www.youtube.com".into(),
                    enabled: true,
                },
                TabLinkItem {
                    title: "Netflix".into(),
                    url: "https://www.netflix.com".into(),
                    enabled: true,
                },
            ],
        },
    ]
}

impl Default for TufPerfConfig {
    fn default() -> Self {
        Self {
            active_scenario_id: "coding".into(),
            asus_mode: 0,
            power_overlay: 1,
            cpu_boost: 4,
            max_cpu_pct: 98,
            battery_limit: 80,
            gpu_eco: false,
            overdrive: true,
            thermal_policy: ThermalPolicy::default(),
            color: ColorGradeParams::default(),
            keyboard: KeyboardRgbConfig::default(),
            auto_switch_games: true,
            restore_after_game: true,
            game_processes: vec![
                "League of Legends.exe".into(),
                "VALORANT-Win64-Shipping.exe".into(),
                "cs2.exe".into(),
                "dota2.exe".into(),
                "GenshinImpact.exe".into(),
                "eldenring.exe".into(),
            ],
            eq_preset: "flat".into(),
            eq_bands_db: [0.0; 10],
            scenarios: default_scenarios(),
        }
    }
}

fn config_path() -> Option<PathBuf> {
    std::env::var("LOCALAPPDATA")
        .ok()
        .map(|d| PathBuf::from(d).join("AetherSilk").join("tuf_perf_config.json"))
}

pub fn load_tuf_config() -> TufPerfConfig {
    let mut cfg = config_path()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<TufPerfConfig>(&s).ok())
        .unwrap_or_default();
    if cfg.scenarios.is_empty() {
        cfg.scenarios = default_scenarios();
    }
    cfg
}

pub fn save_tuf_config(cfg: &TufPerfConfig) -> Result<(), String> {
    let path = config_path().ok_or("Không tìm thấy LOCALAPPDATA")?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

// ==================== DIRECT \\.\ATKACPI HARDWARE INTERFACE ====================

#[cfg(windows)]
mod acpi {
    use std::ffi::c_void;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };

    const IOCTL_ATKACPI: u32 = 0x0022240C;
    const METHOD_DSTS: u32 = 0x53545344; // "DSTS"
    const METHOD_DEVS: u32 = 0x53564544; // "DEVS"

    pub const DEV_CPU_FAN: u32 = 0x00110013;
    pub const DEV_GPU_FAN: u32 = 0x00110014;
    pub const DEV_PERFORMANCE_MODE: u32 = 0x00120075;
    pub const DEV_GPU_ECO: u32 = 0x00090020;
    pub const DEV_BATTERY_LIMIT: u32 = 0x00120057;
    pub const DEV_SCREEN_OVERDRIVE: u32 = 0x00050019;
    pub const DEV_TUF_KB_BRIGHTNESS: u32 = 0x00050021;
    pub const DEV_TUF_KB_RGB: u32 = 0x00100056;
    pub const DEV_TUF_KB_RGB_ALT: u32 = 0x0010005A;
    pub const DEV_TUF_KB_STATE: u32 = 0x00100057;

    #[link(name = "kernel32")]
    extern "system" {
        fn DeviceIoControl(
            hdevice: HANDLE,
            dwiocontrolcode: u32,
            lpinbuffer: *const c_void,
            ninbuffersize: u32,
            lpoutbuffer: *mut c_void,
            noutbuffersize: u32,
            lpbytesreturned: *mut u32,
            lpoverlapped: *mut c_void,
        ) -> i32;
    }

    pub struct AtkAcpi {
        handle: HANDLE,
    }

    unsafe impl Send for AtkAcpi {}

    impl AtkAcpi {
        pub fn open() -> Self {
            let wide: Vec<u16> = "\\\\.\\ATKACPI\0".encode_utf16().collect();
            let h = unsafe {
                CreateFileW(
                    PCWSTR(wide.as_ptr()),
                    0xC000_0000, // GENERIC_READ | GENERIC_WRITE
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    None,
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    HANDLE::default(),
                )
                .unwrap_or(INVALID_HANDLE_VALUE)
            };
            Self { handle: h }
        }

        pub fn is_connected(&self) -> bool {
            !self.handle.is_invalid() && !self.handle.0.is_null()
        }

        fn call_method(&self, method: u32, args: &[u8]) -> [u8; 16] {
            let mut out = [0u8; 16];
            if !self.is_connected() {
                return out;
            }
            let mut in_buf = Vec::with_capacity(8 + args.len());
            in_buf.extend_from_slice(&method.to_le_bytes());
            in_buf.extend_from_slice(&(args.len() as u32).to_le_bytes());
            in_buf.extend_from_slice(args);
            let mut returned: u32 = 0;
            unsafe {
                let _ = DeviceIoControl(
                    self.handle,
                    IOCTL_ATKACPI,
                    in_buf.as_ptr() as *const c_void,
                    in_buf.len() as u32,
                    out.as_mut_ptr() as *mut c_void,
                    out.len() as u32,
                    &mut returned,
                    std::ptr::null_mut(),
                );
            }
            out
        }

        pub fn device_get(&self, dev_id: u32) -> i32 {
            if !self.is_connected() {
                return -1;
            }
            let mut args = [0u8; 8];
            args[..4].copy_from_slice(&dev_id.to_le_bytes());
            let out = self.call_method(METHOD_DSTS, &args);
            i32::from_le_bytes([out[0], out[1], out[2], out[3]]) - 65536
        }

        pub fn device_set_i32(&self, dev_id: u32, value: i32) -> i32 {
            if !self.is_connected() {
                return -1;
            }
            let mut args = [0u8; 8];
            args[..4].copy_from_slice(&dev_id.to_le_bytes());
            args[4..8].copy_from_slice(&value.to_le_bytes());
            let out = self.call_method(METHOD_DEVS, &args);
            i32::from_le_bytes([out[0], out[1], out[2], out[3]])
        }

        pub fn device_set_bytes(&self, dev_id: u32, payload: &[u8]) -> i32 {
            if !self.is_connected() {
                return -1;
            }
            let mut args = Vec::with_capacity(4 + payload.len());
            args.extend_from_slice(&dev_id.to_le_bytes());
            args.extend_from_slice(payload);
            let out = self.call_method(METHOD_DEVS, &args);
            i32::from_le_bytes([out[0], out[1], out[2], out[3]])
        }

        pub fn read_fan_rpm(&self, endpoint: u32) -> i32 {
            let raw = self.device_get(endpoint);
            if raw < 0 {
                return -1;
            }
            let units = raw & 0xFFFF;
            if units > 120 {
                return -1;
            }
            units * 100
        }

        pub fn set_performance_mode(&self, mode: u8) -> bool {
            self.device_set_i32(DEV_PERFORMANCE_MODE, (mode.min(3)) as i32) == 1
        }

        pub fn set_gpu_eco(&self, eco: bool) -> bool {
            let cur = self.device_get(DEV_GPU_ECO);
            if cur < 0 {
                return false;
            }
            let target = if eco { 1 } else { 0 };
            if cur == target {
                return true;
            }
            self.device_set_i32(DEV_GPU_ECO, target) == 1
        }

        pub fn set_battery_limit(&self, pct: u8) -> bool {
            self.device_set_i32(DEV_BATTERY_LIMIT, pct.clamp(60, 100) as i32) == 1
        }

        pub fn set_overdrive(&self, on: bool) -> bool {
            self.device_set_i32(DEV_SCREEN_OVERDRIVE, if on { 1 } else { 0 }) == 1
        }

        pub fn set_kb_brightness(&self, level: u8) -> bool {
            let lvl = level.min(3) as i32;
            self.device_set_i32(DEV_TUF_KB_BRIGHTNESS, 0x80 | (lvl & 0x7F)) == 1
        }

        pub fn set_kb_rgb(
            &self,
            effect: u16,
            r: u8,
            g: u8,
            b: u8,
            brightness: u8,
            speed: u8,
            live_volatile: bool,
        ) -> bool {
            if !self.is_connected() {
                return false;
            }
            if !live_volatile {
                let _ = self.set_kb_brightness(brightness);
            }
            let fw_mode: u8 = match effect {
                1 => 1,
                2 => 2,
                10 => 10,
                _ => 0,
            };
            let speed_byte: u8 = match speed {
                0 => 0xE1,
                2 => 0xF5,
                _ => 0xEB,
            };
            let mut payload = [
                if live_volatile { 0xB3 } else { 0xB4 },
                fw_mode,
                r,
                g,
                b,
                speed_byte,
            ];
            let mut res = self.device_set_bytes(DEV_TUF_KB_RGB, &payload);
            if res != 1 && !live_volatile {
                payload[0] = 0xB3;
                let _ = self.device_set_bytes(DEV_TUF_KB_RGB_ALT, &payload);
                payload[0] = 0xB4;
                res = self.device_set_bytes(DEV_TUF_KB_RGB_ALT, &payload);
            }
            res == 1
        }

        pub fn set_kb_power_state(&self, awake: bool, boot: bool, sleep: bool, shutdown: bool) -> bool {
            let mut state: i32 = 0xBD | (0x01 << 8);
            if boot {
                state |= 0x03 << 16;
            }
            if awake {
                state |= 0x0C << 16;
            }
            if sleep {
                state |= 0x30 << 16;
            }
            if shutdown {
                state |= 0xC0 << 16;
            }
            let mut res = self.device_set_i32(DEV_TUF_KB_STATE, state);
            if res == 0 {
                res = self.device_set_i32(DEV_TUF_KB_STATE, state & !(0x01 << 8));
            }
            res == 1
        }
    }

    impl Drop for AtkAcpi {
        fn drop(&mut self) {
            if self.is_connected() {
                unsafe {
                    let _ = CloseHandle(self.handle);
                }
            }
        }
    }
}

// ==================== POWRPROF POWER CONTROL (0 ADMIN) ====================

#[cfg(windows)]
mod win_power {
    use std::ffi::c_void;
    use windows::core::GUID;

    const SUB_PROCESSOR: GUID = GUID::from_u128(0x54533251_82be_4824_96c1_47b60b740d00);
    const SETTING_BOOST: GUID = GUID::from_u128(0xbe337238_0d82_4146_a960_4f3749d470c7);
    const SETTING_THROTTLE_MAX: GUID = GUID::from_u128(0xbc5038f7_23e0_4960_96da_33abaf5935ec);

    const OVERLAY_EFFICIENCY: GUID = GUID::from_u128(0x961cc777_2547_4f9d_8174_7d86181b8a7a);
    const OVERLAY_BALANCED: GUID = GUID::from_u128(0x00000000_0000_0000_0000_000000000000);
    const OVERLAY_PERFORMANCE: GUID = GUID::from_u128(0xded574b5_45a0_4f42_8737_46345c09c238);
    const SCHEME_BALANCED: GUID = GUID::from_u128(0x381b4222_f694_41f0_9685_ff5bb260df2e);

    #[link(name = "powrprof")]
    extern "system" {
        fn PowerGetActiveScheme(user_key: *mut c_void, active_guid: *mut *mut GUID) -> u32;
        fn PowerSetActiveScheme(user_key: *mut c_void, scheme: *const GUID) -> u32;
        fn PowerWriteACValueIndex(
            root: *mut c_void,
            scheme: *const GUID,
            subgroup: *const GUID,
            setting: *const GUID,
            val: u32,
        ) -> u32;
        fn PowerWriteDCValueIndex(
            root: *mut c_void,
            scheme: *const GUID,
            subgroup: *const GUID,
            setting: *const GUID,
            val: u32,
        ) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(hmem: *mut c_void) -> *mut c_void;
        fn LoadLibraryA(name: *const u8) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, proc_name: *const u8) -> *mut c_void;
    }

    fn active_scheme() -> GUID {
        unsafe {
            let mut ptr: *mut GUID = std::ptr::null_mut();
            if PowerGetActiveScheme(std::ptr::null_mut(), &mut ptr) == 0 && !ptr.is_null() {
                let g = *ptr;
                let _ = LocalFree(ptr as *mut c_void);
                return g;
            }
        }
        SCHEME_BALANCED
    }

    pub fn set_power_overlay(overlay: u8) -> bool {
        let g = match overlay {
            0 => OVERLAY_EFFICIENCY,
            2 => OVERLAY_PERFORMANCE,
            _ => OVERLAY_BALANCED,
        };
        unsafe {
            let hmod = LoadLibraryA(b"powrprof.dll\0".as_ptr());
            if hmod.is_null() {
                return false;
            }
            let proc = GetProcAddress(hmod, b"PowerSetActiveOverlayScheme\0".as_ptr());
            if proc.is_null() {
                return false;
            }
            let func: extern "system" fn(GUID) -> u32 = std::mem::transmute(proc);
            func(g) == 0
        }
    }

    pub fn set_cpu_boost(policy: u8) -> bool {
        let scheme = active_scheme();
        let val = policy.min(4) as u32;
        unsafe {
            let r1 = PowerWriteACValueIndex(
                std::ptr::null_mut(),
                &scheme,
                &SUB_PROCESSOR,
                &SETTING_BOOST,
                val,
            );
            let _ = PowerWriteDCValueIndex(
                std::ptr::null_mut(),
                &scheme,
                &SUB_PROCESSOR,
                &SETTING_BOOST,
                val,
            );
            let r3 = PowerSetActiveScheme(std::ptr::null_mut(), &scheme);
            r1 == 0 && r3 == 0
        }
    }

    pub fn set_max_cpu_pct(pct: u8) -> bool {
        let scheme = active_scheme();
        let val = pct.clamp(25, 100) as u32;
        unsafe {
            let r1 = PowerWriteACValueIndex(
                std::ptr::null_mut(),
                &scheme,
                &SUB_PROCESSOR,
                &SETTING_THROTTLE_MAX,
                val,
            );
            let _ = PowerWriteDCValueIndex(
                std::ptr::null_mut(),
                &scheme,
                &SUB_PROCESSOR,
                &SETTING_THROTTLE_MAX,
                val,
            );
            let r3 = PowerSetActiveScheme(std::ptr::null_mut(), &scheme);
            r1 == 0 && r3 == 0
        }
    }

    pub fn get_battery_status() -> (u8, bool) {
        use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
        unsafe {
            let mut sps = SYSTEM_POWER_STATUS::default();
            if GetSystemPowerStatus(&mut sps).is_ok() {
                let pct = if sps.BatteryLifePercent <= 100 {
                    sps.BatteryLifePercent
                } else {
                    100
                };
                let charging = sps.ACLineStatus == 1;
                return (pct, charging);
            }
        }
        (100, true)
    }
}

// ==================== DISPLAY REFRESH RATE & 16-BIT LUT GAMMA RAMP ====================

fn kelvin_to_rgb(kelvin: i32) -> (f64, f64, f64) {
    let k = kelvin.clamp(2700, 7500);
    if (k - 6500).abs() <= 25 {
        return (1.0, 1.0, 1.0);
    }
    let temp = (k as f64) / 100.0;
    let (r, g, b) = if temp <= 66.0 {
        (
            255.0,
            99.4708025861 * temp.ln() - 161.1195681661,
            if temp <= 19.0 {
                0.0
            } else {
                138.5177312231 * (temp - 10.0).ln() - 305.0447927307
            },
        )
    } else {
        (
            329.698727446 * (temp - 60.0).powf(-0.1332047592),
            288.1221695283 * (temp - 60.0).powf(-0.0755148492),
            255.0,
        )
    };
    let mut rn = r.clamp(0.0, 255.0) / 255.0;
    let mut gn = g.clamp(0.0, 255.0) / 255.0;
    let mut bn = b.clamp(0.0, 255.0) / 255.0;
    let mx = rn.max(gn).max(bn);
    if mx > 0.001 {
        rn /= mx;
        gn /= mx;
        bn /= mx;
    }
    (rn.clamp(0.25, 1.0), gn.clamp(0.25, 1.0), bn.clamp(0.20, 1.0))
}

pub fn build_gamma_ramp(p: &ColorGradeParams) -> [u16; 768] {
    let (kr, kg, kb) = kelvin_to_rgb(p.kelvin);
    let mr = (kr * p.red_gain.clamp(0.70, 1.15)).clamp(0.20, 1.0);
    let mg = (kg * p.green_gain.clamp(0.70, 1.15)).clamp(0.20, 1.0);
    let mb = (kb * p.blue_gain.clamp(0.70, 1.15)).clamp(0.18, 1.0);

    let safe_gamma = p.gamma.clamp(0.70, 1.40);
    let safe_contrast = p.contrast.clamp(0.80, 1.30);
    let safe_lift = p.black_lift.clamp(0.0, 0.22);
    let safe_s = p.filmic_s_curve.clamp(0.0, 1.0);
    let safe_ceil = p.white_ceiling.clamp(0.72, 1.0);

    let mut ramp = [0u16; 768];
    let (mut pr, mut pg, mut pb) = (0u16, 0u16, 0u16);

    for i in 0..256 {
        let x = (i as f64) / 255.0;
        let mut y = x.powf(1.0 / safe_gamma);
        if safe_s > 0.001 {
            let s = y * y * (3.0 - 2.0 * y);
            y = y * (1.0 - safe_s * 0.55) + s * (safe_s * 0.55);
        }
        y = ((y - 0.5) * safe_contrast + 0.5).clamp(0.0, 1.0);
        if safe_lift > 0.001 {
            let toe = safe_lift * (1.0 - y).powf(2.2) * (x * 16.0).min(1.0);
            y = (y + toe).clamp(0.0, 1.0);
        }
        let tone = (y * safe_ceil).clamp(0.0, 1.0);

        let r = ((tone * mr * 65535.0).round() as i64).clamp(pr as i64, 65535) as u16;
        let g = ((tone * mg * 65535.0).round() as i64).clamp(pg as i64, 65535) as u16;
        let b = ((tone * mb * 65535.0).round() as i64).clamp(pb as i64, 65535) as u16;
        pr = r;
        pg = g;
        pb = b;
        ramp[i] = r;
        ramp[256 + i] = g;
        ramp[512 + i] = b;
    }
    ramp
}

#[cfg(windows)]
pub fn apply_gamma_ramp_win(p: &ColorGradeParams) -> bool {
    use std::ffi::c_void;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{CreateDCW, DeleteDC, HDC};

    #[link(name = "gdi32")]
    extern "system" {
        fn SetDeviceGammaRamp(hdc: HDC, lpramp: *const c_void) -> i32;
    }

    let ramp = build_gamma_ramp(p);
    let drv: Vec<u16> = "DISPLAY\0".encode_utf16().collect();
    unsafe {
        let hdc = CreateDCW(PCWSTR(drv.as_ptr()), PCWSTR::null(), PCWSTR::null(), None);
        if hdc.is_invalid() {
            return false;
        }
        let ok = SetDeviceGammaRamp(hdc, ramp.as_ptr() as *const c_void) != 0;
        let _ = DeleteDC(hdc);
        ok
    }
}

#[cfg(not(windows))]
pub fn apply_gamma_ramp_win(_p: &ColorGradeParams) -> bool {
    false
}

#[cfg(windows)]
pub fn get_display_refresh_rates_win() -> (u32, Vec<u32>) {
    use std::collections::BTreeSet;
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        EnumDisplaySettingsW, DEVMODEW, ENUM_CURRENT_SETTINGS, ENUM_DISPLAY_SETTINGS_MODE,
    };

    unsafe {
        let mut cur = DEVMODEW {
            dmSize: std::mem::size_of::<DEVMODEW>() as u16,
            ..Default::default()
        };
        if !EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut cur).as_bool() {
            return (60, vec![60, 144]);
        }
        let cur_hz = cur.dmDisplayFrequency;
        let mut set = BTreeSet::new();
        let mut idx = 0u32;
        loop {
            let mut dm = DEVMODEW {
                dmSize: std::mem::size_of::<DEVMODEW>() as u16,
                ..Default::default()
            };
            if !EnumDisplaySettingsW(PCWSTR::null(), ENUM_DISPLAY_SETTINGS_MODE(idx), &mut dm)
                .as_bool()
            {
                break;
            }
            if dm.dmPelsWidth == cur.dmPelsWidth
                && dm.dmPelsHeight == cur.dmPelsHeight
                && dm.dmBitsPerPel == cur.dmBitsPerPel
                && dm.dmDisplayFrequency >= 40
            {
                set.insert(dm.dmDisplayFrequency);
            }
            idx += 1;
            if idx > 512 {
                break;
            }
        }
        let list: Vec<u32> = if set.is_empty() {
            vec![60, 144]
        } else {
            set.into_iter().collect()
        };
        (cur_hz, list)
    }
}

#[cfg(not(windows))]
pub fn get_display_refresh_rates_win() -> (u32, Vec<u32>) {
    (60, vec![60])
}

#[cfg(windows)]
pub fn set_display_refresh_rate_win(target_hz: u32) -> Result<u32, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplaySettingsW, CDS_UPDATEREGISTRY, DEVMODEW,
        DISP_CHANGE_SUCCESSFUL, DM_DISPLAYFREQUENCY, ENUM_CURRENT_SETTINGS,
    };

    let (cur_hz, supported) = get_display_refresh_rates_win();
    let best = supported
        .into_iter()
        .min_by_key(|&r| (r as i64 - target_hz as i64).abs())
        .unwrap_or(target_hz);
    if best == cur_hz {
        return Ok(best);
    }

    unsafe {
        let mut dm = DEVMODEW {
            dmSize: std::mem::size_of::<DEVMODEW>() as u16,
            ..Default::default()
        };
        if !EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut dm).as_bool() {
            return Err("Không đọc được chế độ màn hình hiện tại".into());
        }
        dm.dmDisplayFrequency = best;
        dm.dmFields = DM_DISPLAYFREQUENCY;
        let res = ChangeDisplaySettingsExW(
            PCWSTR::null(),
            Some(&dm),
            None,
            CDS_UPDATEREGISTRY,
            None,
        );
        if res == DISP_CHANGE_SUCCESSFUL {
            Ok(best)
        } else {
            Err(format!("Đổi tần số quét {}Hz thất bại (code {:?})", best, res))
        }
    }
}

#[cfg(not(windows))]
pub fn set_display_refresh_rate_win(target_hz: u32) -> Result<u32, String> {
    Ok(target_hz)
}

// ==================== 12-MODE TUF RGB FRAME SYNTHESIZER ====================

pub fn parse_hex_rgb(hex: &str) -> (u8, u8, u8) {
    let clean = hex.trim().trim_start_matches('#');
    let s = if clean.len() == 8 { &clean[2..] } else { clean };
    if s.len() != 6 {
        return (138, 180, 248);
    }
    let r = u8::from_str_radix(&s[0..2], 16).unwrap_or(138);
    let g = u8::from_str_radix(&s[2..4], 16).unwrap_or(180);
    let b = u8::from_str_radix(&s[4..6], 16).unwrap_or(248);
    (r, g, b)
}

fn lerp_rgb(a: (u8, u8, u8), b: (u8, u8, u8), t: f64) -> (u8, u8, u8) {
    let k = t.clamp(0.0, 1.0);
    (
        (a.0 as f64 + (b.0 as f64 - a.0 as f64) * k).round().clamp(0.0, 255.0) as u8,
        (a.1 as f64 + (b.1 as f64 - a.1 as f64) * k).round().clamp(0.0, 255.0) as u8,
        (a.2 as f64 + (b.2 as f64 - a.2 as f64) * k).round().clamp(0.0, 255.0) as u8,
    )
}

fn scale_rgb(c: (u8, u8, u8), f: f64) -> (u8, u8, u8) {
    let k = f.clamp(0.0, 1.0);
    (
        (c.0 as f64 * k).round().clamp(0.0, 255.0) as u8,
        (c.1 as f64 * k).round().clamp(0.0, 255.0) as u8,
        (c.2 as f64 * k).round().clamp(0.0, 255.0) as u8,
    )
}

fn hsv_to_rgb(hue: f64, sat: f64, val: f64) -> (u8, u8, u8) {
    let h = ((hue % 360.0) + 360.0) % 360.0;
    let c = val * sat;
    let x = c * (1.0 - (((h / 60.0) % 2.0) - 1.0).abs());
    let m = val - c;
    let (r1, g1, b1) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };
    (
        ((r1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((g1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
        ((b1 + m) * 255.0).round().clamp(0.0, 255.0) as u8,
    )
}

pub fn compute_kb_frame(
    cfg: &KeyboardRgbConfig,
    elapsed: f64,
    peak_temp: f32,
    battery_pct: u8,
    charging: bool,
    audio_peak: f32,
) -> (u8, u8, u8) {
    let c1 = parse_hex_rgb(&cfg.color1);
    let c2 = parse_hex_rgb(&cfg.color2);
    let mul = match cfg.speed {
        0 => 0.55,
        2 => 1.85,
        _ => 1.0,
    };
    let t = elapsed * mul;
    match cfg.effect {
        100 => hsv_to_rgb((t * 48.0) % 360.0, 0.95, 1.0),
        101 => lerp_rgb(c1, c2, 0.5 + 0.5 * (t * 1.8).sin()),
        102 => {
            let phase = (t * 1.4) % (std::f64::consts::PI * 2.0);
            if phase < std::f64::consts::PI {
                scale_rgb(c1, phase.sin().max(0.05))
            } else {
                scale_rgb(c2, (phase - std::f64::consts::PI).sin().max(0.05))
            }
        }
        103 => match ((t * 4.5).floor() as i64).rem_euclid(4) {
            0 => c1,
            1 => scale_rgb(c1, 0.15),
            2 => c2,
            _ => scale_rgb(c2, 0.15),
        },
        104 => {
            let tc = peak_temp as f64;
            if tc <= 45.0 {
                (45, 165, 255)
            } else if tc <= 58.0 {
                lerp_rgb((45, 165, 255), (46, 214, 130), (tc - 45.0) / 13.0)
            } else if tc <= 72.0 {
                lerp_rgb((46, 214, 130), (255, 185, 40), (tc - 58.0) / 14.0)
            } else if tc <= 84.0 {
                lerp_rgb((255, 185, 40), (255, 42, 32), (tc - 72.0) / 12.0)
            } else {
                (255, 32, 24)
            }
        }
        105 => {
            let p = battery_pct.min(100) as f64;
            let base = if p >= 80.0 {
                (46, 214, 128)
            } else if p >= 40.0 {
                lerp_rgb((255, 178, 36), (46, 214, 128), (p - 40.0) / 40.0)
            } else if p >= 20.0 {
                lerp_rgb((255, 48, 42), (255, 178, 36), (p - 20.0) / 20.0)
            } else {
                (255, 38, 34)
            };
            if charging {
                scale_rgb(base, 0.45 + 0.55 * (0.5 + 0.5 * (t * 2.4).sin()))
            } else {
                base
            }
        }
        106 => {
            let flicker = (0.68
                + 0.16 * (t * 3.7).sin()
                + 0.10 * (t * 7.3 + 1.1).sin()
                + 0.06 * (t * 13.1 + 2.4).sin())
            .clamp(0.38, 1.0);
            let warm = lerp_rgb((255, 148, 42), (255, 92, 20), 0.5 + 0.5 * (t * 2.3).sin());
            scale_rgb(warm, flicker)
        }
        107 => {
            let energy = ((audio_peak as f64).clamp(0.0, 1.0).powf(0.65) * 1.25).clamp(0.0, 1.0);
            scale_rgb(lerp_rgb(c1, c2, energy), 0.18 + 0.82 * energy)
        }
        _ => c1,
    }
}

// ==================== SHARED RUNTIME STATE & ENGINE ====================

struct CachedGpuMetrics {
    temp_c: f32,
    power_w: f32,
    clock_mhz: u32,
    vram_used: u32,
    vram_total: u32,
    cpu_temp_c: f32,
    brightness: u8,
    last_poll: Instant,
}

pub struct TufInner {
    #[cfg(windows)]
    acpi: acpi::AtkAcpi,
    pub config: TufPerfConfig,
    gpu_cache: CachedGpuMetrics,
    pub kb_live_hex: String,
    pub auto_switched_game: Option<String>,
    pub pre_game_scenario_id: Option<String>,
    pub last_turbine_switch: Instant,
}

#[derive(Clone)]
pub struct TufState(pub Arc<Mutex<TufInner>>);

#[cfg(windows)]
fn poll_nvidia_and_thermal() -> (f32, f32, u32, u32, u32, f32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let (mut gtemp, mut gpow, mut gclk, mut vused, mut vtot) = (48.0f32, 8.0f32, 0u32, 0u32, 4096u32);
    if let Ok(out) = std::process::Command::new("nvidia-smi")
        .args([
            "--query-gpu=temperature.gpu,power.draw,clocks.current.graphics,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout);
            if let Some(first) = txt.lines().next() {
                let parts: Vec<&str> = first.split(',').map(|s| s.trim()).collect();
                if parts.len() >= 5 {
                    gtemp = parts[0].parse().unwrap_or(gtemp);
                    gpow = parts[1].parse().unwrap_or(gpow);
                    gclk = parts[2].parse().unwrap_or(gclk);
                    vused = parts[3].parse().unwrap_or(vused);
                    vtot = parts[4].parse().unwrap_or(vtot);
                }
            }
        }
    }

    // Read ACPI thermal zone (in tenths of Kelvin) for real CPU package thermal estimate
    let mut cpu_temp = (gtemp + 4.0).clamp(40.0, 95.0);
    if let Ok(out) = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "(Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select-Object -First 1).CurrentTemperature",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        if let Ok(dk) = txt.trim().parse::<f32>() {
            let c = (dk / 10.0) - 273.15;
            if (25.0..=105.0).contains(&c) {
                cpu_temp = c;
            }
        }
    }

    (gtemp, gpow, gclk, vused, vtot, cpu_temp)
}

#[cfg(not(windows))]
fn poll_nvidia_and_thermal() -> (f32, f32, u32, u32, u32, f32) {
    (45.0, 8.0, 1200, 512, 4096, 50.0)
}

impl TufState {
    pub fn new() -> Self {
        let config = load_tuf_config();
        let kb_hex = config.keyboard.color1.clone();
        Self(Arc::new(Mutex::new(TufInner {
            #[cfg(windows)]
            acpi: acpi::AtkAcpi::open(),
            config,
            gpu_cache: CachedGpuMetrics {
                temp_c: 48.0,
                power_w: 9.0,
                clock_mhz: 0,
                vram_used: 0,
                vram_total: 4096,
                cpu_temp_c: 52.0,
                brightness: 80,
                last_poll: Instant::now() - Duration::from_secs(60),
            },
            kb_live_hex: kb_hex,
            auto_switched_game: None,
            pre_game_scenario_id: None,
            last_turbine_switch: Instant::now() - Duration::from_secs(60),
        })))
    }

    pub fn get_config(&self) -> TufPerfConfig {
        self.0
            .lock()
            .map(|g| g.config.clone())
            .unwrap_or_default()
    }

    pub fn get_telemetry(&self) -> TufTelemetry {
        let should_poll_ext = self
            .0
            .lock()
            .map(|g| g.gpu_cache.last_poll.elapsed() >= Duration::from_secs(3))
            .unwrap_or(false);

        if should_poll_ext {
            let (gt, gp, gc, vu, vt, ct) = poll_nvidia_and_thermal();
            let br = crate::quick_controls::get_audio_overview_win(true)
                .ok()
                .and_then(|a| a.brightness)
                .unwrap_or(80);
            if let Ok(mut g) = self.0.lock() {
                g.gpu_cache.temp_c = gt;
                g.gpu_cache.power_w = gp;
                g.gpu_cache.clock_mhz = gc;
                g.gpu_cache.vram_used = vu;
                g.gpu_cache.vram_total = vt;
                g.gpu_cache.cpu_temp_c = ct;
                g.gpu_cache.brightness = br;
                g.gpu_cache.last_poll = Instant::now();
            }
        }

        let (refresh_hz, supported_hz) = get_display_refresh_rates_win();
        #[cfg(windows)]
        let (battery_percent, is_charging) = win_power::get_battery_status();
        #[cfg(not(windows))]
        let (battery_percent, is_charging) = (100u8, true);

        let g = self.0.lock().unwrap();
        #[cfg(windows)]
        let (acpi_connected, cpu_fan_rpm, gpu_fan_rpm) = (
            g.acpi.is_connected(),
            g.acpi.read_fan_rpm(acpi::DEV_CPU_FAN),
            g.acpi.read_fan_rpm(acpi::DEV_GPU_FAN),
        );
        #[cfg(not(windows))]
        let (acpi_connected, cpu_fan_rpm, gpu_fan_rpm) = (false, -1, -1);

        TufTelemetry {
            acpi_connected,
            cpu_temp_c: g.gpu_cache.cpu_temp_c,
            gpu_temp_c: g.gpu_cache.temp_c,
            gpu_power_w: g.gpu_cache.power_w,
            gpu_clock_mhz: g.gpu_cache.clock_mhz,
            gpu_vram_used_mb: g.gpu_cache.vram_used,
            gpu_vram_total_mb: g.gpu_cache.vram_total,
            cpu_fan_rpm,
            gpu_fan_rpm,
            battery_percent,
            is_charging,
            refresh_hz,
            supported_hz,
            brightness: g.gpu_cache.brightness,
            active_asus_mode: g.config.asus_mode,
            active_scenario_id: g.config.active_scenario_id.clone(),
            kb_live_hex: g.kb_live_hex.clone(),
            auto_switched_game: g.auto_switched_game.clone(),
        }
    }

    pub fn set_asus_mode(&self, mode: u8) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        let m = mode.min(3);
        #[cfg(windows)]
        {
            let _ = g.acpi.set_performance_mode(m);
            let overlay = match m {
                2 => 0,
                1 | 3 => 2,
                _ => 1,
            };
            let _ = win_power::set_power_overlay(overlay);
            g.config.power_overlay = overlay;
        }
        g.config.asus_mode = m;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn set_power_tuning(
        &self,
        cpu_boost: u8,
        max_cpu_pct: u8,
        gpu_eco: bool,
        battery_limit: u8,
    ) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        #[cfg(windows)]
        {
            let _ = win_power::set_cpu_boost(cpu_boost);
            let _ = win_power::set_max_cpu_pct(max_cpu_pct);
            let _ = g.acpi.set_gpu_eco(gpu_eco);
            let _ = g.acpi.set_battery_limit(battery_limit);
        }
        g.config.cpu_boost = cpu_boost.min(4);
        g.config.max_cpu_pct = max_cpu_pct.clamp(25, 100);
        g.config.gpu_eco = gpu_eco;
        g.config.battery_limit = battery_limit.clamp(60, 100);
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn set_thermal_policy(&self, policy: ThermalPolicy) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        g.config.thermal_policy = policy;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn set_display_overdrive(&self, on: bool) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        #[cfg(windows)]
        let _ = g.acpi.set_overdrive(on);
        g.config.overdrive = on;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn apply_color_grade(&self, params: ColorGradeParams) -> Result<TufPerfConfig, String> {
        let _ = apply_gamma_ramp_win(&params);
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        g.config.color = params;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn reset_color_grade(&self) -> Result<TufPerfConfig, String> {
        self.apply_color_grade(ColorGradeParams::default())
    }

    pub fn apply_keyboard_rgb(&self, kb: KeyboardRgbConfig) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        #[cfg(windows)]
        {
            let _ = g
                .acpi
                .set_kb_power_state(kb.awake, kb.boot, kb.sleep, kb.shutdown);
            let (r, gr, b) = parse_hex_rgb(&kb.color1);
            let _ = g
                .acpi
                .set_kb_rgb(kb.effect, r, gr, b, kb.brightness, kb.speed, false);
        }
        g.kb_live_hex = kb.color1.clone();
        g.config.keyboard = kb;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn apply_scenario(&self, scenario_id: &str) -> Result<TufPerfConfig, String> {
        let scenario = {
            let g = self.0.lock().map_err(|_| "Lock error")?;
            g.config
                .scenarios
                .iter()
                .find(|s| s.id == scenario_id)
                .cloned()
                .ok_or_else(|| format!("Không tìm thấy kịch bản {}", scenario_id))?
        };

        let _ = set_display_refresh_rate_win(scenario.refresh_hz);
        let _ = crate::quick_controls::set_brightness_win(scenario.brightness);
        let _ = apply_gamma_ramp_win(&scenario.color);

        let updated = {
            let mut g = self.0.lock().map_err(|_| "Lock error")?;
            #[cfg(windows)]
            {
                let _ = g.acpi.set_performance_mode(scenario.asus_mode);
                let _ = win_power::set_power_overlay(scenario.power_overlay);
                let _ = win_power::set_cpu_boost(scenario.cpu_boost);
                let _ = win_power::set_max_cpu_pct(scenario.max_cpu_pct);
                let _ = g.acpi.set_overdrive(scenario.overdrive);
                if scenario.sync_kb_rgb {
                    g.config.keyboard.effect = scenario.kb_effect;
                    g.config.keyboard.color1 = scenario.kb_color1.clone();
                    g.config.keyboard.color2 = scenario.kb_color2.clone();
                    let (r, gr, b) = parse_hex_rgb(&scenario.kb_color1);
                    let _ = g.acpi.set_kb_rgb(
                        g.config.keyboard.effect,
                        r,
                        gr,
                        b,
                        g.config.keyboard.brightness,
                        g.config.keyboard.speed,
                        false,
                    );
                    g.kb_live_hex = scenario.kb_color1.clone();
                }
            }
            g.config.active_scenario_id = scenario.id.clone();
            g.config.asus_mode = scenario.asus_mode;
            g.config.power_overlay = scenario.power_overlay;
            g.config.cpu_boost = scenario.cpu_boost;
            g.config.max_cpu_pct = scenario.max_cpu_pct;
            g.config.overdrive = scenario.overdrive;
            g.config.thermal_policy.smart_enabled = scenario.smart_turbine;
            g.config.color = scenario.color.clone();
            g.config.eq_preset = scenario.eq_preset.clone();
            let _ = save_tuf_config(&g.config);
            g.config.clone()
        };

        if scenario.auto_open_tabs {
            for tab in &scenario.tabs {
                if tab.enabled && !tab.url.trim().is_empty() {
                    let _ = crate::shell_hud::launch_target_sync(tab.url.clone());
                }
            }
        }

        crate::shell_hud::log_line(&format!("TUF scenario applied: {}", scenario.name));
        Ok(updated)
    }

    pub fn open_scenario_tabs(&self, scenario_id: &str) -> Result<usize, String> {
        let tabs = {
            let g = self.0.lock().map_err(|_| "Lock error")?;
            g.config
                .scenarios
                .iter()
                .find(|s| s.id == scenario_id)
                .map(|s| s.tabs.clone())
                .unwrap_or_default()
        };
        let mut opened = 0usize;
        for tab in tabs {
            if tab.enabled && !tab.url.trim().is_empty() {
                let _ = crate::shell_hud::launch_target_sync(tab.url);
                opened += 1;
            }
        }
        Ok(opened)
    }

    pub fn save_automation_and_tabs(
        &self,
        scenario_id: String,
        auto_open_tabs: bool,
        tabs: Vec<TabLinkItem>,
        auto_switch_games: bool,
        restore_after_game: bool,
        game_processes: Vec<String>,
    ) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        if let Some(sc) = g.config.scenarios.iter_mut().find(|s| s.id == scenario_id) {
            sc.auto_open_tabs = auto_open_tabs;
            sc.tabs = tabs;
        }
        g.config.auto_switch_games = auto_switch_games;
        g.config.restore_after_game = restore_after_game;
        g.config.game_processes = game_processes;
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn upsert_custom_scenario(&self, scenario: TufScenario) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        if let Some(existing) = g.config.scenarios.iter_mut().find(|s| s.id == scenario.id) {
            *existing = scenario;
        } else {
            g.config.scenarios.push(scenario);
        }
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    pub fn delete_custom_scenario(&self, id: &str) -> Result<TufPerfConfig, String> {
        let mut g = self.0.lock().map_err(|_| "Lock error")?;
        if matches!(id, "gaming" | "coding" | "research" | "relax" | "cinema") {
            return Err("Không thể xóa 5 kịch bản mặc định".into());
        }
        g.config.scenarios.retain(|s| s.id != id);
        let _ = save_tuf_config(&g.config);
        Ok(g.config.clone())
    }

    /// Background runner: Smart Auto-Turbine + 10 FPS Dynamic TUF RGB (0xB3 volatile) + Game Auto-Switch!
    pub fn spawn_background_loops(&self) {
        let state_rgb = self.clone();
        tauri::async_runtime::spawn(async move {
            let start = Instant::now();
            let mut interval = tokio::time::interval(Duration::from_millis(110));
            loop {
                interval.tick().await;
                let (is_dyn, kb_cfg, temp, batt, chg) = {
                    let Ok(g) = state_rgb.0.lock() else {
                        continue;
                    };
                    let dyn_fx = g.config.keyboard.effect >= 100 && g.config.keyboard.brightness > 0;
                    #[cfg(windows)]
                    let (bp, ch) = if g.config.keyboard.effect == 105 {
                        win_power::get_battery_status()
                    } else {
                        (90, true)
                    };
                    #[cfg(not(windows))]
                    let (bp, ch) = (90, true);
                    (
                        dyn_fx,
                        g.config.keyboard.clone(),
                        g.gpu_cache.cpu_temp_c.max(g.gpu_cache.temp_c),
                        bp,
                        ch,
                    )
                };
                if !is_dyn {
                    continue;
                }
                let audio_peak = if kb_cfg.effect == 107 {
                    let (l, r) = crate::tuf_audio_studio::get_stereo_peaks_win();
                    l.max(r)
                } else {
                    0.0
                };
                let (r, gr, b) = compute_kb_frame(
                    &kb_cfg,
                    start.elapsed().as_secs_f64(),
                    temp,
                    batt,
                    chg,
                    audio_peak,
                );
                if let Ok(mut g) = state_rgb.0.lock() {
                    #[cfg(windows)]
                    let _ = g
                        .acpi
                        .set_kb_rgb(0, r, gr, b, kb_cfg.brightness, kb_cfg.speed, true);
                    g.kb_live_hex = format!("#{:02X}{:02X}{:02X}", r, gr, b);
                }
            }
        });

        let state_auto = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut sys = sysinfo::System::new();
            let mut interval = tokio::time::interval(Duration::from_secs(4));
            loop {
                interval.tick().await;
                let (smart_on, policy, cur_mode, peak_temp, can_switch, auto_games, restore_game, games, active_id, cur_game, pre_game) = {
                    let Ok(g) = state_auto.0.lock() else {
                        continue;
                    };
                    (
                        g.config.thermal_policy.smart_enabled,
                        g.config.thermal_policy.clone(),
                        g.config.asus_mode,
                        g.gpu_cache.cpu_temp_c.max(g.gpu_cache.temp_c),
                        g.last_turbine_switch.elapsed() >= Duration::from_secs(6),
                        g.config.auto_switch_games,
                        g.config.restore_after_game,
                        g.config.game_processes.clone(),
                        g.config.active_scenario_id.clone(),
                        g.auto_switched_game.clone(),
                        g.pre_game_scenario_id.clone(),
                    )
                };

                // 1. Smart Auto-Turbine with hysteresis
                if smart_on && peak_temp > 25.0 {
                    let h = policy.hysteresis_c as f32;
                    let emergency = peak_temp >= (policy.max_temp_c as f32);
                    let target_mode = if emergency {
                        3u8
                    } else if peak_temp >= (policy.turbo_temp_c as f32) {
                        1u8
                    } else if peak_temp >= (policy.balanced_temp_c as f32) {
                        if cur_mode == 1 && peak_temp > (policy.turbo_temp_c as f32 - h) {
                            1u8
                        } else {
                            0u8
                        }
                    } else if cur_mode == 0 && peak_temp > (policy.balanced_temp_c as f32 - h) {
                        0u8
                    } else {
                        2u8
                    };

                    if target_mode != cur_mode && (can_switch || emergency) {
                        if let Ok(mut g) = state_auto.0.lock() {
                            #[cfg(windows)]
                            let _ = g.acpi.set_performance_mode(target_mode);
                            g.config.asus_mode = target_mode;
                            g.last_turbine_switch = Instant::now();
                        }
                    }
                }

                // 2. Game Auto-Switch process watcher
                if auto_games && !games.is_empty() {
                    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, false);
                    let running_game = sys.processes().values().find_map(|p| {
                        let name = p.name().to_string_lossy().to_lowercase();
                        games
                            .iter()
                            .find(|g| g.trim().to_lowercase() == name)
                            .cloned()
                    });

                    if let Some(found) = running_game {
                        if cur_game.is_none() && active_id != "gaming" {
                            if let Ok(mut g) = state_auto.0.lock() {
                                g.pre_game_scenario_id = Some(active_id);
                                g.auto_switched_game = Some(found);
                            }
                            let _ = state_auto.apply_scenario("gaming");
                        }
                    } else if cur_game.is_some() {
                        if let Ok(mut g) = state_auto.0.lock() {
                            g.auto_switched_game = None;
                        }
                        if restore_game {
                            if let Some(prev) = pre_game {
                                let _ = state_auto.apply_scenario(&prev);
                            }
                        }
                    }
                }
            }
        });
    }
}
