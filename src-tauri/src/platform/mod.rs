use crate::models::{ActionOutcome, PlatformCapabilities};

#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "windows")]
pub mod windows;

#[derive(Debug, Clone)]
pub struct RawProcess {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    pub exe: String,
    pub cmd: String,
    pub cpu_pct: f32,
    pub memory_bytes: u64,
    pub disk_bytes_per_sec: u64,
    pub run_time_secs: u64,
    pub is_protected: bool,
}

#[derive(Debug, Clone)]
pub struct RawSystemSample {
    pub timestamp_ms: i64,
    pub cpu_total_pct: f32,
    pub gpu_est_pct: f32,
    pub temp_c: Option<f32>,
    pub watts_est: f32,
    pub memory_used_bytes: u64,
    pub memory_total_bytes: u64,
    pub swap_used_bytes: u64,
    pub disk_io_bytes_per_sec: u64,
    pub processes: Vec<RawProcess>,
    pub capabilities: PlatformCapabilities,
}

pub fn collect_raw_sample(sys: &sysinfo::System, components: &sysinfo::Components) -> RawSystemSample {
    #[cfg(target_os = "macos")]
    {
        macos::collect_raw_sample(sys, components)
    }
    #[cfg(target_os = "windows")]
    {
        windows::collect_raw_sample(sys, components)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = components;
        RawSystemSample {
            timestamp_ms: chrono::Utc::now().timestamp_millis(),
            cpu_total_pct: sys.global_cpu_usage(),
            gpu_est_pct: sys.global_cpu_usage() * 0.4,
            temp_c: None,
            watts_est: 10.0,
            memory_used_bytes: sys.used_memory(),
            memory_total_bytes: sys.total_memory().max(1),
            swap_used_bytes: sys.used_swap(),
            disk_io_bytes_per_sec: 0,
            processes: vec![],
            capabilities: PlatformCapabilities {
                os: std::env::consts::OS.into(),
                arch: std::env::consts::ARCH.into(),
                supports_pause_signal: true,
                temp_source: "Load model".into(),
                has_battery: false,
            },
        }
    }
}

pub fn refresh_sys(
    sys: &mut sysinfo::System,
    disks: &mut sysinfo::Disks,
    components: &mut sysinfo::Components,
) {
    #[cfg(target_os = "macos")]
    macos::refresh_sys(sys, disks, components);
    #[cfg(target_os = "windows")]
    windows::refresh_sys(sys, disks, components);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (disks, components);
        sys.refresh_all();
    }
}

pub fn pause_process(pid: u32) -> ActionOutcome {
    #[cfg(target_os = "macos")]
    return macos::pause_pid(pid);
    #[cfg(target_os = "windows")]
    return windows::pause_pid(pid);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = pid;
        ActionOutcome { ok: false, message: "Unsupported platform".into() }
    }
}

pub fn resume_process(pid: u32) -> ActionOutcome {
    #[cfg(target_os = "macos")]
    return macos::resume_pid(pid);
    #[cfg(target_os = "windows")]
    return windows::resume_pid(pid);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = pid;
        ActionOutcome { ok: false, message: "Unsupported platform".into() }
    }
}

pub fn terminate_process(pid: u32, force: bool) -> ActionOutcome {
    #[cfg(target_os = "macos")]
    return macos::terminate_pid(pid, force);
    #[cfg(target_os = "windows")]
    return windows::terminate_pid(pid, force);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = (pid, force);
        ActionOutcome { ok: false, message: "Unsupported platform".into() }
    }
}

#[cfg(target_os = "macos")]
pub fn configure_macos_popover(win: &tauri::WebviewWindow) {
    let _ = win.set_visible_on_all_workspaces(true);
    if let Ok(ptr) = win.ns_window() {
        macos::configure_popover_window(ptr);
    }
}

#[cfg(not(target_os = "macos"))]
pub fn configure_macos_popover(_win: &tauri::WebviewWindow) {}

#[cfg(target_os = "macos")]
pub fn activate_macos_app() {
    macos::activate_app();
}

#[cfg(not(target_os = "macos"))]
pub fn activate_macos_app() {}

#[cfg(target_os = "macos")]
pub fn move_macos_window_to_active_screen(win: &tauri::WebviewWindow, anchor_x: f64, anchor_y: f64) {
    let win_clone = win.clone();
    let _ = win.run_on_main_thread(move || {
        if let Ok(ptr) = win_clone.ns_window() {
            macos::center_window_on_screen_if_offscreen(ptr, anchor_x, anchor_y);
        }
    });
}

#[cfg(not(target_os = "macos"))]
pub fn move_macos_window_to_active_screen(_win: &tauri::WebviewWindow, _anchor_x: f64, _anchor_y: f64) {}

#[cfg(target_os = "macos")]
pub fn invalidate_macos_popover_shadow(win: &tauri::WebviewWindow) {
    if let Ok(ptr) = win.ns_window() {
        macos::invalidate_popover_shadow(ptr);
    }
}

#[cfg(not(target_os = "macos"))]
pub fn invalidate_macos_popover_shadow(_win: &tauri::WebviewWindow) {}

#[cfg(target_os = "macos")]
pub fn current_macos_mouse_cocoa() -> (f64, f64) {
    macos::current_mouse_cocoa()
}

#[cfg(not(target_os = "macos"))]
pub fn current_macos_mouse_cocoa() -> (f64, f64) {
    (0.0, 0.0)
}

#[cfg(target_os = "macos")]
pub fn anchor_macos_popover_for_click(win: &tauri::WebviewWindow) -> (f64, f64, f64, f64) {
    if let Ok(ptr) = win.ns_window() {
        if let Some(snap) = macos::anchor_popover_for_click(ptr) {
            return (snap.left_x, snap.top_y, snap.anchor_center_x, snap.anchor_center_y);
        }
    }
    (100.0, 30.0, 280.0, 0.0)
}

#[cfg(not(target_os = "macos"))]
pub fn anchor_macos_popover_for_click(_win: &tauri::WebviewWindow) -> (f64, f64, f64, f64) {
    (100.0, 30.0, 280.0, 0.0)
}

#[cfg(target_os = "macos")]
pub fn apply_macos_popover_top_left(win: &tauri::WebviewWindow, left_x: f64, top_y: f64) {
    let win_clone = win.clone();
    let _ = win.run_on_main_thread(move || {
        if let Ok(ptr) = win_clone.ns_window() {
            macos::set_popover_top_left(ptr, left_x, top_y);
        }
    });
}

#[cfg(not(target_os = "macos"))]
pub fn apply_macos_popover_top_left(_win: &tauri::WebviewWindow, _left_x: f64, _top_y: f64) {}

pub fn reveal_app_path(path: &str) -> ActionOutcome {
    #[cfg(target_os = "macos")]
    return macos::reveal_path(path);
    #[cfg(target_os = "windows")]
    return windows::reveal_path(path);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        ActionOutcome {
            ok: false,
            message: "Unsupported platform".into(),
        }
    }
}
