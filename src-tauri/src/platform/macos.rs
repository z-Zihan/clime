use crate::models::{ActionOutcome, PlatformCapabilities};
use crate::platform::{RawProcess, RawSystemSample};
use chrono::Utc;
use std::collections::HashMap;
use sysinfo::{Components, Disks, Pid, ProcessRefreshKind, ProcessesToUpdate, System};

const PROTECTED_NAMES: &[&str] = &[
    "kernel_task",
    "launchd",
    "WindowServer",
    "loginwindow",
    "Finder",
    "Dock",
    "SystemUIServer",
    "coreaudiod",
    "mds",
    "mds_stores",
    "clime",
];

pub fn get_swap_used_bytes() -> u64 {
    // Pure in-process Darwin sysctl("vm.swapusage") — zero subprocess forks
    #[repr(C)]
    struct XswUsage {
        xsu_total: u64,
        xsu_avail: u64,
        xsu_used: u64,
        xsu_pagesize: u32,
        xsu_encrypted: i32,
    }
    let mut swap = XswUsage {
        xsu_total: 0,
        xsu_avail: 0,
        xsu_used: 0,
        xsu_pagesize: 4096,
        xsu_encrypted: 0,
    };
    let mut len = std::mem::size_of::<XswUsage>();
    let mut mib: [libc::c_int; 2] = [libc::CTL_VM, 5]; // VM_SWAPUSAGE = 5 on macOS
    let ok = unsafe {
        libc::sysctl(
            mib.as_mut_ptr(),
            2,
            (&mut swap as *mut XswUsage).cast::<libc::c_void>(),
            &mut len,
            std::ptr::null_mut(),
            0,
        )
    };
    if ok == 0 {
        swap.xsu_used
    } else {
        0
    }
}

pub fn collect_raw_sample(sys: &System, components: &Components) -> RawSystemSample {
    let total_mem = sys.total_memory().max(1);
    let used_mem = sys.used_memory();
    let swap_used = get_swap_used_bytes().max(sys.used_swap());

    let cpus = sys.cpus();
    let cpu_total = sys.global_cpu_usage().clamp(0.0, 100.0);
    let _core_count = cpus.len().max(1);

    // Detect highest thermal sensor exposed without sudo (graceful fallback if unavailable)
    let mut max_temp: Option<f32> = None;
    for comp in components.list() {
        if let Some(t) = comp.temperature() {
            if t > 5.0 && t < 125.0 {
                max_temp = Some(max_temp.map_or(t, |cur| cur.max(t)));
            }
        }
    }

    // Sum disk I/O bytes/sec across processes
    let mut proc_map: HashMap<u32, RawProcess> = HashMap::new();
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
        let is_protected = pid_u32 <= 1
            || pid_u32 == std::process::id()
            || PROTECTED_NAMES.iter().any(|n| n.eq_ignore_ascii_case(&name));

        proc_map.insert(
            pid_u32,
            RawProcess {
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
            },
        );
    }

    RawSystemSample {
        timestamp_ms: Utc::now().timestamp_millis(),
        cpu_total_pct: cpu_total,
        gpu_est_pct: (cpu_total * 0.45).min(100.0),
        temp_c: max_temp,
        watts_est: estimate_watts(cpu_total, total_disk_io),
        memory_used_bytes: used_mem,
        memory_total_bytes: total_mem,
        swap_used_bytes: swap_used,
        disk_io_bytes_per_sec: total_disk_io,
        processes: proc_map.into_values().collect(),
        capabilities: PlatformCapabilities {
            os: "macos".into(),
            arch: std::env::consts::ARCH.into(),
            supports_pause_signal: true,
            temp_source: if max_temp.is_some() {
                "SMC / HID Sensor".into()
            } else {
                "Thermal Load Model (no-root)".into()
            },
            has_battery: true,
        },
    }
}

fn estimate_watts(cpu_pct: f32, io_bps: u64) -> f32 {
    // Apple Silicon idle baseline (~3.5W) + dynamic CPU/GPU + SSD I/O power
    let base = 3.5_f32;
    let cpu_w = (cpu_pct / 100.0) * 18.0;
    let io_w = (io_bps as f32 / (250.0 * 1024.0 * 1024.0)) * 2.5;
    ((base + cpu_w + io_w) * 10.0).round() / 10.0
}

pub fn pause_pid(pid: u32) -> ActionOutcome {
    send_signal(pid, libc::SIGSTOP, "已温和暂停进程 (SIGSTOP)，进度已保留")
}

pub fn resume_pid(pid: u32) -> ActionOutcome {
    send_signal(pid, libc::SIGCONT, "已恢复进程运行 (SIGCONT)")
}

pub fn terminate_pid(pid: u32, force: bool) -> ActionOutcome {
    let sig = if force { libc::SIGKILL } else { libc::SIGTERM };
    send_signal(
        pid,
        sig,
        if force {
            "已强制结束目标进程"
        } else {
            "已发送优雅退出信号"
        },
    )
}

fn send_signal(pid: u32, sig: libc::c_int, ok_msg: &str) -> ActionOutcome {
    if pid <= 1 || pid == std::process::id() {
        return ActionOutcome {
            ok: false,
            message: "受保护的系统或自身进程禁止操作".into(),
        };
    }
    let res = unsafe { libc::kill(pid as libc::pid_t, sig) };
    if res == 0 {
        ActionOutcome {
            ok: true,
            message: ok_msg.into(),
        }
    } else {
        ActionOutcome {
            ok: false,
            message: format!(
                "操作失败 (errno {}): 可能需要权限或进程已退出",
                std::io::Error::last_os_error().raw_os_error().unwrap_or(0)
            ),
        }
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

// =========================================================================
// Native AppKit NSWindow Configuration for Multi-Space & Full-Screen Support
// =========================================================================

#[link(name = "objc", kind = "dylib")]
extern "C" {
    fn sel_registerName(name: *const libc::c_char) -> *const libc::c_void;
}

#[allow(clashing_extern_declarations)]
extern "C" {
    fn objc_msgSend();
}

/// Configure the menu-bar `popover` NSWindow so it opens reliably on EVERY macOS Desktop/Space
/// AND floats cleanly above Full-Screen application Spaces at native popover window level.
pub fn configure_popover_window(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    // Verified against AppKit/NSWindow.h & CoreGraphics/CGWindowLevel.h:
    // CanJoinAllSpaces (1<<0) | Stationary (1<<4) | IgnoresCycle (1<<6) | FullScreenAuxiliary (1<<8) = 337
    const COLLECTION_BEHAVIOR: usize = (1 << 0) | (1 << 4) | (1 << 6) | (1 << 8);
    // NSPopUpMenuWindowLevel = 101 (renders above full-screen & floating windows like Control Center / CC Switch)
    const POPUP_MENU_LEVEL: isize = 101;

    unsafe {
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, usize);
        type MsgIsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, isize);
        type MsgBool = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, bool);
        type MsgPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, *mut libc::c_void);

        let sel_behavior = sel_registerName(b"setCollectionBehavior:\0".as_ptr().cast());
        let sel_level = sel_registerName(b"setLevel:\0".as_ptr().cast());
        let sel_hides = sel_registerName(b"setHidesOnDeactivate:\0".as_ptr().cast());
        let sel_can_hide = sel_registerName(b"setCanHide:\0".as_ptr().cast());
        let sel_shadow = sel_registerName(b"setHasShadow:\0".as_ptr().cast());
        let sel_bg = sel_registerName(b"setBackgroundColor:\0".as_ptr().cast());
        let sel_opaque = sel_registerName(b"setOpaque:\0".as_ptr().cast());

        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());
        let send_isize: MsgIsize = std::mem::transmute(objc_msgSend as *const ());
        let send_bool: MsgBool = std::mem::transmute(objc_msgSend as *const ());
        let send_ptr: MsgPtr = std::mem::transmute(objc_msgSend as *const ());

        send_usize(ns_window, sel_behavior, COLLECTION_BEHAVIOR);
        send_isize(ns_window, sel_level, POPUP_MENU_LEVEL);
        send_bool(ns_window, sel_hides, false);
        send_bool(ns_window, sel_can_hide, false);
        send_bool(ns_window, sel_opaque, false);
        send_ptr(ns_window, sel_bg, std::ptr::null_mut());
        send_bool(ns_window, sel_shadow, false);
        send_bool(ns_window, sel_shadow, true);
    }
}

/// Present the popover NSWindow reliably on the active Space (including Full-Screen app Spaces)
/// without triggering macOS Space switching or failed cross-app activation.
pub fn present_popover_window(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    configure_popover_window(ns_window);
    unsafe {
        type MsgPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, *mut libc::c_void);
        type MsgVoid = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void);

        let sel_make_key = sel_registerName(b"makeKeyAndOrderFront:\0".as_ptr().cast());
        let sel_order_front = sel_registerName(b"orderFrontRegardless\0".as_ptr().cast());

        let send_ptr: MsgPtr = std::mem::transmute(objc_msgSend as *const ());
        let send_void: MsgVoid = std::mem::transmute(objc_msgSend as *const ());

        send_ptr(ns_window, sel_make_key, std::ptr::null_mut());
        send_void(ns_window, sel_order_front);
    }
}

/// Configure the main Detail Cockpit NSWindow so opening it from any Space brings it onto
/// the currently active desktop instead of bouncing the user back to Desktop 1.
pub fn configure_main_window(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    // MoveToActiveSpace (1<<1) | FullScreenAuxiliary (1<<8) = 258
    const COLLECTION_BEHAVIOR: usize = (1 << 1) | (1 << 8);

    unsafe {
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, usize);
        let sel_behavior = sel_registerName(b"setCollectionBehavior:\0".as_ptr().cast());
        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());
        send_usize(ns_window, sel_behavior, COLLECTION_BEHAVIOR);
    }
}
