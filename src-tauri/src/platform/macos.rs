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
    "ControlCenter",
    "coreaudiod",
    "mds",
    "mds_stores",
    "accountsd",
    "trustd",
    "securityd",
    "cfprefsd",
    "distnoted",
    "lsd",
    "opendirectoryd",
    "coreduetd",
    "spotlightknowledged",
    "runningboardd",
    "dasd",
    "nsurlsessiond",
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
        let my_uid = unsafe { libc::geteuid() };
        let is_root_owned = p
            .user_id()
            .map(|uid| uid.to_string().parse::<u32>().ok().map(|u| u != my_uid && u == 0).unwrap_or(false))
            .unwrap_or(false);
        let is_protected = pid_u32 <= 1
            || pid_u32 == std::process::id()
            || is_root_owned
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

pub fn reveal_path(path: &str) -> ActionOutcome {
    let trimmed = path.trim();
    if trimmed.is_empty() || !std::path::Path::new(trimmed).exists() {
        return ActionOutcome {
            ok: false,
            message: "未找到该应用的可定位本地路径".into(),
        };
    }
    let ok = std::process::Command::new("open")
        .arg("-R")
        .arg(trimmed)
        .spawn()
        .is_ok();
    ActionOutcome {
        ok,
        message: if ok {
            format!("已在访达中定位「{trimmed}」")
        } else {
            "打开访达失败".into()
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

// =========================================================================
// Native AppKit NSPanel Configuration for Multi-Space, Full-Screen & Rounded Popover
// =========================================================================

#[link(name = "objc", kind = "dylib")]
#[link(name = "AppKit", kind = "framework")]
#[link(name = "QuartzCore", kind = "framework")]
#[link(name = "CoreGraphics", kind = "framework")]
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn objc_getClass(name: *const libc::c_char) -> *mut libc::c_void;
    fn sel_registerName(name: *const libc::c_char) -> *const libc::c_void;
    fn objc_allocateClassPair(
        superclass: *mut libc::c_void,
        name: *const libc::c_char,
        extra_bytes: usize,
    ) -> *mut libc::c_void;
    fn objc_registerClassPair(cls: *mut libc::c_void);
    fn class_addMethod(
        cls: *mut libc::c_void,
        name: *const libc::c_void,
        imp: *const libc::c_void,
        types: *const libc::c_char,
    ) -> bool;
    fn class_getInstanceSize(cls: *mut libc::c_void) -> usize;
    fn object_setClass(obj: *mut libc::c_void, cls: *mut libc::c_void) -> *mut libc::c_void;
    fn CFArrayGetCount(arr: *const libc::c_void) -> isize;
    fn CFArrayGetValueAtIndex(arr: *const libc::c_void, idx: isize) -> *const libc::c_void;
    fn CFDictionaryGetValue(dict: *const libc::c_void, key: *const libc::c_void) -> *const libc::c_void;
    fn CFNumberGetValue(num: *const libc::c_void, the_type: isize, value_ptr: *mut libc::c_void) -> bool;
    fn CGRectMakeWithDictionaryRepresentation(
        dict: *const libc::c_void,
        rect: *mut CocoaRect,
    ) -> bool;
    fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> *const libc::c_void;
}

#[allow(clashing_extern_declarations)]
extern "C" {
    fn objc_msgSend();
}

extern "C" fn panel_yes_imp(_self: *mut libc::c_void, _cmd: *const libc::c_void) -> bool {
    true
}

extern "C" fn panel_no_imp(_self: *mut libc::c_void, _cmd: *const libc::c_void) -> bool {
    false
}

/// Safely upgrade a freshly created borderless popover `NSWindow` into a true `NSPanel`
/// (`ClimePopoverPanel`) with `canBecomeKeyWindow = YES` so macOS WindowServer allows it
/// to float over ANY Space — including full-screen apps like Feishu, Chrome, or Terminal.
unsafe fn ensure_panel_class(ns_window: *mut libc::c_void) {
    let ns_window_cls = objc_getClass(b"NSWindow\0".as_ptr().cast());
    let ns_panel_cls = objc_getClass(b"NSPanel\0".as_ptr().cast());
    if ns_window_cls.is_null() || ns_panel_cls.is_null() {
        return;
    }
    // Safety invariant: NSPanel must have identical ivar storage size to NSWindow
    if class_getInstanceSize(ns_window_cls) != class_getInstanceSize(ns_panel_cls) {
        return;
    }

    let cls = objc_allocateClassPair(ns_panel_cls, b"ClimePopoverPanel\0".as_ptr().cast(), 0);
    if !cls.is_null() {
        let sel_key = sel_registerName(b"canBecomeKeyWindow\0".as_ptr().cast());
        let sel_main = sel_registerName(b"canBecomeMainWindow\0".as_ptr().cast());
        let yes_fn: extern "C" fn(*mut libc::c_void, *const libc::c_void) -> bool = panel_yes_imp;
        let no_fn: extern "C" fn(*mut libc::c_void, *const libc::c_void) -> bool = panel_no_imp;
        class_addMethod(
            cls,
            sel_key,
            yes_fn as *const libc::c_void,
            b"B@:\0".as_ptr().cast(),
        );
        class_addMethod(
            cls,
            sel_main,
            no_fn as *const libc::c_void,
            b"B@:\0".as_ptr().cast(),
        );
        objc_registerClassPair(cls);
        object_setClass(ns_window, cls);
    }
}

unsafe fn apply_continuous_rounded_corners(view: *mut libc::c_void, radius: f64) {
    if view.is_null() {
        return;
    }
    type MsgBool = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, bool);
    type MsgPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> *mut libc::c_void;
    type MsgSetPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, *mut libc::c_void);

    let send_bool: MsgBool = std::mem::transmute(objc_msgSend as *const ());
    let ret_ptr: MsgPtr = std::mem::transmute(objc_msgSend as *const ());
    let send_ptr: MsgSetPtr = std::mem::transmute(objc_msgSend as *const ());

    let sel_wants = sel_registerName(b"setWantsLayer:\0".as_ptr().cast());
    let sel_layer = sel_registerName(b"layer\0".as_ptr().cast());
    send_bool(view, sel_wants, true);
    let layer = ret_ptr(view, sel_layer);
    if layer.is_null() {
        return;
    }

    type MsgF64 = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, f64);
    let send_f64: MsgF64 = std::mem::transmute(objc_msgSend as *const ());
    let sel_radius = sel_registerName(b"setCornerRadius:\0".as_ptr().cast());
    let sel_masks = sel_registerName(b"setMasksToBounds:\0".as_ptr().cast());
    let sel_curve = sel_registerName(b"setCornerCurve:\0".as_ptr().cast());
    let sel_responds = sel_registerName(b"respondsToSelector:\0".as_ptr().cast());

    send_f64(layer, sel_radius, radius);
    send_bool(layer, sel_masks, true);

    // Apply Apple's continuous squircle curve on macOS 10.15+ (kCACornerCurveContinuous)
    let sel_responds_arg = sel_registerName(b"respondsToSelector:\0".as_ptr().cast());
    let sel_cont_curve = sel_registerName(b"cornerCurve\0".as_ptr().cast());
    if ret_ptr(layer, sel_responds_arg) as usize != 0 {
        if let Some(cf_str) = create_nsstring("continuous") {
            send_ptr(layer, sel_curve, cf_str);
            release_cf(cf_str);
        }
    }
    let _ = (sel_responds, sel_cont_curve);
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFStringCreateWithCString(
        alloc: *const libc::c_void,
        c_str: *const libc::c_char,
        encoding: u32,
    ) -> *mut libc::c_void;
    fn CFRelease(cf: *const libc::c_void);
}

unsafe fn create_nsstring(s: &str) -> Option<*mut libc::c_void> {
    let cstr = std::ffi::CString::new(s).ok()?;
    // kCFStringEncodingUTF8 = 0x08000100
    let ptr = CFStringCreateWithCString(std::ptr::null(), cstr.as_ptr(), 0x0800_0100);
    if ptr.is_null() {
        None
    } else {
        Some(ptr)
    }
}

unsafe fn release_cf(cf: *const libc::c_void) {
    if !cf.is_null() {
        CFRelease(cf);
    }
}

/// Configure the menu-bar `popover` as a true non-activating rounded `NSPanel` so it:
/// 1. Appears cleanly over EVERY macOS Desktop Space and Full-Screen App Space (Feishu/Chrome/etc.)
/// 2. Has true transparent `[NSColor clearColor]` outside 16px continuous squircle corners (zero white square corners!)
/// 3. Never steals app focus or triggers Space switching.
pub fn configure_popover_window(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    // NSWindowStyleMaskBorderless (0) | NSWindowStyleMaskNonactivatingPanel (1<<7) = 128
    const STYLE_MASK: usize = 1 << 7;
    // CanJoinAllSpaces (1<<0) | Stationary (1<<4) | IgnoresCycle (1<<6) | FullScreenAuxiliary (1<<8) = 337
    const COLLECTION_BEHAVIOR: usize = (1 << 0) | (1 << 4) | (1 << 6) | (1 << 8);
    // NSPopUpMenuWindowLevel = 101
    const POPUP_MENU_LEVEL: isize = 101;
    // NSWindowAnimationBehaviorNone = 2
    const ANIMATION_NONE: usize = 2;
    const CORNER_RADIUS: f64 = 16.0;

    unsafe {
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, usize);
        type MsgIsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, isize);
        type MsgBool = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, bool);
        type MsgVoid = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void);
        type MsgRetPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> *mut libc::c_void;
        type MsgSetPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, *mut libc::c_void);

        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());
        let send_isize: MsgIsize = std::mem::transmute(objc_msgSend as *const ());
        let send_bool: MsgBool = std::mem::transmute(objc_msgSend as *const ());
        let send_void: MsgVoid = std::mem::transmute(objc_msgSend as *const ());
        let ret_ptr: MsgRetPtr = std::mem::transmute(objc_msgSend as *const ());
        let send_ptr: MsgSetPtr = std::mem::transmute(objc_msgSend as *const ());

        ensure_panel_class(ns_window);

        let sel_style = sel_registerName(b"setStyleMask:\0".as_ptr().cast());
        let sel_floating = sel_registerName(b"setFloatingPanel:\0".as_ptr().cast());
        let sel_key_needed = sel_registerName(b"setBecomesKeyOnlyIfNeeded:\0".as_ptr().cast());
        let sel_behavior = sel_registerName(b"setCollectionBehavior:\0".as_ptr().cast());
        let sel_level = sel_registerName(b"setLevel:\0".as_ptr().cast());
        let sel_anim = sel_registerName(b"setAnimationBehavior:\0".as_ptr().cast());
        let sel_hides = sel_registerName(b"setHidesOnDeactivate:\0".as_ptr().cast());
        let sel_can_hide = sel_registerName(b"setCanHide:\0".as_ptr().cast());
        let sel_opaque = sel_registerName(b"setOpaque:\0".as_ptr().cast());
        let sel_bg = sel_registerName(b"setBackgroundColor:\0".as_ptr().cast());
        let sel_shadow = sel_registerName(b"setHasShadow:\0".as_ptr().cast());
        let sel_inval_shadow = sel_registerName(b"invalidateShadow\0".as_ptr().cast());
        let sel_content_view = sel_registerName(b"contentView\0".as_ptr().cast());
        let sel_subviews = sel_registerName(b"subviews\0".as_ptr().cast());
        let sel_count = sel_registerName(b"count\0".as_ptr().cast());
        let sel_obj_at = sel_registerName(b"objectAtIndex:\0".as_ptr().cast());

        send_usize(ns_window, sel_style, STYLE_MASK);
        send_bool(ns_window, sel_floating, true);
        send_bool(ns_window, sel_key_needed, false);
        send_usize(ns_window, sel_behavior, COLLECTION_BEHAVIOR);
        send_isize(ns_window, sel_level, POPUP_MENU_LEVEL);
        send_usize(ns_window, sel_anim, ANIMATION_NONE);
        send_bool(ns_window, sel_hides, false);
        send_bool(ns_window, sel_can_hide, false);
        send_bool(ns_window, sel_opaque, false);

        // IMPORTANT: Use `[NSColor clearColor]`, NEVER `nil`, so corners outside the 16px radius stay 100% transparent!
        let ns_color_cls = objc_getClass(b"NSColor\0".as_ptr().cast());
        if !ns_color_cls.is_null() {
            let sel_clear = sel_registerName(b"clearColor\0".as_ptr().cast());
            let clear_color = ret_ptr(ns_color_cls, sel_clear);
            if !clear_color.is_null() {
                send_ptr(ns_window, sel_bg, clear_color);
            }
        }

        // Clip contentView AND WKWebView subviews cleanly to continuous 16px squircle corners
        let content_view = ret_ptr(ns_window, sel_content_view);
        if !content_view.is_null() {
            apply_continuous_rounded_corners(content_view, CORNER_RADIUS);
            let subs = ret_ptr(content_view, sel_subviews);
            if !subs.is_null() {
                let count = ret_ptr(subs, sel_count) as usize;
                let send_usize_ret: MsgRetUsizePtr = std::mem::transmute(objc_msgSend as *const ());
                for i in 0..count.min(16) {
                    let child = send_usize_ret(subs, sel_obj_at, i);
                    apply_continuous_rounded_corners(child, CORNER_RADIUS);
                }
            }
        }

        send_bool(ns_window, sel_shadow, false);
        send_bool(ns_window, sel_shadow, true);
        send_void(ns_window, sel_inval_shadow);
    }
}

#[allow(non_camel_case_types, clashing_extern_declarations)]
type MsgRetUsizePtr = unsafe extern "C" fn(
    *mut libc::c_void,
    *const libc::c_void,
    usize,
) -> *mut libc::c_void;

pub fn invalidate_popover_shadow(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    unsafe {
        type MsgVoid = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void);
        let sel_inval_shadow = sel_registerName(b"invalidateShadow\0".as_ptr().cast());
        let send_void: MsgVoid = std::mem::transmute(objc_msgSend as *const ());
        send_void(ns_window, sel_inval_shadow);
    }
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct CocoaPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct CocoaSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
struct CocoaRect {
    origin: CocoaPoint,
    size: CocoaSize,
}

fn cf_dict_str(dict: *const libc::c_void, key: &str) -> Option<*const libc::c_void> {
    let cf_key = unsafe { create_nsstring(key)? };
    let val = unsafe { CFDictionaryGetValue(dict, cf_key) };
    unsafe { release_cf(cf_key) };
    if val.is_null() { None } else { Some(val) }
}

#[derive(Debug, Clone, Copy)]
pub struct CocoaAnchorSnapshot {
    pub left_x: f64,
    pub top_y: f64,
    pub anchor_center_x: f64,
    pub anchor_center_y: f64,
}

/// Pure helper converting a Cocoa screen rect (bottom-left origin, +Y up) into its unique
/// CoreGraphics top-down display rect (`+Y` down, primary screen top = 0).
/// Guarantees unambiguous 1-to-1 matching even on vertically stacked or L-shaped identical monitors.
fn cocoa_screen_to_cg_rect(frame: CocoaRect, primary_top_y: f64) -> CocoaRect {
    CocoaRect {
        origin: CocoaPoint {
            x: frame.origin.x,
            y: primary_top_y - (frame.origin.y + frame.size.height),
        },
        size: frame.size,
    }
}

/// Pure geometry helper computing the clamped Cocoa popover frame (`NSRect`) inside a target screen,
/// respecting: exact icon center X, exact Menu Bar height, Left/Right Dock insets, and small-screen height limits.
/// Note: macOS Cocoa coordinates have +Y pointing UP, so placing the popover BELOW the menu bar subtracts Y.
fn compute_cocoa_popover_frame(
    icon_center_x: f64,
    icon_bottom_y: Option<f64>,
    win_w: f64,
    win_h: f64,
    screen_frame: CocoaRect,
    screen_visible: CocoaRect,
    menubar_h: f64,
) -> CocoaRect {
    let min_x = screen_visible.origin.x.max(screen_frame.origin.x) + 8.0;
    let vis_right = (screen_visible.origin.x + screen_visible.size.width)
        .min(screen_frame.origin.x + screen_frame.size.width);
    let max_x = (vis_right - win_w - 8.0).max(min_x);
    let left_x = (icon_center_x - win_w / 2.0).clamp(min_x, max_x);

    // In Cocoa (+Y up), menu bar occupies [screen_top_y - menubar_h .. screen_top_y].
    // Place popover top edge cleanly 4pt BELOW the menu bar bottom (and never above the icon's bottom).
    let screen_top_y = screen_frame.origin.y + screen_frame.size.height;
    let bar_bottom_y = screen_top_y - menubar_h;
    let effective_ceiling = match icon_bottom_y {
        Some(b) if b <= bar_bottom_y && b >= bar_bottom_y - 24.0 => b,
        _ => bar_bottom_y,
    };
    let top_y = effective_ceiling - 4.0;

    // Clamp window height so it never overflows the bottom of short external displays
    let max_h = (screen_frame.size.height - menubar_h - 16.0).max(240.0);
    let clamped_h = win_h.clamp(240.0, max_h);
    CocoaRect {
        origin: CocoaPoint {
            x: left_x,
            y: top_y - clamped_h,
        },
        size: CocoaSize {
            width: win_w,
            height: clamped_h,
        },
    }
}

unsafe fn msg_send_ns_rect(receiver: *mut libc::c_void, sel: *const libc::c_void) -> CocoaRect {
    type MsgRect = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaRect;
    #[cfg(target_arch = "aarch64")]
    let send_rect: MsgRect = std::mem::transmute(objc_msgSend as *const ());
    #[cfg(target_arch = "x86_64")]
    let send_rect: MsgRect = {
        #[link(name = "objc", kind = "dylib")]
        #[allow(clashing_extern_declarations)]
        extern "C" {
            fn objc_msgSend_stret();
        }
        std::mem::transmute(objc_msgSend_stret as *const ())
    };
    send_rect(receiver, sel)
}

unsafe fn msg_set_ns_rect(receiver: *mut libc::c_void, sel: *const libc::c_void, rect: CocoaRect, display: bool) {
    type MsgSetFrame = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, CocoaRect, bool);
    let send_frame: MsgSetFrame = std::mem::transmute(objc_msgSend as *const ());
    send_frame(receiver, sel, rect, display);
}

/// Measures the exact live macOS Menu Bar height (in Cocoa points) for `target_screen` by matching
/// its unique CoreGraphics display coordinates `(cg_x, cg_y)` against `visibleFrame` and WindowServer's
/// live `kCGWindowLayer == 24` ("Menubar") window. Works for built-in notch, external 1x/2x/4K, and
/// vertically stacked or L-shaped multi-monitor setups.
unsafe fn measure_screen_menubar_height(
    screen: *mut libc::c_void,
    frame: CocoaRect,
    all_screens: *mut libc::c_void,
) -> (f64, CocoaRect) {
    let sel_visible = sel_registerName(b"visibleFrame\0".as_ptr().cast());
    let vis = msg_send_ns_rect(screen, sel_visible);
    let frame_top = frame.origin.y + frame.size.height;
    let vis_top = vis.origin.y + vis.size.height;
    let vis_diff = frame_top - vis_top;
    if (20.0..=60.0).contains(&vis_diff) {
        return (vis_diff, vis);
    }

    let primary_top_y = if !all_screens.is_null() && CFArrayGetCount(all_screens) > 0 {
        let primary = CFArrayGetValueAtIndex(all_screens, 0) as *mut libc::c_void;
        if !primary.is_null() {
            let pf = msg_send_ns_rect(primary, sel_registerName(b"frame\0".as_ptr().cast()));
            pf.origin.y + pf.size.height
        } else {
            frame_top
        }
    } else {
        frame_top
    };
    let target_cg = cocoa_screen_to_cg_rect(frame, primary_top_y);

    // Scan WindowServer's live Menubar window (kCGWindowLayer == 24) matching BOTH cg_x AND cg_y unambiguously.
    let list = CGWindowListCopyWindowInfo(1 << 0, 0);
    if !list.is_null() {
        let count = CFArrayGetCount(list);
        for i in 0..count {
            let info = CFArrayGetValueAtIndex(list, i);
            if info.is_null() {
                continue;
            }
            let layer_ok = cf_dict_str(info, "kCGWindowLayer")
                .map(|num| {
                    let mut layer: i64 = 0;
                    CFNumberGetValue(num, 4, (&mut layer as *mut i64).cast::<libc::c_void>()) && layer == 24
                })
                .unwrap_or(false);
            if !layer_ok {
                continue;
            }
            if let Some(bounds_dict) = cf_dict_str(info, "kCGWindowBounds") {
                let mut rect = CocoaRect::default();
                if CGRectMakeWithDictionaryRepresentation(bounds_dict, &mut rect)
                    && (rect.size.height >= 20.0 && rect.size.height <= 60.0)
                    && (rect.size.width - target_cg.size.width).abs() < 4.0
                    && (rect.origin.x - target_cg.origin.x).abs() < 4.0
                    && (rect.origin.y - target_cg.origin.y).abs() < 4.0
                {
                    release_cf(list);
                    return (rect.size.height, vis);
                }
            }
        }
        release_cf(list);
    }

    // Fall back to primary display's visible menu bar height or 30pt default
    if !all_screens.is_null() && CFArrayGetCount(all_screens) > 0 {
        let primary = CFArrayGetValueAtIndex(all_screens, 0) as *mut libc::c_void;
        if !primary.is_null() && primary != screen {
            let p_frame = msg_send_ns_rect(primary, sel_registerName(b"frame\0".as_ptr().cast()));
            let p_vis = msg_send_ns_rect(primary, sel_visible);
            let p_diff = (p_frame.origin.y + p_frame.size.height) - (p_vis.origin.y + p_vis.size.height);
            if (20.0..=60.0).contains(&p_diff) {
                return (p_diff, vis);
            }
        }
    }
    (30.0, vis)
}

/// Pure AppKit Cocoa positioning for the menu-bar `popover` NSPanel across ANY single- or multi-monitor
/// setup (mixed 1x/2x/3x DPI, negative-X, vertically stacked, L-shaped, Full-Screen Spaces).
/// Prefers `[NSApp currentEvent].window.frame` (the exact `NSStatusBarWindow` of Clime's menu bar icon)
/// and falls back to `[NSEvent mouseLocation]`, clamping safely to the clicked display's bounds & Dock.
pub fn anchor_popover_for_click(ns_window: *mut libc::c_void) -> Option<CocoaAnchorSnapshot> {
    if ns_window.is_null() {
        return None;
    }
    unsafe {
        type MsgPoint = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaPoint;
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> usize;
        type MsgRetPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> *mut libc::c_void;

        let send_point: MsgPoint = std::mem::transmute(objc_msgSend as *const ());
        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());
        let ret_ptr: MsgRetPtr = std::mem::transmute(objc_msgSend as *const ());

        let ns_app_cls = objc_getClass(b"NSApplication\0".as_ptr().cast());
        let ns_event_cls = objc_getClass(b"NSEvent\0".as_ptr().cast());
        let ns_screen_cls = objc_getClass(b"NSScreen\0".as_ptr().cast());

        let sel_shared = sel_registerName(b"sharedApplication\0".as_ptr().cast());
        let sel_cur_ev = sel_registerName(b"currentEvent\0".as_ptr().cast());
        let sel_ev_win = sel_registerName(b"window\0".as_ptr().cast());
        let sel_loc_in_win = sel_registerName(b"locationInWindow\0".as_ptr().cast());
        let sel_mouse = sel_registerName(b"mouseLocation\0".as_ptr().cast());
        let sel_screens = sel_registerName(b"screens\0".as_ptr().cast());
        let sel_frame = sel_registerName(b"frame\0".as_ptr().cast());
        let sel_set_frame = sel_registerName(b"setFrame:display:\0".as_ptr().cast());

        // 1. Try exact NSStatusBarWindow frame from `[NSApp currentEvent]` (immune to mouse drift & keyboard nav!)
        let mut icon_center_x: Option<f64> = None;
        let mut icon_bottom_y: Option<f64> = None;
        let mut ref_point = if !ns_event_cls.is_null() {
            send_point(ns_event_cls, sel_mouse)
        } else {
            CocoaPoint { x: 200.0, y: 200.0 }
        };

        if !ns_app_cls.is_null() {
            let app = ret_ptr(ns_app_cls, sel_shared);
            if !app.is_null() {
                let ev = ret_ptr(app, sel_cur_ev);
                if !ev.is_null() {
                    let ev_win = ret_ptr(ev, sel_ev_win);
                    if !ev_win.is_null() {
                        let wf = msg_send_ns_rect(ev_win, sel_frame);
                        // Confirm this is a compact status-bar window (~18..160pt wide, <= 60pt high)
                        if wf.size.width >= 18.0
                            && wf.size.width <= 200.0
                            && wf.size.height >= 14.0
                            && wf.size.height <= 60.0
                        {
                            icon_center_x = Some(wf.origin.x + wf.size.width / 2.0);
                            icon_bottom_y = Some(wf.origin.y);
                            ref_point = CocoaPoint {
                                x: wf.origin.x + wf.size.width / 2.0,
                                y: wf.origin.y + wf.size.height / 2.0,
                            };
                        } else {
                            let local = send_point(ev, sel_loc_in_win);
                            if local.x > 0.0 || local.y > 0.0 {
                                ref_point = CocoaPoint {
                                    x: wf.origin.x + local.x,
                                    y: wf.origin.y + local.y,
                                };
                            }
                        }
                    }
                }
            }
        }

        let win_frame = msg_send_ns_rect(ns_window, sel_frame);
        let win_w = if win_frame.size.width > 50.0 { win_frame.size.width } else { 360.0 };
        let win_h = if win_frame.size.height > 100.0 { win_frame.size.height } else { 284.0 };

        let screens = if !ns_screen_cls.is_null() {
            send_usize(ns_screen_cls, sel_screens) as *mut libc::c_void
        } else {
            std::ptr::null_mut()
        };

        // 2. Match the exact NSScreen containing `ref_point` (handles left/right/above/below/mixed-DPI displays)
        let mut target_screen: *mut libc::c_void = std::ptr::null_mut();
        let screen_count;
        if !screens.is_null() {
            screen_count = CFArrayGetCount(screens).max(0) as usize;
            for i in 0..screen_count {
                let sc = CFArrayGetValueAtIndex(screens, i as isize) as *mut libc::c_void;
                if sc.is_null() {
                    continue;
                }
                let f = msg_send_ns_rect(sc, sel_frame);
                if ref_point.x >= f.origin.x
                    && ref_point.x <= f.origin.x + f.size.width
                    && ref_point.y >= f.origin.y
                    && ref_point.y <= f.origin.y + f.size.height
                {
                    target_screen = sc;
                    break;
                }
            }
            if target_screen.is_null() && screen_count > 0 {
                target_screen = CFArrayGetValueAtIndex(screens, 0) as *mut libc::c_void;
            }
        }

        let (final_rect, anchor_cx, anchor_cy) = if !target_screen.is_null() {
            let sf = msg_send_ns_rect(target_screen, sel_frame);
            let (mb_h, sv) = measure_screen_menubar_height(target_screen, sf, screens);
            let cx = icon_center_x.unwrap_or(ref_point.x);
            let rect = compute_cocoa_popover_frame(cx, icon_bottom_y, win_w, win_h, sf, sv, mb_h);
            (rect, cx, sf.origin.y + sf.size.height - mb_h)
        } else {
            let cx = icon_center_x.unwrap_or(ref_point.x);
            let rect = CocoaRect {
                origin: CocoaPoint {
                    x: (cx - win_w / 2.0).max(8.0),
                    y: ref_point.y - win_h - 4.0,
                },
                size: CocoaSize { width: win_w, height: win_h },
            };
            (rect, cx, ref_point.y)
        };

        // Apply full NSRect via `setFrame:display:YES` so cross-monitor mixed-DPI backingScaleFactor updates cleanly
        msg_set_ns_rect(ns_window, sel_set_frame, final_rect, true);

        Some(CocoaAnchorSnapshot {
            left_x: final_rect.origin.x,
            top_y: final_rect.origin.y + final_rect.size.height,
            anchor_center_x: anchor_cx,
            anchor_center_y: anchor_cy,
        })
    }
}

/// Re-positions the Detail Mode (`main`) window onto the active display when summoned from the
/// menu-bar popover on a different monitor (keeps existing size, clamped cleanly into that display).
pub fn center_window_on_screen_if_offscreen(ns_window: *mut libc::c_void, preferred_anchor_x: f64, preferred_anchor_y: f64) {
    if ns_window.is_null() {
        return;
    }
    unsafe {
        type MsgPoint = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaPoint;
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> usize;

        let send_point: MsgPoint = std::mem::transmute(objc_msgSend as *const ());
        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());

        let ns_event_cls = objc_getClass(b"NSEvent\0".as_ptr().cast());
        let ns_screen_cls = objc_getClass(b"NSScreen\0".as_ptr().cast());
        let sel_mouse = sel_registerName(b"mouseLocation\0".as_ptr().cast());
        let sel_screens = sel_registerName(b"screens\0".as_ptr().cast());
        let sel_frame = sel_registerName(b"frame\0".as_ptr().cast());
        let sel_set_frame = sel_registerName(b"setFrame:display:\0".as_ptr().cast());

        let cur_frame = msg_send_ns_rect(ns_window, sel_frame);
        let cur_cx = cur_frame.origin.x + cur_frame.size.width / 2.0;
        let cur_cy = cur_frame.origin.y + cur_frame.size.height / 2.0;

        let target_pt = if !ns_event_cls.is_null() {
            let m = send_point(ns_event_cls, sel_mouse);
            if m.x != 0.0 || m.y != 0.0 { m } else { CocoaPoint { x: preferred_anchor_x, y: preferred_anchor_y } }
        } else {
            CocoaPoint { x: preferred_anchor_x, y: preferred_anchor_y }
        };

        let screens = if !ns_screen_cls.is_null() {
            send_usize(ns_screen_cls, sel_screens) as *mut libc::c_void
        } else {
            std::ptr::null_mut()
        };
        if screens.is_null() {
            return;
        }
        let count = CFArrayGetCount(screens).max(0) as usize;

        // Find screen containing current window center and screen containing active click/cursor
        let mut cur_screen: *mut libc::c_void = std::ptr::null_mut();
        let mut target_screen: *mut libc::c_void = std::ptr::null_mut();
        for i in 0..count {
            let sc = CFArrayGetValueAtIndex(screens, i as isize) as *mut libc::c_void;
            if sc.is_null() {
                continue;
            }
            let f = msg_send_ns_rect(sc, sel_frame);
            let in_cur = cur_cx >= f.origin.x && cur_cx <= f.origin.x + f.size.width
                && cur_cy >= f.origin.y && cur_cy <= f.origin.y + f.size.height;
            let in_target = target_pt.x >= f.origin.x && target_pt.x <= f.origin.x + f.size.width
                && target_pt.y >= f.origin.y && target_pt.y <= f.origin.y + f.size.height;
            if in_cur { cur_screen = sc; }
            if in_target { target_screen = sc; }
        }

        // If the detail window is on a completely missing screen (after unplugging external display)
        // or on a DIFFERENT screen than the one the user just clicked the menu bar on, move it over!
        if cur_screen.is_null() || (cur_screen != target_screen && !target_screen.is_null()) {
            let dst = if !target_screen.is_null() { target_screen } else {
                CFArrayGetValueAtIndex(screens, 0) as *mut libc::c_void
            };
            if !dst.is_null() {
                let sv = msg_send_ns_rect(dst, sel_registerName(b"visibleFrame\0".as_ptr().cast()));
                let w = cur_frame.size.width.clamp(720.0, (sv.size.width - 24.0).max(720.0));
                let h = cur_frame.size.height.clamp(520.0, (sv.size.height - 24.0).max(520.0));
                let x = sv.origin.x + (sv.size.width - w) / 2.0;
                let y = sv.origin.y + (sv.size.height - h) / 2.0;
                msg_set_ns_rect(
                    ns_window,
                    sel_set_frame,
                    CocoaRect {
                        origin: CocoaPoint { x, y },
                        size: CocoaSize { width: w, height: h },
                    },
                    true,
                );
            }
        }
        let _ = cur_frame;
    }
}

/// Returns current `[NSEvent mouseLocation]` in pure Cocoa global points.
pub fn current_mouse_cocoa() -> (f64, f64) {
    unsafe {
        type MsgPoint = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaPoint;
        let send_point: MsgPoint = std::mem::transmute(objc_msgSend as *const ());
        let ns_event_cls = objc_getClass(b"NSEvent\0".as_ptr().cast());
        if !ns_event_cls.is_null() {
            let p = send_point(ns_event_cls, sel_registerName(b"mouseLocation\0".as_ptr().cast()));
            return (p.x, p.y);
        }
        (0.0, 0.0)
    }
}

pub fn set_popover_top_left(ns_window: *mut libc::c_void, left_x: f64, top_y: f64) {
    if ns_window.is_null() {
        return;
    }
    unsafe {
        type MsgSetTopLeft = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, CocoaPoint);
        let send_top_left: MsgSetTopLeft = std::mem::transmute(objc_msgSend as *const ());
        let sel_set_top_left = sel_registerName(b"setFrameTopLeftPoint:\0".as_ptr().cast());
        send_top_left(ns_window, sel_set_top_left, CocoaPoint { x: left_x, y: top_y });
    }
}

#[cfg(test)]
mod multi_monitor_tests {
    use super::*;

    #[test]
    fn anchors_accurately_across_stacked_4k_negative_x_and_side_displays() {
        // Real-world setup: Built-in 1512x982 (notch 33pt) + stacked DELL 4K (-246, 982, 1920x1080, 30pt)
        let builtin_frame = CocoaRect {
            origin: CocoaPoint { x: 0.0, y: 0.0 },
            size: CocoaSize { width: 1512.0, height: 982.0 },
        };
        let builtin_vis = CocoaRect {
            origin: CocoaPoint { x: 0.0, y: 48.0 },
            size: CocoaSize { width: 1512.0, height: 901.0 },
        };
        let dell_frame = CocoaRect {
            origin: CocoaPoint { x: -246.0, y: 982.0 },
            size: CocoaSize { width: 1920.0, height: 1080.0 },
        };

        // Verify unique CG rect matching even for stacked displays
        let dell_cg = cocoa_screen_to_cg_rect(dell_frame, 982.0);
        assert_eq!(dell_cg.origin.x, -246.0);
        assert_eq!(dell_cg.origin.y, -1080.0);

        // Click icon at X=908 on DELL 4K (menu bar height 30pt -> bar bottom in Cocoa = 2062 - 30 = 2032)
        // Popover top edge should sit 4pt BELOW bar bottom -> 2028.0
        let r = compute_cocoa_popover_frame(908.0, Some(2032.0), 360.0, 296.0, dell_frame, dell_frame, 30.0);
        assert!((r.origin.x - 728.0).abs() < 1.0, "should center directly under X=908 on DELL");
        assert!((r.origin.y + r.size.height - 2028.0).abs() < 1.0, "should sit snugly 4pt below DELL 30pt menu bar");

        // Click near far right edge on Built-in (X=1495, notch 33pt -> bar bottom = 949 -> top = 945)
        let r2 = compute_cocoa_popover_frame(1495.0, Some(949.0), 360.0, 296.0, builtin_frame, builtin_vis, 33.0);
        assert!((r2.origin.x - (1512.0 - 360.0 - 8.0)).abs() < 1.0);
        assert!((r2.origin.y + r2.size.height - 945.0).abs() < 1.0);

        // External 1x monitor on LEFT with Left-Dock (64pt Dock inset)
        let left_frame = CocoaRect {
            origin: CocoaPoint { x: -1920.0, y: 0.0 },
            size: CocoaSize { width: 1920.0, height: 1080.0 },
        };
        let left_vis = CocoaRect {
            origin: CocoaPoint { x: -1856.0, y: 0.0 },
            size: CocoaSize { width: 1856.0, height: 1056.0 },
        };
        let r3 = compute_cocoa_popover_frame(-1900.0, None, 360.0, 296.0, left_frame, left_vis, 24.0);
        assert_eq!(r3.origin.x, -1848.0, "should respect left Dock inset + 8pt margin");
        assert!((r3.origin.y + r3.size.height - 1052.0).abs() < 1.0, "should sit 4pt below 24pt menu bar");
    }
}

/// Present the `NSPanel` popover reliably on ANY Space (Desktop 1..N or Full-Screen App Spaces)
/// without bouncing back to Desktop 1 or triggering failed cross-app activation.
pub fn present_popover_window(ns_window: *mut libc::c_void) {
    if ns_window.is_null() {
        return;
    }
    configure_popover_window(ns_window);
    unsafe {
        type MsgPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, *mut libc::c_void);
        type MsgVoid = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void);

        let sel_order_front = sel_registerName(b"orderFrontRegardless\0".as_ptr().cast());
        let sel_make_key = sel_registerName(b"makeKeyAndOrderFront:\0".as_ptr().cast());
        let sel_inval_shadow = sel_registerName(b"invalidateShadow\0".as_ptr().cast());

        let send_void: MsgVoid = std::mem::transmute(objc_msgSend as *const ());
        let send_ptr: MsgPtr = std::mem::transmute(objc_msgSend as *const ());

        send_void(ns_window, sel_order_front);
        send_ptr(ns_window, sel_make_key, std::ptr::null_mut());
        send_void(ns_window, sel_inval_shadow);
    }
}

/// Bring Clime to the foreground as a regular desktop application when opening Detail Mode.
pub fn activate_app() {
    unsafe {
        type MsgRetPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> *mut libc::c_void;
        type MsgBoolPtr = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, bool);
        let ret_ptr: MsgRetPtr = std::mem::transmute(objc_msgSend as *const ());
        let send_bool: MsgBoolPtr = std::mem::transmute(objc_msgSend as *const ());

        let ns_app_cls = objc_getClass(b"NSApplication\0".as_ptr().cast());
        if ns_app_cls.is_null() {
            return;
        }
        let sel_shared = sel_registerName(b"sharedApplication\0".as_ptr().cast());
        let sel_activate = sel_registerName(b"activateIgnoringOtherApps:\0".as_ptr().cast());
        let app = ret_ptr(ns_app_cls, sel_shared);
        if !app.is_null() {
            send_bool(app, sel_activate, true);
        }
    }
}
