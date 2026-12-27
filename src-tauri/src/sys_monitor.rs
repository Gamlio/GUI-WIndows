use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::Instant;
use sysinfo::{Networks, Pid, ProcessesToUpdate, System};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryPoint {
    pub ts: i64,
    pub cpu_percent: f32,
    pub mem_percent: f32,
    pub net_rx_kbs: f64,
    pub net_tx_kbs: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortBinding {
    pub protocol: String,
    pub local_port: u16,
    pub state: String,
    pub pid: u32,
    pub process_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessEntry {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub cpu_usage: f32,
    pub memory_bytes: u64,
    pub disk_read_bytes: u64,
    pub disk_written_bytes: u64,
    pub status: String,
    pub exe_path: String,
    pub ports: Vec<u16>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub host_name: String,
    pub os_version: String,
    pub cpu_brand: String,
    pub cpu_global: f32,
    pub cpu_cores: Vec<f32>,
    pub cpu_freq_mhz: u64,
    pub mem_total: u64,
    pub mem_used: u64,
    pub mem_available: u64,
    pub swap_total: u64,
    pub swap_used: u64,
    pub net_rx_kbs: f64,
    pub net_tx_kbs: f64,
    pub uptime_secs: u64,
    pub process_count: usize,
    pub processes: Vec<ProcessEntry>,
    pub ports: Vec<PortBinding>,
    pub history: Vec<TelemetryPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniTelemetry {
    pub cpu_percent: f32,
    pub mem_used_gb: f64,
    pub mem_total_gb: f64,
    pub mem_percent: f32,
    pub net_rx_kbs: f64,
    pub net_tx_kbs: f64,
    pub active_window: String,
}

pub struct MonitorInner {
    pub sys: System,
    pub networks: Networks,
    pub last_tick: Instant,
    pub history: VecDeque<TelemetryPoint>,
}

pub struct MonitorState(pub Mutex<MonitorInner>);

impl MonitorState {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();
        let networks = Networks::new_with_refreshed_list();
        Self(Mutex::new(MonitorInner {
            sys,
            networks,
            last_tick: Instant::now(),
            history: VecDeque::with_capacity(64),
        }))
    }
}

#[cfg(windows)]
fn tcp_state_name(state: u32) -> &'static str {
    match state {
        1 => "CLOSED",
        2 => "LISTEN",
        3 => "SYN_SENT",
        4 => "SYN_RCVD",
        5 => "ESTABLISHED",
        6 => "FIN_WAIT1",
        7 => "FIN_WAIT2",
        8 => "CLOSE_WAIT",
        9 => "CLOSING",
        10 => "LAST_ACK",
        11 => "TIME_WAIT",
        12 => "DELETE_TCB",
        _ => "UNKNOWN",
    }
}

#[cfg(windows)]
pub fn collect_windows_ports(pid_names: &HashMap<u32, String>) -> Vec<PortBinding> {
    use windows::Win32::Foundation::NO_ERROR;
    use windows::Win32::NetworkManagement::IpHelper::{
        GetExtendedTcpTable, GetExtendedUdpTable, MIB_TCPTABLE_OWNER_PID, MIB_UDPTABLE_OWNER_PID,
        TCP_TABLE_OWNER_PID_ALL, UDP_TABLE_OWNER_PID,
    };
    use windows::Win32::Networking::WinSock::AF_INET;

    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::<(String, u16, u32)>::new();

    unsafe {
        // TCP IPv4
        let mut size: u32 = 0;
        let _ = GetExtendedTcpTable(
            None,
            &mut size,
            false,
            AF_INET.0 as u32,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
        if size > 0 {
            let mut buf = vec![0u8; size as usize];
            let ret = GetExtendedTcpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut size,
                false,
                AF_INET.0 as u32,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_TCPTABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows_ptr = table.table.as_ptr();
                for i in 0..count {
                    let row = &*rows_ptr.add(i);
                    let port = u16::from_be((row.dwLocalPort & 0xFFFF) as u16);
                    let pid = row.dwOwningPid;
                    let state = tcp_state_name(row.dwState);
                    if port > 0 && seen.insert(("TCP".into(), port, pid)) {
                        result.push(PortBinding {
                            protocol: "TCP".into(),
                            local_port: port,
                            state: state.into(),
                            pid,
                            process_name: pid_names
                                .get(&pid)
                                .cloned()
                                .unwrap_or_else(|| format!("PID {}", pid)),
                        });
                    }
                }
            }
        }

        // UDP IPv4
        let mut usize_len: u32 = 0;
        let _ = GetExtendedUdpTable(
            None,
            &mut usize_len,
            false,
            AF_INET.0 as u32,
            UDP_TABLE_OWNER_PID,
            0,
        );
        if usize_len > 0 {
            let mut buf = vec![0u8; usize_len as usize];
            let ret = GetExtendedUdpTable(
                Some(buf.as_mut_ptr() as *mut _),
                &mut usize_len,
                false,
                AF_INET.0 as u32,
                UDP_TABLE_OWNER_PID,
                0,
            );
            if ret == NO_ERROR.0 {
                let table = &*(buf.as_ptr() as *const MIB_UDPTABLE_OWNER_PID);
                let count = table.dwNumEntries as usize;
                let rows_ptr = table.table.as_ptr();
                for i in 0..count {
                    let row = &*rows_ptr.add(i);
                    let port = u16::from_be((row.dwLocalPort & 0xFFFF) as u16);
                    let pid = row.dwOwningPid;
                    if port > 0 && seen.insert(("UDP".into(), port, pid)) {
                        result.push(PortBinding {
                            protocol: "UDP".into(),
                            local_port: port,
                            state: "BOUND".into(),
                            pid,
                            process_name: pid_names
                                .get(&pid)
                                .cloned()
                                .unwrap_or_else(|| format!("PID {}", pid)),
                        });
                    }
                }
            }
        }
    }

    result.sort_by(|a, b| a.local_port.cmp(&b.local_port).then_with(|| a.protocol.cmp(&b.protocol)));
    result
}

#[cfg(not(windows))]
pub fn collect_windows_ports(_pid_names: &HashMap<u32, String>) -> Vec<PortBinding> {
    Vec::new()
}

pub fn get_snapshot(state: &MonitorState) -> Result<SystemSnapshot, String> {
    let mut inner = state.0.lock().map_err(|_| "Monitor lock poisoned")?;
    let elapsed_s = inner.last_tick.elapsed().as_secs_f64().max(0.2);
    inner.last_tick = Instant::now();

    inner.sys.refresh_cpu_all();
    inner.sys.refresh_memory();
    inner.sys.refresh_processes(ProcessesToUpdate::All, true);
    inner.networks.refresh(true);

    let cpu_global = inner.sys.global_cpu_usage();
    let cpu_cores: Vec<f32> = inner.sys.cpus().iter().map(|c| c.cpu_usage()).collect();
    let cpu_brand = inner
        .sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .unwrap_or_else(|| "CPU".into());
    let cpu_freq_mhz = inner.sys.cpus().first().map(|c| c.frequency()).unwrap_or(0);
    let logical_cpus = cpu_cores.len().max(1) as f32;

    let mem_total = inner.sys.total_memory();
    let mem_used = inner.sys.used_memory();
    let mem_available = inner.sys.available_memory();
    let swap_total = inner.sys.total_swap();
    let swap_used = inner.sys.used_swap();
    let mem_pct = if mem_total > 0 {
        (mem_used as f64 / mem_total as f64 * 100.0) as f32
    } else {
        0.0
    };

    let mut rx_bytes = 0u64;
    let mut tx_bytes = 0u64;
    for (_iface, data) in inner.networks.list() {
        rx_bytes = rx_bytes.saturating_add(data.received());
        tx_bytes = tx_bytes.saturating_add(data.transmitted());
    }
    let net_rx_kbs = (rx_bytes as f64 / 1024.0) / elapsed_s;
    let net_tx_kbs = (tx_bytes as f64 / 1024.0) / elapsed_s;

    let now_ts = chrono::Utc::now().timestamp();
    if inner.history.len() >= 60 {
        inner.history.pop_front();
    }
    inner.history.push_back(TelemetryPoint {
        ts: now_ts,
        cpu_percent: (cpu_global * 10.0).round() / 10.0,
        mem_percent: (mem_pct * 10.0).round() / 10.0,
        net_rx_kbs: (net_rx_kbs * 10.0).round() / 10.0,
        net_tx_kbs: (net_tx_kbs * 10.0).round() / 10.0,
    });

    let mut pid_names: HashMap<u32, String> = HashMap::with_capacity(inner.sys.processes().len());
    for (pid, proc_) in inner.sys.processes() {
        pid_names.insert(pid.as_u32(), proc_.name().to_string_lossy().to_string());
    }

    let ports = collect_windows_ports(&pid_names);
    let mut pid_ports: HashMap<u32, Vec<u16>> = HashMap::new();
    for pb in &ports {
        let list = pid_ports.entry(pb.pid).or_default();
        if !list.contains(&pb.local_port) {
            list.push(pb.local_port);
        }
    }

    let mut processes: Vec<ProcessEntry> = inner
        .sys
        .processes()
        .iter()
        .map(|(pid, proc_)| {
            let pid_u32 = pid.as_u32();
            let disk = proc_.disk_usage();
            ProcessEntry {
                pid: pid_u32,
                parent_pid: proc_.parent().map(|p| p.as_u32()),
                name: proc_.name().to_string_lossy().to_string(),
                cpu_usage: ((proc_.cpu_usage() / logical_cpus) * 10.0).round() / 10.0,
                memory_bytes: proc_.memory(),
                disk_read_bytes: disk.read_bytes,
                disk_written_bytes: disk.written_bytes,
                status: format!("{:?}", proc_.status()),
                exe_path: proc_
                    .exe()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default(),
                ports: pid_ports.remove(&pid_u32).unwrap_or_default(),
            }
        })
        .collect();

    processes.sort_by(|a, b| {
        b.memory_bytes
            .cmp(&a.memory_bytes)
            .then_with(|| b.cpu_usage.total_cmp(&a.cpu_usage))
    });

    let process_count = processes.len();

    Ok(SystemSnapshot {
        host_name: System::host_name().unwrap_or_else(|| "Windows-11".into()),
        os_version: System::long_os_version().unwrap_or_else(|| "Windows 11".into()),
        cpu_brand,
        cpu_global: (cpu_global * 10.0).round() / 10.0,
        cpu_cores: cpu_cores.into_iter().map(|v| (v * 10.0).round() / 10.0).collect(),
        cpu_freq_mhz,
        mem_total,
        mem_used,
        mem_available,
        swap_total,
        swap_used,
        net_rx_kbs: (net_rx_kbs * 10.0).round() / 10.0,
        net_tx_kbs: (net_tx_kbs * 10.0).round() / 10.0,
        uptime_secs: System::uptime(),
        process_count,
        processes,
        ports,
        history: inner.history.iter().cloned().collect(),
    })
}

pub fn get_mini_telemetry(state: &MonitorState, active_window: String) -> Result<MiniTelemetry, String> {
    let mut inner = state.0.lock().map_err(|_| "Monitor lock poisoned")?;
    let elapsed_s = inner.last_tick.elapsed().as_secs_f64().max(0.2);
    inner.last_tick = Instant::now();

    inner.sys.refresh_cpu_all();
    inner.sys.refresh_memory();
    inner.networks.refresh(true);

    let cpu = (inner.sys.global_cpu_usage() * 10.0).round() / 10.0;
    let mem_total = inner.sys.total_memory();
    let mem_used = inner.sys.used_memory();
    let mem_pct = if mem_total > 0 {
        ((mem_used as f64 / mem_total as f64) * 1000.0).round() as f32 / 10.0
    } else {
        0.0
    };
    let mut rx = 0u64;
    let mut tx = 0u64;
    for (_, data) in inner.networks.list() {
        rx = rx.saturating_add(data.received());
        tx = tx.saturating_add(data.transmitted());
    }

    Ok(MiniTelemetry {
        cpu_percent: cpu,
        mem_used_gb: ((mem_used as f64 / 1_073_741_824.0) * 10.0).round() / 10.0,
        mem_total_gb: ((mem_total as f64 / 1_073_741_824.0) * 10.0).round() / 10.0,
        mem_percent: mem_pct,
        net_rx_kbs: ((rx as f64 / 1024.0) / elapsed_s * 10.0).round() / 10.0,
        net_tx_kbs: ((tx as f64 / 1024.0) / elapsed_s * 10.0).round() / 10.0,
        active_window,
    })
}

pub fn kill_process_by_pid(state: &MonitorState, pid: u32) -> Result<bool, String> {
    let mut inner = state.0.lock().map_err(|_| "Monitor lock poisoned")?;
    inner.sys.refresh_processes(ProcessesToUpdate::Some(&[Pid::from_u32(pid)]), true);
    if let Some(proc_) = inner.sys.process(Pid::from_u32(pid)) {
        if proc_.kill() {
            return Ok(true);
        }
        return Err(format!("Không đủ quyền kết thúc tiến trình PID {}", pid));
    }
    Err(format!("Tiến trình PID {} không còn chạy", pid))
}

#[cfg(windows)]
pub fn set_process_priority_win(pid: u32, level: String) -> Result<(), String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, SetPriorityClass, ABOVE_NORMAL_PRIORITY_CLASS, BELOW_NORMAL_PRIORITY_CLASS,
        HIGH_PRIORITY_CLASS, IDLE_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS, PROCESS_SET_INFORMATION,
    };

    let class = match level.as_str() {
        "idle" => IDLE_PRIORITY_CLASS,
        "below_normal" => BELOW_NORMAL_PRIORITY_CLASS,
        "normal" => NORMAL_PRIORITY_CLASS,
        "above_normal" => ABOVE_NORMAL_PRIORITY_CLASS,
        "high" => HIGH_PRIORITY_CLASS,
        _ => return Err("Mức ưu tiên không hợp lệ".into()),
    };

    unsafe {
        let handle = OpenProcess(PROCESS_SET_INFORMATION, false, pid)
            .map_err(|e| format!("Không thể mở tiến trình PID {} (cần quyền cao hơn): {}", pid, e))?;
        let res = SetPriorityClass(handle, class);
        let _ = CloseHandle(handle);
        res.map_err(|e| format!("Đổi độ ưu tiên thất bại: {}", e))?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn set_process_priority_win(_pid: u32, _level: String) -> Result<(), String> {
    Err("Chỉ hỗ trợ trên Windows".into())
}
