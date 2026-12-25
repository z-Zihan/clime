pub mod ai;
pub mod engine;
pub mod models;
pub mod platform;
pub mod state;
pub mod storage;

use crate::models::{
    ActionOutcome, AiChatReply, AiDiagnosisResponse, AppLogEntry, AppSettings, LogStats,
    MacroTelemetry, ResourceSnapshot, SaveSettingsInput, SnapshotDiff, SnapshotStats,
};
use crate::platform::{
    activate_macos_app, anchor_macos_popover_for_click, apply_macos_popover_top_left,
    configure_macos_popover, current_macos_mouse_cocoa, invalidate_macos_popover_shadow,
    move_macos_window_to_active_screen,
};
use crate::state::HubState;
use serde::Serialize;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};

struct AppHub(Arc<HubState>);

#[derive(Clone, Copy)]
struct TrayAnchor {
    // On macOS: exact Cocoa `frameTopLeftPoint` `(left_x, top_y)` + clicked show/hide anchor point
    cocoa_top_left: (f64, f64),
    anchor_point: (f64, f64),
    // On Windows/Linux: tray icon rect and click physical pos
    #[allow(dead_code)]
    rect: tauri::Rect,
    #[allow(dead_code)]
    click_pos: tauri::PhysicalPosition<f64>,
}

struct SavedTrayAnchor(Mutex<Option<TrayAnchor>>);
struct LastPopoverHide {
    at: Option<Instant>,
    anchor: Option<(f64, f64)>,
}
struct LastPopoverHideState(Mutex<LastPopoverHide>);
struct LastPopoverOpen(Mutex<Option<Instant>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NavigatePayload {
    tab: String,
    app_id: Option<String>,
}

/// Retina-safe, multi-monitor-clamped positioning that anchors the 428px Read-Only Popover
/// directly beneath the clicked Menu Bar / System Tray icon.
#[cfg(not(target_os = "macos"))]
fn position_popover_under_tray(
    win: &tauri::WebviewWindow,
    icon_rect: tauri::Rect,
    click_pos: tauri::PhysicalPosition<f64>,
) {
    let scale = win.scale_factor().unwrap_or(
        #[cfg(target_os = "macos")]
        2.0,
        #[cfg(not(target_os = "macos"))]
        1.0,
    );

    let click_logical: tauri::LogicalPosition<f64> = click_pos.to_logical(scale);
    let rect_pos_logical: tauri::LogicalPosition<f64> = icon_rect.position.to_logical(scale);
    let rect_size_logical: tauri::LogicalSize<f64> = icon_rect.size.to_logical(scale);

    // Cross-check rect unit against Tauri's guaranteed-physical `click_pos` so Retina 2x never offsets
    let (icon_center_x, icon_bottom_y) =
        if (rect_pos_logical.x + rect_size_logical.width / 2.0 - click_logical.x).abs() < 90.0 {
            (
                rect_pos_logical.x + rect_size_logical.width / 2.0,
                rect_pos_logical.y + rect_size_logical.height,
            )
        } else {
            // `rect.position` was already in logical coordinates on macOS
            let raw_x = match icon_rect.position {
                tauri::Position::Logical(p) => p.x,
                tauri::Position::Physical(p) => p.x as f64,
            };
            let raw_w = match icon_rect.size {
                tauri::Size::Logical(s) => s.width,
                tauri::Size::Physical(s) => s.width as f64,
            };
            let raw_y = match icon_rect.position {
                tauri::Position::Logical(p) => p.y,
                tauri::Position::Physical(p) => p.y as f64,
            };
            let raw_h = match icon_rect.size {
                tauri::Size::Logical(s) => s.height,
                tauri::Size::Physical(s) => s.height as f64,
            };
            (raw_x + raw_w / 2.0, raw_y + raw_h)
        };

    let win_logical: tauri::LogicalSize<f64> = win
        .outer_size()
        .map(|s| s.to_logical(scale))
        .unwrap_or(tauri::LogicalSize::new(360.0, 284.0));

    #[cfg(target_os = "macos")]
    let menubar_height = 24.0_f64;
    #[cfg(not(target_os = "macos"))]
    let menubar_height = 40.0_f64;

    let mut target_x = icon_center_x - win_logical.width / 2.0;
    let mut target_y = icon_bottom_y + 2.0;
    let mut clamped = false;

    if let Ok(monitors) = win.available_monitors() {
        for m in &monitors {
            let m_scale = m.scale_factor();
            let mp: tauri::LogicalPosition<f64> = m.position().to_logical(m_scale);
            let ms: tauri::LogicalSize<f64> = m.size().to_logical(m_scale);
            if click_logical.x >= mp.x
                && click_logical.x <= mp.x + ms.width
                && click_logical.y >= mp.y
                && click_logical.y <= mp.y + ms.height
            {
                target_x = target_x.clamp(mp.x + 8.0, (mp.x + ms.width - win_logical.width - 8.0).max(mp.x + 8.0));
                // Anchor right beneath the macOS menu bar (or Windows taskbar)
                target_y = target_y.max(mp.y + menubar_height);
                clamped = true;
                break;
            }
        }
    }

    if !clamped {
        target_y = target_y.max(menubar_height);
    }

    let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(
        target_x, target_y,
    )));
}

fn hide_popover_and_focus_main(app: &tauri::AppHandle, tab: Option<String>, app_id: Option<String>) {
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    // Switch macOS to Regular desktop app policy so Detail Mode shows in Dock, Cmd+Tab,
    // and behaves 100% like a native resizable desktop application (not a menu-bar popup).
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);

    if let Some(win) = app.get_webview_window("main") {
        let target_tab = tab.unwrap_or_else(|| "macro".into());
        if let Some(hub) = app.try_state::<AppHub>() {
            hub.0.log_event(
                "action",
                "tray",
                format!(
                    "Opened Detail window (tab={}, app={})",
                    target_tab,
                    app_id.as_deref().unwrap_or("-")
                ),
                None,
            );
            let _ = app.emit("logs-updated", ());
        }
        let _ = win.emit(
            "navigate-target",
            NavigatePayload {
                tab: target_tab,
                app_id,
            },
        );
        let _ = win.unminimize();
        let was_visible = win.is_visible().unwrap_or(false);
        let _ = win.show();
        let _ = win.set_focus();
        // On multi-monitor macOS setups: if Detail Mode was hidden on another display, move it
        // onto the monitor where the user just clicked Clime's menu bar icon.
        #[cfg(target_os = "macos")]
        if !was_visible {
            let (ax, ay) = app
                .try_state::<SavedTrayAnchor>()
                .and_then(|st| st.0.lock().unwrap().map(|a| a.anchor_point))
                .unwrap_or((200.0, 200.0));
            move_macos_window_to_active_screen(&win, ax, ay);
        }
        activate_macos_app();
    }
}

#[tauri::command]
fn get_live_telemetry(hub: State<'_, AppHub>) -> MacroTelemetry {
    hub.0.get_latest()
}

#[tauri::command]
fn refresh_telemetry_now(hub: State<'_, AppHub>) -> MacroTelemetry {
    hub.0.sample_now()
}

#[tauri::command]
fn list_snapshots(hub: State<'_, AppHub>, limit: Option<usize>) -> Vec<ResourceSnapshot> {
    hub.0.list_snapshots(limit.unwrap_or(120).min(500))
}

#[tauri::command]
fn diff_snapshots_cmd(
    hub: State<'_, AppHub>,
    base_id: String,
    target_id: String,
) -> Result<SnapshotDiff, String> {
    hub.0.diff_by_ids(&base_id, &target_id)
}

#[tauri::command]
fn get_snapshot_stats(hub: State<'_, AppHub>) -> SnapshotStats {
    hub.0.snapshot_stats()
}

#[tauri::command]
fn cleanup_snapshots_older_than(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    days: u32,
) -> Result<usize, String> {
    let removed = hub.0.cleanup_older_than(days)?;
    hub.0.log_event(
        "action",
        "snapshot",
        format!("Cleaned {removed} snapshot(s) older than {days} day(s)"),
        None,
    );
    let _ = app.emit("logs-updated", ());
    Ok(removed)
}

#[tauri::command]
fn clear_all_snapshots(app: tauri::AppHandle, hub: State<'_, AppHub>) -> Result<usize, String> {
    let removed = hub.0.clear_all_snapshots()?;
    hub.0.log_event(
        "action",
        "snapshot",
        format!("Cleared all saved snapshots ({removed} removed)"),
        None,
    );
    let _ = app.emit("logs-updated", ());
    Ok(removed)
}

#[tauri::command]
fn list_app_logs(
    hub: State<'_, AppHub>,
    limit: Option<usize>,
    level_filter: Option<String>,
) -> Vec<AppLogEntry> {
    hub.0
        .list_logs(limit.unwrap_or(200).min(1000), level_filter)
}

#[tauri::command]
fn get_log_stats(hub: State<'_, AppHub>) -> LogStats {
    hub.0.log_stats()
}

#[tauri::command]
fn cleanup_logs_older_than(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    days: u32,
) -> Result<usize, String> {
    let removed = hub.0.cleanup_logs_older_than(days)?;
    hub.0.log_event(
        "action",
        "system",
        format!("Cleaned {removed} log entry(s) older than {days} day(s)"),
        None,
    );
    let _ = app.emit("logs-updated", ());
    Ok(removed)
}

#[tauri::command]
fn clear_all_logs(app: tauri::AppHandle, hub: State<'_, AppHub>) -> Result<usize, String> {
    let removed = hub.0.clear_all_logs()?;
    let _ = app.emit("logs-updated", ());
    Ok(removed)
}

#[tauri::command]
fn record_ui_log(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    level: String,
    category: String,
    message: String,
    detail: Option<String>,
) {
    hub.0.log_event(&level, &category, message, detail);
    let _ = app.emit("logs-updated", ());
}

#[tauri::command]
fn get_settings(hub: State<'_, AppHub>) -> AppSettings {
    hub.0.get_settings()
}

#[tauri::command]
fn save_app_settings(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    input: SaveSettingsInput,
) -> Result<AppSettings, String> {
    let updated = hub.0.update_settings(input)?;
    let _ = app.emit("settings-updated", updated.clone());
    let _ = app.emit("logs-updated", ());
    Ok(updated)
}

#[tauri::command]
async fn run_ai_diagnosis(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    base_snapshot_id: Option<String>,
    target_snapshot_id: Option<String>,
    focus_app_id: Option<String>,
) -> Result<AiDiagnosisResponse, String> {
    let res = hub
        .0
        .diagnose_with_ai(base_snapshot_id, target_snapshot_id, focus_app_id)
        .await;
    let _ = app.emit("logs-updated", ());
    Ok(res)
}

#[tauri::command]
async fn ask_ai_followup_cmd(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    question: String,
    base_snapshot_id: Option<String>,
    target_snapshot_id: Option<String>,
    focus_app_id: Option<String>,
    prior_summary: Option<String>,
) -> Result<AiChatReply, String> {
    let res = hub
        .0
        .ask_ai_followup(
            question,
            base_snapshot_id,
            target_snapshot_id,
            focus_app_id,
            prior_summary,
        )
        .await;
    let _ = app.emit("logs-updated", ());
    Ok(res)
}

#[tauri::command]
async fn test_ai_connection_cmd(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
) -> Result<ActionResultPayload, String> {
    let r = hub.0.test_ai_connection().await;
    let _ = app.emit("logs-updated", ());
    Ok(ActionResultPayload {
        ok: r.ok,
        message: r.message,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ActionResultPayload {
    ok: bool,
    message: String,
}

#[tauri::command]
fn pause_app_family(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    family_id: String,
) -> ActionOutcome {
    let res = hub.0.pause_app_family(&family_id);
    let _ = app.emit("logs-updated", ());
    res
}

#[tauri::command]
fn resume_app_family(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    family_id: String,
) -> ActionOutcome {
    let res = hub.0.resume_app_family(&family_id);
    let _ = app.emit("logs-updated", ());
    res
}

#[tauri::command]
fn terminate_process_pid(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    pid: u32,
    force: Option<bool>,
) -> ActionOutcome {
    let res = hub.0.terminate_pid_safe(pid, force.unwrap_or(false));
    let _ = app.emit("logs-updated", ());
    res
}

#[tauri::command]
fn reveal_app_path_cmd(
    app: tauri::AppHandle,
    hub: State<'_, AppHub>,
    path: String,
) -> ActionOutcome {
    let res = hub.0.reveal_app_path(&path);
    let _ = app.emit("logs-updated", ());
    res
}

#[tauri::command]
fn open_detail_window(
    app: tauri::AppHandle,
    tab: Option<String>,
    app_id: Option<String>,
) {
    hide_popover_and_focus_main(&app, tab, app_id);
}

#[tauri::command]
fn hide_popover(app: tauri::AppHandle) {
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
}

#[tauri::command]
fn resize_popover(
    app: tauri::AppHandle,
    anchor: State<'_, SavedTrayAnchor>,
    height: f64,
) {
    let clamped_h = height.clamp(240.0, 420.0).ceil();
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
            360.0, clamped_h,
        )));
        if let Some(saved) = *anchor.0.lock().unwrap() {
            if pop.is_visible().unwrap_or(false) {
                #[cfg(target_os = "macos")]
                apply_macos_popover_top_left(
                    &pop,
                    saved.cocoa_top_left.0,
                    saved.cocoa_top_left.1,
                );
                #[cfg(not(target_os = "macos"))]
                position_popover_under_tray(&pop, saved.rect, saved.click_pos);
            }
        }
        invalidate_macos_popover_shadow(&pop);
    }
}

#[tauri::command]
fn collapse_to_menubar(app: tauri::AppHandle, hub: State<'_, AppHub>) {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.hide();
    }
    if let Some(pop) = app.get_webview_window("popover") {
        let _ = pop.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    hub.0.log_event(
        "action",
        "tray",
        "Collapsed Detail window back to Menu Bar",
        None,
    );
    let _ = app.emit("logs-updated", ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(SavedTrayAnchor(Mutex::new(None)))
        .manage(LastPopoverHideState(Mutex::new(LastPopoverHide {
            at: None,
            anchor: None,
        })))
        .manage(LastPopoverOpen(Mutex::new(None)))
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("clime"));
            let hub = Arc::new(HubState::new(data_dir).expect("Failed to initialize HubState"));
            app.manage(AppHub(hub.clone()));

            // Start as a Regular desktop app because `main` Detail Mode is visible on launch.
            // When `main` is closed or collapsed to the menu bar, macOS switches to Accessory
            // so the menu-bar NSPanel popover stays accessible across all Desktops & Full-Screen Spaces.
            #[cfg(target_os = "macos")]
            let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);

            // Background low-overhead adaptive sampler thread (window closed = 5s, open = 2s)
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                let active_window = handle
                    .get_webview_window("main")
                    .and_then(|w| w.is_visible().ok())
                    .unwrap_or(false)
                    || handle
                        .get_webview_window("popover")
                        .and_then(|w| w.is_visible().ok())
                        .unwrap_or(false);
                let sleep_secs = if active_window { 2 } else { 5 };
                std::thread::sleep(Duration::from_secs(sleep_secs));
                let telemetry = hub.sample_now();

                // Show subtle live pressure score beside the macOS menu bar icon
                #[cfg(target_os = "macos")]
                if let Some(tray) = handle.tray_by_id("clime-tray") {
                    let _ = tray.set_title(Some(format!(" {}", telemetry.macro_score)));
                }

                let _ = handle.emit("telemetry-updated", telemetry);
            });

            // Native Menu Bar / System Tray Menu (CC Switch-style right-click menu)
            let open_cockpit =
                MenuItem::with_id(app, "open_main", "Open Clime / 展开详细视图", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Clime / 退出 Clime", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&open_cockpit, &sep, &quit_item])?;

            let tray_builder = TrayIconBuilder::with_id("clime-tray");
            #[cfg(target_os = "macos")]
            let tray_builder = {
                // Load 44x44 @2x Retina transparent monochrome Thermal Dial template icon
                let tmpl = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon@2x.png"))
                    .or_else(|_| {
                        app.default_window_icon()
                            .cloned()
                            .ok_or_else(|| {
                                tauri::Error::Io(std::io::Error::new(
                                    std::io::ErrorKind::NotFound,
                                    "missing icon",
                                ))
                            })
                    })?;
                tray_builder.icon_templated(tmpl)
            };
            #[cfg(not(target_os = "macos"))]
            let tray_builder = {
                let color_icon = app
                    .default_window_icon()
                    .cloned()
                    .ok_or("missing default window icon")?;
                tray_builder.icon(color_icon)
            };

            let _tray = tray_builder
                .tooltip("Clime")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_main" => {
                        hide_popover_and_focus_main(app, Some("macro".into()), None);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        id,
                        position,
                        rect,
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        let recently_auto_hidden_same_screen = app
                            .try_state::<LastPopoverHideState>()
                            .and_then(|st| {
                                let guard = st.0.lock().unwrap();
                                let is_recent = guard
                                    .at
                                    .map(|t| t.elapsed() < Duration::from_millis(250))
                                    .unwrap_or(false);
                                if !is_recent {
                                    return Some(false);
                                }
                                // If user just clicked Clime's icon on a DIFFERENT monitor, do NOT swallow the click!
                                #[cfg(target_os = "macos")]
                                match guard.anchor {
                                    Some((prev_x, prev_y)) => {
                                        let (mx, my) = current_macos_mouse_cocoa();
                                        let dx = prev_x - mx;
                                        let dy = prev_y - my;
                                        Some((dx * dx + dy * dy).sqrt() < 160.0)
                                    }
                                    None => Some(true),
                                }
                                #[cfg(not(target_os = "macos"))]
                                match guard.anchor {
                                    Some((prev_x, prev_y)) => {
                                        let dx = prev_x - position.x;
                                        let dy = prev_y - position.y;
                                        Some((dx * dx + dy * dy).sqrt() < 160.0)
                                    }
                                    None => Some(true),
                                }
                            })
                            .unwrap_or(false);

                        if let Some(win) = app.get_webview_window("popover") {
                            if win.is_visible().unwrap_or(false) || recently_auto_hidden_same_screen {
                                let _ = win.hide();
                                if let Some(hub_state) = app.try_state::<AppHub>() {
                                    hub_state.0.log_event(
                                        "action",
                                        "tray",
                                        "Tray click -> closed popover",
                                        None,
                                    );
                                    let _ = app.emit("logs-updated", ());
                                }
                            } else {
                                // Ensure menu-bar popover opens cleanly over Full-Screen Spaces
                                #[cfg(target_os = "macos")]
                                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);

                                if let Some(hub_state) = app.try_state::<AppHub>() {
                                    let _ = app.emit("telemetry-updated", hub_state.0.get_latest());
                                    hub_state.0.log_event(
                                        "action",
                                        "tray",
                                        "Tray click -> opened Menu Bar popover",
                                        None,
                                    );
                                    let _ = app.emit("logs-updated", ());
                                }
                                #[cfg(target_os = "macos")]
                                {
                                    if let Some(st) = app.try_state::<LastPopoverOpen>() {
                                        *st.0.lock().unwrap() = Some(Instant::now());
                                    }
                                    configure_macos_popover(&win);
                                    let (left_x, top_y, anchor_cx, anchor_cy) =
                                        anchor_macos_popover_for_click(&win);
                                    // Clear any stale auto-hide from another monitor
                                    if let Some(st) = app.try_state::<LastPopoverHideState>() {
                                        let mut g = st.0.lock().unwrap();
                                        g.at = None;
                                        g.anchor = None;
                                    }
                                    if let Some(anchor_state) = app.try_state::<SavedTrayAnchor>() {
                                        *anchor_state.0.lock().unwrap() = Some(TrayAnchor {
                                            cocoa_top_left: (left_x, top_y),
                                            anchor_point: (anchor_cx, anchor_cy),
                                            rect,
                                            click_pos: position,
                                        });
                                    }
                                    let _ = win.show();
                                    if let Ok(ptr) = win.ns_window() {
                                        crate::platform::macos::present_popover_window(ptr);
                                        crate::platform::macos::set_popover_top_left(
                                            ptr, left_x, top_y,
                                        );
                                    }
                                }
                                #[cfg(not(target_os = "macos"))]
                                {
                                    if let Some(anchor_state) = app.try_state::<SavedTrayAnchor>() {
                                        *anchor_state.0.lock().unwrap() = Some(TrayAnchor {
                                            cocoa_top_left: (0.0, 0.0),
                                            anchor_point: (position.x, position.y),
                                            rect,
                                            click_pos: position,
                                        });
                                    }
                                    position_popover_under_tray(&win, rect, position);
                                    let _ = win.show();
                                    let _ = win.set_focus();
                                }
                            }
                        }
                        let _ = id;
                    }
                })
                .build(app)?;

            #[cfg(target_os = "macos")]
            if let Some(tray) = app.tray_by_id("clime-tray") {
                let initial = app.state::<AppHub>().0.get_latest();
                let _ = tray.set_visible(true);
                let _ = tray.set_title(Some(format!(" {}", initial.macro_score)));
            }

            // Configure popover as cross-Space non-activating NSPanel (main remains a native desktop app)
            if let Some(pop) = app.get_webview_window("popover") {
                configure_macos_popover(&pop);
                let pop_clone = pop.clone();
                let app_handle = app.handle().clone();
                pop.on_window_event(move |ev| {
                    if let WindowEvent::Focused(false) = ev {
                        // Guard against transient focus-settling within 350ms of opening over Full-Screen Spaces
                        let too_soon = app_handle
                            .try_state::<LastPopoverOpen>()
                            .and_then(|st| *st.0.lock().unwrap())
                            .map(|t| t.elapsed() < Duration::from_millis(350))
                            .unwrap_or(false);
                        if too_soon {
                            return;
                        }
                        if let Some(st) = app_handle.try_state::<LastPopoverHideState>() {
                            let anchor = app_handle
                                .try_state::<SavedTrayAnchor>()
                                .and_then(|a| a.0.lock().unwrap().map(|s| s.anchor_point));
                            let mut g = st.0.lock().unwrap();
                            g.at = Some(Instant::now());
                            g.anchor = anchor;
                        }
                        let _ = pop_clone.hide();
                    }
                });
            }

            if let Some(main_win) = app.get_webview_window("main") {
                let main_clone = main_win.clone();
                let app_handle = app.handle().clone();
                main_win.on_window_event(move |ev| {
                    if let WindowEvent::CloseRequested { api, .. } = ev {
                        api.prevent_close();
                        let _ = main_clone.hide();
                        #[cfg(target_os = "macos")]
                        let _ = app_handle.set_activation_policy(tauri::ActivationPolicy::Accessory);
                        if let Some(hub_state) = app_handle.try_state::<AppHub>() {
                            hub_state.0.log_event(
                                "action",
                                "tray",
                                "Closed Detail window -> switched to Menu Bar mode",
                                None,
                            );
                            let _ = app_handle.emit("logs-updated", ());
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_live_telemetry,
            refresh_telemetry_now,
            list_snapshots,
            diff_snapshots_cmd,
            get_snapshot_stats,
            cleanup_snapshots_older_than,
            clear_all_snapshots,
            list_app_logs,
            get_log_stats,
            cleanup_logs_older_than,
            clear_all_logs,
            record_ui_log,
            get_settings,
            save_app_settings,
            run_ai_diagnosis,
            ask_ai_followup_cmd,
            test_ai_connection_cmd,
            pause_app_family,
            resume_app_family,
            terminate_process_pid,
            reveal_app_path_cmd,
            open_detail_window,
            hide_popover,
            resize_popover,
            collapse_to_menubar,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Clime")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Reopen { .. } = event {
                hide_popover_and_focus_main(app_handle, None, None);
            }
        });
}
