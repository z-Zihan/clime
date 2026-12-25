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

/// Measures the exact live macOS Menu Bar height (in Cocoa points) for the given screen.
/// Uses `visibleFrame` when available (e.g. notch display 33pt), and falls back to WindowServer's
/// live `kCGWindowLayer == 24` ("Menubar") window on secondary Displays with Separate Spaces
/// where `visibleFrame` reports the full screen height (e.g. 30pt on external 4K HiDPI monitors).
unsafe fn measure_screen_menubar_height(
    screen: *mut libc::c_void,
    frame: CocoaRect,
    all_screens: *mut libc::c_void,
) -> f64 {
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

    let sel_visible = sel_registerName(b"visibleFrame\0".as_ptr().cast());
    let vis: CocoaRect = send_rect(screen, sel_visible);
    let frame_top = frame.origin.y + frame.size.height;
    let vis_top = vis.origin.y + vis.size.height;
    let vis_diff = frame_top - vis_top;
    if (20.0..=60.0).contains(&vis_diff) {
        return vis_diff;
    }

    // Scan WindowServer's live Menubar window (kCGWindowLayer == 24) matching this screen's bounds.
    // kCGWindowListOptionOnScreenOnly = 1 << 0, kCGNullWindowID = 0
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
                    // kCFNumberSInt64Type = 4
                    CFNumberGetValue(num, 4, (&mut layer as *mut i64).cast::<libc::c_void>()) && layer == 24
                })
                .unwrap_or(false);
            if !layer_ok {
                continue;
            }
            if let Some(bounds_num_dict) = cf_dict_str(info, "kCGWindowBounds") {
                let mut rect = CocoaRect::default();
                // CoreGraphics bounds are top-down; compare width/height & X offset against Cocoa screen frame.
                // On multi-monitor setups, secondary screens can have flipped Y, so match by width & height >= 20
                // and Cocoa horizontal containment (origin.x matches screen.frame.origin.x!).
                if CGRectMakeWithDictionaryRepresentation(bounds_num_dict, &mut rect)
                    && (rect.size.height >= 20.0 && rect.size.height <= 60.0)
                    && (rect.size.width - frame.size.width).abs() < 4.0
                    && (rect.origin.x - frame.origin.x).abs() < 4.0
                {
                    release_cf(list);
                    return rect.size.height;
                }
            }
        }
        release_cf(list);
    }

    // Fall back to primary display's visible menu bar height or 30pt default
    if !all_screens.is_null() && CFArrayGetCount(all_screens) > 0 {
        let primary = CFArrayGetValueAtIndex(all_screens, 0) as *mut libc::c_void;
        if !primary.is_null() && primary != screen {
            let p_frame: CocoaRect = send_rect(primary, sel_registerName(b"frame\0".as_ptr().cast()));
            let p_vis: CocoaRect = send_rect(primary, sel_visible);
            let p_diff = (p_frame.origin.y + p_frame.size.height) - (p_vis.origin.y + p_vis.size.height);
            if (20.0..=60.0).contains(&p_diff) {
                return p_diff;
            }
        }
    }
    30.0
}

/// Pure AppKit Cocoa positioning for the menu-bar `popover` NSPanel.
/// Reads `[NSEvent mouseLocation]` directly in macOS global Cocoa points (zero Retina 2x / negative-X
/// / vertical-stacked multi-monitor coordinate drift!), clamps inside the clicked screen, snaps
/// snugly below that display's exact Menu Bar height, and returns `(left_x, top_y)` in Cocoa points.
pub fn anchor_popover_under_mouse(ns_window: *mut libc::c_void) -> (f64, f64) {
    if ns_window.is_null() {
        return (100.0, 30.0);
    }
    unsafe {
        type MsgPoint = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaPoint;
        type MsgRect = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> CocoaRect;
        type MsgUsize = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void) -> usize;
        type MsgSetTopLeft = unsafe extern "C" fn(*mut libc::c_void, *const libc::c_void, CocoaPoint);

        let send_point: MsgPoint = std::mem::transmute(objc_msgSend as *const ());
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
        let send_usize: MsgUsize = std::mem::transmute(objc_msgSend as *const ());
        let send_top_left: MsgSetTopLeft = std::mem::transmute(objc_msgSend as *const ());

        let ns_event_cls = objc_getClass(b"NSEvent\0".as_ptr().cast());
        let ns_screen_cls = objc_getClass(b"NSScreen\0".as_ptr().cast());
        let sel_mouse = sel_registerName(b"mouseLocation\0".as_ptr().cast());
        let sel_screens = sel_registerName(b"screens\0".as_ptr().cast());
        let sel_frame = sel_registerName(b"frame\0".as_ptr().cast());
        let sel_set_top_left = sel_registerName(b"setFrameTopLeftPoint:\0".as_ptr().cast());

        let mouse = if !ns_event_cls.is_null() {
            send_point(ns_event_cls, sel_mouse)
        } else {
            CocoaPoint { x: 200.0, y: 200.0 }
        };
        let win_frame: CocoaRect = send_rect(ns_window, sel_frame);
        let win_w = if win_frame.size.width > 50.0 { win_frame.size.width } else { 360.0 };

        let screens = if !ns_screen_cls.is_null() {
            send_usize(ns_screen_cls, sel_screens) as *mut libc::c_void
        } else {
            std::ptr::null_mut()
        };

        // Pick the NSScreen whose Cocoa frame contains the clicked mouseLocation (fallback to primary screen)
        let mut target_screen: *mut libc::c_void = std::ptr::null_mut();
        let screen_count;
        if !screens.is_null() {
            screen_count = CFArrayGetCount(screens).max(0) as usize;
            for i in 0..screen_count {
                let sc = CFArrayGetValueAtIndex(screens, i as isize) as *mut libc::c_void;
                if sc.is_null() {
                    continue;
                }
                let f: CocoaRect = send_rect(sc, sel_frame);
                if mouse.x >= f.origin.x
                    && mouse.x <= f.origin.x + f.size.width
                    && mouse.y >= f.origin.y
                    && mouse.y <= f.origin.y + f.size.height
                {
                    target_screen = sc;
                    break;
                }
            }
            if target_screen.is_null() && screen_count > 0 {
                target_screen = CFArrayGetValueAtIndex(screens, 0) as *mut libc::c_void;
            }
        }

        let (left_x, top_y) = if !target_screen.is_null() {
            let sf: CocoaRect = send_rect(target_screen, sel_frame);
            let mb_h = measure_screen_menubar_height(target_screen, sf, screens);
            let min_x = sf.origin.x + 8.0;
            let max_x = (sf.origin.x + sf.size.width - win_w - 8.0).max(min_x);
            let left = (mouse.x - win_w / 2.0).clamp(min_x, max_x);
            let top = sf.origin.y + sf.size.height - mb_h + 4.0;
            (left, top)
        } else {
            ((mouse.x - win_w / 2.0).max(8.0), mouse.y + 4.0)
        };

        let _ = sel_set_top_left;
        send_top_left(ns_window, sel_set_top_left, CocoaPoint { x: left_x, y: top_y });
        (left_x, top_y)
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
