use crate::models::{ActionOutcome, PlatformCapabilities};
use crate::platform::{RawProcess, RawSystemSample};
use chrono::Utc;
use sysinfo::{Components, Disks, Pid, ProcessRefreshKind, ProcessesToUpdate, System};

#[cfg(windows)]
use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
#[cfg(windows)]
use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

const PROTECTED_NAMES: &[&str] = &[
    "System",
    "System Idle Process",
    "Registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "svchost.exe",
    "dwm.exe",
    "explorer.exe",
    "fontdrvhost.exe",
    "Clime",
    "clime",
];

pub fn collect_raw_sample(sys: &System, components: &Components) -> RawSystemSample {
    let mut mem_load_pct: u8 = 0;
    let mut total_mem = sys.total_memory().max(1);
    let mut used_mem = sys.used_memory();
    let mut has_battery = false;

    #[cfg(windows)]
    unsafe {
        let mut mem_status: MEMORYSTATUSEX = std::mem::zeroed();
        mem_status.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        if GlobalMemoryStatusEx(&mut mem_status) != 0 {
            mem_load_pct = mem_status.dwMemoryLoad.clamp(0, 100) as u8;
            total_mem = mem_status.ullTotalPhys.max(1);
        }

        let mut power_status: SYSTEM_POWER_STATUS = std::mem::zeroed();
        if GetSystemPowerStatus(&mut power_status) != 0 {
            has_battery = power_status.BatteryFlag != 128 && power_status.BatteryFlag != 255;
        }
    }

    if mem_load_pct == 0 {
        mem_load_pct = ((used_mem as f64 / total_mem as f64) * 100.0).round().clamp(0.0, 100.0) as u8;
    }
    if used_mem == 0 {
        used_mem = (total_mem as f64 * (mem_load_pct as f64 / 100.0)) as u64;
    }

    let swap_used = sys.used_swap();
    let cpu_total = sys.global_cpu_usage().clamp(0.0, 100.0);

    let mut max_temp: Option<f32> = None;
    for comp in components.list() {
        if let Some(t) = comp.temperature() {
            if t > 5.0 && t < 125.0 {
                max_temp = Some(max_temp.map_or(t, |cur| cur.max(t)));
            }
        }
    }

    let mut proc_map = Vec::with_capacity(sys.processes().len());
    let mut total_disk_io: u64 = 0;

    for (pid, p) in sys.processes() {
        let du = p.disk_usage();
        let io_bps = du.read_bytes.saturating_add(du.written_bytes);
        total_disk_io = total_disk_io.saturating_add(io_bps);
        let name = p.name().to_string_lossy().to_string();
        let exe = p
            .exe()
            .map(|e| e.to_string_lossy().to_string())
            .unwrap_or_default();
        let cmd_parts: Vec<String> = p
            .cmd()
            .iter()
            .map(|s| s.to_string_lossy().to_string())
            .collect();
        let cmd = if cmd_parts.is_empty() {
            name.clone()
        } else {
            cmd_parts.join(" ")
        };
        let pid_u32 = pid.as_u32();
        let ppid_u32 = p.parent().map(Pid::as_u32).unwrap_or(0);
        let is_protected = pid_u32 <= 4
            || pid_u32 == std::process::id()
            || PROTECTED_NAMES.iter().any(|n| n.eq_ignore_ascii_case(&name));

        proc_map.push(RawProcess {
            pid: pid_u32,
            ppid: ppid_u32,
            name,
            exe,
            cmd,
            cpu_pct: p.cpu_usage(),
            memory_bytes: p.memory(),
            disk_bytes_per_sec: io_bps,
            run_time_secs: p.run_time(),
            is_protected,
        });
    }

    let watts_est = ((8.0 + (cpu_total / 100.0) * 35.0) * 10.0).round() / 10.0;

    RawSystemSample {
        timestamp_ms: Utc::now().timestamp_millis(),
        cpu_total_pct: cpu_total,
        gpu_est_pct: (cpu_total * 0.42).min(100.0),
        temp_c: max_temp,
        watts_est,
        memory_used_bytes: used_mem,
        memory_total_bytes: total_mem,
        swap_used_bytes: swap_used,
        disk_io_bytes_per_sec: total_disk_io,
        processes: proc_map,
        capabilities: PlatformCapabilities {
            os: "windows".into(),
            arch: std::env::consts::ARCH.into(),
            supports_pause_signal: false,
            temp_source: if max_temp.is_some() {
                "Windows Thermal Zone".into()
            } else {
                "Thermal Load Model (user-mode)".into()
            },
            has_battery,
        },
    }
}

pub fn pause_pid(_pid: u32) -> ActionOutcome {
    ActionOutcome {
        ok: false,
        message: "Windows 不支持 POSIX SIGSTOP 暂停，请在详情视图选择结束目标子进程".into(),
    }
}

pub fn resume_pid(_pid: u32) -> ActionOutcome {
    ActionOutcome {
        ok: false,
        message: "Windows 无 SIGCONT 信号".into(),
    }
}

pub fn terminate_pid(pid: u32, _force: bool) -> ActionOutcome {
    if pid <= 4 || pid == std::process::id() {
        return ActionOutcome {
            ok: false,
            message: "受保护的 Windows 核心进程禁止终止".into(),
        };
    }
    let sys = System::new_all();
    if let Some(proc_) = sys.process(Pid::from_u32(pid)) {
        let ok = proc_.kill();
        ActionOutcome {
            ok,
            message: if ok {
                format!("已结束目标进程 (PID {})", pid)
            } else {
                format!("无法结束进程 (PID {})，请检查是否需要管理员权限", pid)
            },
        }
    } else {
        ActionOutcome {
            ok: false,
            message: format!("未找到 PID {}", pid),
        }
    }
}

pub fn reveal_path(path: &str) -> ActionOutcome {
    let trimmed = path.trim();
    if trimmed.is_empty() || !std::path::Path::new(trimmed).exists() {
        return ActionOutcome {
            ok: false,
            message: "Executable path not found".into(),
        };
    }
    let ok = std::process::Command::new("explorer")
        .arg(format!("/select,{trimmed}"))
        .spawn()
        .is_ok();
    ActionOutcome {
        ok,
        message: if ok {
            format!("Revealed in File Explorer: {trimmed}")
        } else {
            "Failed to open Explorer".into()
        },
    }
}

pub fn refresh_sys(sys: &mut System, disks: &mut Disks, components: &mut Components) {
    sys.refresh_memory();
    sys.refresh_cpu_usage();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::everything(),
    );
    disks.refresh(true);
    components.refresh(true);
}
