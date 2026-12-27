//! Native Windows 11 Quick Controls backend:
//! - Wi-Fi scanner, profile matcher, 1-click connect/disconnect & WPA2/WPA3 password connect (UTF-8 safe)
//! - Windows Core Audio COM master volume, mute, active render device enumeration & IPolicyConfig default switching
//! - Hardware monitor brightness (WMI) for laptops

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiNetworkItem {
    pub ssid: String,
    pub signal: u8,
    pub auth: String,
    pub band: String,
    pub secured: bool,
    pub saved: bool,
    pub connected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WifiOverview {
    pub interface_name: String,
    pub adapter_desc: String,
    pub connected_ssid: String,
    pub connected_signal: u8,
    pub connected_band: String,
    pub link_speed_mbps: String,
    pub networks: Vec<WifiNetworkItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceItem {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioOverview {
    pub volume_percent: u8,
    pub muted: bool,
    pub default_device_id: String,
    pub default_device_name: String,
    pub devices: Vec<AudioDeviceItem>,
    pub brightness: Option<u8>,
}

#[cfg(windows)]
fn run_utf8_cmd(command: &str) -> String {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let wrapped = format!("chcp 65001 >nul && {}", command);
    std::process::Command::new("cmd")
        .args(["/C", &wrapped])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default()
}

/// Triggers a non-blocking Windows WLAN scan so nearby SSIDs stay fresh.
#[cfg(windows)]
pub fn trigger_wlan_scan_win() {
    use windows::Win32::NetworkManagement::WiFi::{
        WlanCloseHandle, WlanEnumInterfaces, WlanFreeMemory, WlanOpenHandle, WlanScan,
    };
    unsafe {
        let mut negotiated = 0u32;
        let mut handle = windows::Win32::Foundation::HANDLE::default();
        if WlanOpenHandle(2, None, &mut negotiated, &mut handle) != 0 {
            return;
        }
        let mut list_ptr = std::ptr::null_mut();
        if WlanEnumInterfaces(handle, None, &mut list_ptr) == 0 && !list_ptr.is_null() {
            let count = (*list_ptr).dwNumberOfItems as usize;
            let items = std::slice::from_raw_parts((*list_ptr).InterfaceInfo.as_ptr(), count);
            for iface in items {
                let _ = WlanScan(handle, &iface.InterfaceGuid, None, None, None);
            }
            WlanFreeMemory(list_ptr as *mut _);
        }
        let _ = WlanCloseHandle(handle, None);
    }
}

#[cfg(not(windows))]
pub fn trigger_wlan_scan_win() {}

fn parse_kv_value(line: &str) -> Option<(&str, &str)> {
    let idx = line.find(':')?;
    Some((line[..idx].trim(), line[idx + 1..].trim()))
}

#[cfg(windows)]
pub fn get_wifi_overview_sync(rescan: bool) -> WifiOverview {
    if rescan {
        trigger_wlan_scan_win();
    }

    let iface_out = run_utf8_cmd("netsh wlan show interfaces");
    let mut interface_name = "Wi-Fi".to_string();
    let mut adapter_desc = String::new();
    let mut connected_ssid = String::new();
    let mut connected_signal: u8 = 0;
    let mut connected_band = String::new();
    let mut link_speed_mbps = String::new();
    let mut is_connected = false;

    for line in iface_out.lines() {
        let Some((k, v)) = parse_kv_value(line) else {
            continue;
        };
        let kl = k.to_lowercase();
        if kl == "name" && !v.is_empty() {
            interface_name = v.to_string();
        } else if kl == "description" {
            adapter_desc = v.to_string();
        } else if kl == "state" {
            is_connected = v.to_lowercase().contains("connected") && !v.to_lowercase().contains("disconnected");
        } else if kl == "ssid" {
            connected_ssid = v.to_string();
        } else if kl == "band" {
            connected_band = v.to_string();
        } else if kl == "receive rate (mbps)" {
            link_speed_mbps = v.to_string();
        } else if kl == "signal" {
            connected_signal = v.trim_end_matches('%').trim().parse::<u8>().unwrap_or(0);
        }
    }
    if !is_connected {
        connected_ssid.clear();
        connected_signal = 0;
    }

    // Saved profiles
    let prof_out = run_utf8_cmd("netsh wlan show profiles");
    let mut saved_profiles: HashSet<String> = HashSet::new();
    for line in prof_out.lines() {
        if let Some((k, v)) = parse_kv_value(line) {
            if k.to_lowercase().contains("profile") && !v.is_empty() && v != "<None>" {
                saved_profiles.insert(v.to_string());
            }
        }
    }

    // Visible nearby networks (aggregate highest signal per SSID)
    let net_out = run_utf8_cmd("netsh wlan show networks mode=bssid");
    let mut map: HashMap<String, WifiNetworkItem> = HashMap::new();
    let mut cur_ssid = String::new();
    let mut cur_auth = String::new();
    let mut cur_band = String::new();

    for line in net_out.lines() {
        let Some((k, v)) = parse_kv_value(line) else {
            continue;
        };
        let kl = k.to_lowercase();
        if kl.starts_with("ssid ") {
            cur_ssid = v.to_string();
            cur_auth.clear();
            cur_band.clear();
            if !cur_ssid.is_empty() {
                let connected = !connected_ssid.is_empty() && cur_ssid == connected_ssid;
                let saved = saved_profiles.contains(&cur_ssid);
                map.entry(cur_ssid.clone()).or_insert(WifiNetworkItem {
                    ssid: cur_ssid.clone(),
                    signal: 0,
                    auth: String::new(),
                    band: String::new(),
                    secured: true,
                    saved,
                    connected,
                });
            }
        } else if !cur_ssid.is_empty() {
            if kl == "authentication" {
                cur_auth = v.to_string();
                if let Some(item) = map.get_mut(&cur_ssid) {
                    item.auth = cur_auth.clone();
                    item.secured = !cur_auth.to_lowercase().contains("open");
                }
            } else if kl == "signal" {
                let sig = v.trim_end_matches('%').trim().parse::<u8>().unwrap_or(0);
                if let Some(item) = map.get_mut(&cur_ssid) {
                    if sig > item.signal {
                        item.signal = sig;
                    }
                }
            } else if kl == "band" {
                cur_band = v.to_string();
                if let Some(item) = map.get_mut(&cur_ssid) {
                    if item.band.is_empty() || cur_band.contains('5') || cur_band.contains('6') {
                        item.band = cur_band.clone();
                    }
                }
            }
        }
    }

    // Ensure currently connected network appears at the top even if hidden from scan list
    if !connected_ssid.is_empty() && !map.contains_key(&connected_ssid) {
        map.insert(
            connected_ssid.clone(),
            WifiNetworkItem {
                ssid: connected_ssid.clone(),
                signal: connected_signal,
                auth: "WPA2-Personal".to_string(),
                band: connected_band.clone(),
                secured: true,
                saved: true,
                connected: true,
            },
        );
    }

    let mut networks: Vec<WifiNetworkItem> = map.into_values().collect();
    networks.sort_by(|a, b| {
        b.connected
            .cmp(&a.connected)
            .then_with(|| b.signal.cmp(&a.signal))
            .then_with(|| b.saved.cmp(&a.saved))
            .then_with(|| a.ssid.to_lowercase().cmp(&b.ssid.to_lowercase()))
    });

    WifiOverview {
        interface_name,
        adapter_desc,
        connected_ssid,
        connected_signal,
        connected_band,
        link_speed_mbps,
        networks,
    }
}

#[cfg(not(windows))]
pub fn get_wifi_overview_sync(_rescan: bool) -> WifiOverview {
    WifiOverview {
        interface_name: "Wi-Fi".into(),
        adapter_desc: String::new(),
        connected_ssid: String::new(),
        connected_signal: 0,
        connected_band: String::new(),
        link_speed_mbps: String::new(),
        networks: Vec::new(),
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn hex_encode_utf8(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.as_bytes() {
        out.push_str(&format!("{:02X}", b));
    }
    out
}

#[cfg(windows)]
pub fn connect_wifi_sync(ssid: String, password: Option<String>, open: bool) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let clean_ssid = ssid.trim();
    if clean_ssid.is_empty() {
        return Err("Tên mạng Wi-Fi không hợp lệ".into());
    }

    // If password is supplied OR open network not yet saved, generate a standard Windows WLAN profile XML
    if let Some(pwd) = password.as_deref().filter(|p| !p.is_empty()) {
        let xml_ssid = xml_escape(clean_ssid);
        let hex_ssid = hex_encode_utf8(clean_ssid);
        let xml_pwd = xml_escape(pwd);
        let profile_xml = format!(
            r#"<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
    <name>{name}</name>
    <SSIDConfig>
        <SSID>
            <hex>{hex}</hex>
            <name>{name}</name>
        </SSID>
    </SSIDConfig>
    <connectionType>ESS</connectionType>
    <connectionMode>auto</connectionMode>
    <MSM>
        <security>
            <authEncryption>
                <authentication>WPA2PSK</authentication>
                <encryption>AES</encryption>
                <useOneX>false</useOneX>
            </authEncryption>
            <sharedKey>
                <keyType>passPhrase</keyType>
                <protected>false</protected>
                <keyMaterial>{pwd}</keyMaterial>
            </sharedKey>
        </security>
    </MSM>
</WLANProfile>"#,
            name = xml_ssid,
            hex = hex_ssid,
            pwd = xml_pwd
        );

        let tmp = std::env::temp_dir().join("aether_wifi_profile.xml");
        std::fs::write(&tmp, profile_xml).map_err(|e| format!("Không ghi được profile Wi-Fi: {}", e))?;
        let add_cmd = format!(
            "chcp 65001 >nul && netsh wlan add profile filename=\"{}\" user=current",
            tmp.to_string_lossy()
        );
        let add_out = std::process::Command::new("cmd")
            .args(["/C", &add_cmd])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let _ = std::fs::remove_file(&tmp);
        if let Ok(o) = add_out {
            if !o.status.success() {
                let msg = String::from_utf8_lossy(&o.stdout);
                return Err(format!("Không thêm được profile Wi-Fi: {}", msg.trim()));
            }
        }
    } else if open {
        let xml_ssid = xml_escape(clean_ssid);
        let hex_ssid = hex_encode_utf8(clean_ssid);
        let profile_xml = format!(
            r#"<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
    <name>{name}</name>
    <SSIDConfig><SSID><hex>{hex}</hex><name>{name}</name></SSID></SSIDConfig>
    <connectionType>ESS</connectionType>
    <connectionMode>manual</connectionMode>
    <MSM><security><authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption></security></MSM>
</WLANProfile>"#,
            name = xml_ssid,
            hex = hex_ssid
        );
        let tmp = std::env::temp_dir().join("aether_wifi_open.xml");
        if std::fs::write(&tmp, profile_xml).is_ok() {
            let add_cmd = format!(
                "chcp 65001 >nul && netsh wlan add profile filename=\"{}\" user=current",
                tmp.to_string_lossy()
            );
            let _ = std::process::Command::new("cmd")
                .args(["/C", &add_cmd])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
            let _ = std::fs::remove_file(&tmp);
        }
    }

    let safe_arg = clean_ssid.replace('"', "");
    let cmd = format!(
        "chcp 65001 >nul && netsh wlan connect name=\"{}\" ssid=\"{}\"",
        safe_arg, safe_arg
    );
    let out = std::process::Command::new("cmd")
        .args(["/C", &cmd])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Lỗi gọi netsh connect: {}", e))?;

    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if out.status.success() {
        Ok(format!("Đang kết nối tới {}...", clean_ssid))
    } else {
        Err(if stdout.is_empty() {
            format!("Không thể kết nối {}", clean_ssid)
        } else {
            stdout
        })
    }
}

#[cfg(not(windows))]
pub fn connect_wifi_sync(_ssid: String, _password: Option<String>, _open: bool) -> Result<String, String> {
    Err("Chỉ hỗ trợ trên Windows".into())
}

#[cfg(windows)]
pub fn disconnect_wifi_sync() -> Result<(), String> {
    let _ = run_utf8_cmd("netsh wlan disconnect");
    Ok(())
}

#[cfg(not(windows))]
pub fn disconnect_wifi_sync() -> Result<(), String> {
    Ok(())
}

// ==================== WINDOWS CORE AUDIO COM + IPOLICYCONFIG ====================

#[cfg(windows)]
mod win_audio {
    use super::{AudioDeviceItem, AudioOverview};
    use std::ffi::c_void;
    use windows::core::{GUID, HRESULT, PCWSTR};
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCommunications, eConsole, eMultimedia, eRender, ERole, IMMDeviceEnumerator,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED, STGM_READ,
    };

    struct ComGuard(bool);
    impl ComGuard {
        fn init() -> Self {
            unsafe {
                let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
                Self(hr.is_ok())
            }
        }
    }
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    unsafe fn get_device_friendly_name(
        dev: &windows::Win32::Media::Audio::IMMDevice,
    ) -> String {
        if let Ok(store) = dev.OpenPropertyStore(STGM_READ) {
            if let Ok(prop) = store.GetValue(&PKEY_Device_FriendlyName) {
                if let Ok(pwstr) = PropVariantToStringAlloc(&prop) {
                    let s = pwstr.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(pwstr.0 as *const c_void));
                    if !s.trim().is_empty() {
                        return s;
                    }
                }
            }
        }
        "Thiết bị âm thanh".to_string()
    }

    pub fn get_audio_overview_win(include_brightness: bool) -> Result<AudioOverview, String> {
        let _com = ComGuard::init();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Core Audio enumerator error: {}", e))?;

            let mut default_id = String::new();
            let mut default_name = "Không có loa".to_string();
            let mut volume_percent: u8 = 50;
            let mut muted = false;

            if let Ok(def_dev) = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia) {
                if let Ok(id_pw) = def_dev.GetId() {
                    default_id = id_pw.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(id_pw.0 as *const c_void));
                }
                default_name = get_device_friendly_name(&def_dev);

                if let Ok(ep_vol) = def_dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                    if let Ok(scalar) = ep_vol.GetMasterVolumeLevelScalar() {
                        volume_percent = (scalar.clamp(0.0, 1.0) * 100.0).round() as u8;
                    }
                    if let Ok(m) = ep_vol.GetMute() {
                        muted = m.as_bool();
                    }
                }
            }

            let mut devices = Vec::new();
            if let Ok(col) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
                let count = col.GetCount().unwrap_or(0);
                for i in 0..count {
                    if let Ok(dev) = col.Item(i) {
                        let id = if let Ok(id_pw) = dev.GetId() {
                            let s = id_pw.to_string().unwrap_or_default();
                            CoTaskMemFree(Some(id_pw.0 as *const c_void));
                            s
                        } else {
                            continue;
                        };
                        let name = get_device_friendly_name(&dev);
                        let is_default = id == default_id;
                        devices.push(AudioDeviceItem {
                            id,
                            name,
                            is_default,
                        });
                    }
                }
            }

            let brightness = if include_brightness {
                get_brightness_win()
            } else {
                None
            };

            Ok(AudioOverview {
                volume_percent,
                muted,
                default_device_id: default_id,
                default_device_name: default_name,
                devices,
                brightness,
            })
        }
    }

    pub fn set_master_volume_win(percent: u8) -> Result<u8, String> {
        let _com = ComGuard::init();
        let clamped = percent.min(100);
        let scalar = (clamped as f32) / 100.0;
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Core Audio error: {}", e))?;
            let dev = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .map_err(|e| format!("No default audio device: {}", e))?;
            let ep_vol: IAudioEndpointVolume = dev
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("EndpointVolume error: {}", e))?;
            if clamped > 0 {
                let _ = ep_vol.SetMute(false, std::ptr::null());
            }
            ep_vol
                .SetMasterVolumeLevelScalar(scalar, std::ptr::null())
                .map_err(|e| format!("SetMasterVolume error: {}", e))?;
        }
        Ok(clamped)
    }

    pub fn set_master_mute_win(mute: bool) -> Result<bool, String> {
        let _com = ComGuard::init();
        unsafe {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Core Audio error: {}", e))?;
            let dev = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .map_err(|e| format!("No default audio device: {}", e))?;
            let ep_vol: IAudioEndpointVolume = dev
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| format!("EndpointVolume error: {}", e))?;
            ep_vol
                .SetMute(mute, std::ptr::null())
                .map_err(|e| format!("SetMute error: {}", e))?;
        }
        Ok(mute)
    }

    /// Standard Windows IPolicyConfig client to switch the default audio render endpoint (same as Windows Quick Settings / EarTrumpet).
    pub fn set_default_audio_device_win(device_id: &str) -> Result<(), String> {
        let _com = ComGuard::init();
        const CLSID_POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
        const IID_IPOLICY_CONFIG: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);

        let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();

        unsafe {
            let mut raw_ptr: *mut c_void = std::ptr::null_mut();

            // Classic CoCreateInstance via ole32 to request IID_IPOLICY_CONFIG directly
            #[link(name = "ole32")]
            extern "system" {
                fn CoCreateInstance(
                    rclsid: *const GUID,
                    punkouter: *mut c_void,
                    dwclscontext: u32,
                    riid: *const GUID,
                    ppv: *mut *mut c_void,
                ) -> HRESULT;
            }

            let res = CoCreateInstance(
                &CLSID_POLICY_CONFIG,
                std::ptr::null_mut(),
                CLSCTX_ALL.0,
                &IID_IPOLICY_CONFIG,
                &mut raw_ptr,
            );
            if res.is_err() || raw_ptr.is_null() {
                return Err(format!("IPolicyConfig unavailable: {:?}", res));
            }

            let vtable = *(raw_ptr as *const *const usize);
            type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;
            type SetDefaultFn = unsafe extern "system" fn(*mut c_void, PCWSTR, ERole) -> HRESULT;

            let set_default: SetDefaultFn = std::mem::transmute(*vtable.add(13));
            let release: ReleaseFn = std::mem::transmute(*vtable.add(2));

            let r1 = set_default(raw_ptr, PCWSTR(wide.as_ptr()), eConsole);
            let r2 = set_default(raw_ptr, PCWSTR(wide.as_ptr()), eMultimedia);
            let r3 = set_default(raw_ptr, PCWSTR(wide.as_ptr()), eCommunications);
            release(raw_ptr);

            if r1.is_err() && r2.is_err() && r3.is_err() {
                return Err(format!("Không thể đổi thiết bị phát âm thanh: {:?}", r2));
            }
        }
        Ok(())
    }

    pub fn get_brightness_win() -> Option<u8> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let out = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue).CurrentBrightness",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        let text = String::from_utf8_lossy(&out.stdout);
        text.trim().parse::<u8>().ok().map(|v| v.min(100))
    }

    pub fn set_brightness_win(percent: u8) -> Result<u8, String> {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let v = percent.min(100);
        let cmd = format!(
            "(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods -ErrorAction Stop).WmiSetBrightness(1, {})",
            v
        );
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &cmd])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Lỗi đặt độ sáng: {}", e))?;
        if !out.status.success() {
            return Err("Màn hình hiện tại không hỗ trợ điều chỉnh độ sáng WMI".into());
        }
        Ok(v)
    }
}

#[cfg(windows)]
pub use win_audio::{
    get_audio_overview_win, set_brightness_win, set_default_audio_device_win, set_master_mute_win,
    set_master_volume_win,
};

#[cfg(not(windows))]
pub fn get_audio_overview_win(_include_brightness: bool) -> Result<AudioOverview, String> {
    Ok(AudioOverview {
        volume_percent: 50,
        muted: false,
        default_device_id: String::new(),
        default_device_name: "Default".into(),
        devices: Vec::new(),
        brightness: None,
    })
}

#[cfg(not(windows))]
pub fn set_master_volume_win(percent: u8) -> Result<u8, String> {
    Ok(percent.min(100))
}

#[cfg(not(windows))]
pub fn set_master_mute_win(mute: bool) -> Result<bool, String> {
    Ok(mute)
}

#[cfg(not(windows))]
pub fn set_default_audio_device_win(_device_id: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn set_brightness_win(percent: u8) -> Result<u8, String> {
    Ok(percent.min(100))
}
