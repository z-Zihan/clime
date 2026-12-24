pub mod ai;
pub mod engine;
pub mod models;
pub mod platform;
pub mod state;
pub mod storage;

use crate::models::{
    ActionOutcome, AiDiagnosisResponse, AppSettings, MacroTelemetry, ResourceSnapshot,
    SaveSettingsInput, SnapshotDiff, SnapshotStats,
};
use crate::state::HubState;
use std::sync::Arc;
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, State, WindowEvent,
};

struct AppHub(Arc<HubState>);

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
fn cleanup_snapshots_older_than(hub: State<'_, AppHub>, days: u32) -> Result<usize, String> {
    hub.0.cleanup_older_than(days)
}

#[tauri::command]
fn clear_all_snapshots(hub: State<'_, AppHub>) -> Result<usize, String> {
    hub.0.clear_all_snapshots()
}

#[tauri::command]
fn get_settings(hub: State<'_, AppHub>) -> AppSettings {
    hub.0.get_settings()
}

#[tauri::command]
fn save_app_settings(
    hub: State<'_, AppHub>,
    input: SaveSettingsInput,
) -> Result<AppSettings, String> {
    hub.0.update_settings(input)
}

#[tauri::command]
async fn run_ai_diagnosis(
    hub: State<'_, AppHub>,
    base_snapshot_id: Option<String>,
    target_snapshot_id: Option<String>,
    focus_app_id: Option<String>,
) -> Result<AiDiagnosisResponse, String> {
    Ok(hub
        .0
        .diagnose_with_ai(base_snapshot_id, target_snapshot_id, focus_app_id)
        .await)
}

#[tauri::command]
fn pause_app_family(hub: State<'_, AppHub>, family_id: String) -> ActionOutcome {
    hub.0.pause_app_family(&family_id)
}

#[tauri::command]
fn resume_app_family(hub: State<'_, AppHub>, family_id: String) -> ActionOutcome {
    hub.0.resume_app_family(&family_id)
}

#[tauri::command]
fn terminate_process_pid(
    hub: State<'_, AppHub>,
    pid: u32,
    force: Option<bool>,
) -> ActionOutcome {
    hub.0.terminate_pid_safe(pid, force.unwrap_or(false))
}

#[tauri::command]
fn open_detail_window(app: tauri::AppHandle, tab: Option<String>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("navigate-tab", tab.unwrap_or_else(|| "macro".into()));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("clime"));
            let hub = Arc::new(HubState::new(data_dir).expect("Failed to initialize HubState"));
            app.manage(AppHub(hub.clone()));

            // Background low-overhead adaptive sampler thread (pausesWindow == 5s, openWindow == 2s)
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
                let _ = handle.emit("telemetry-updated", telemetry);
            });

            // Native Menu Bar / System Tray Menu (CC Switch-inspired clean right-click menu)
            let open_cockpit =
                MenuItem::with_id(app, "open_main", "Open Clime / 展开详细视图", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Clime / 退出 Clime", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&open_cockpit, &sep, &quit_item])?;

            let tray_builder = TrayIconBuilder::with_id("clime-tray");
            #[cfg(target_os = "macos")]
            let tray_builder = {
                let tmpl = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon.png"))
                    .or_else(|_| {
                        app.default_window_icon()
                            .cloned()
                            .ok_or_else(|| tauri::Error::Io(std::io::Error::new(std::io::ErrorKind::NotFound, "missing icon")))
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
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("popover") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            // Hide popover automatically when losing focus (non-macOS fallback; macOS window blur hook below)
            if let Some(pop) = app.get_webview_window("popover") {
                let pop_clone = pop.clone();
                pop.on_window_event(move |ev| {
                    if let WindowEvent::Focused(false) = ev {
                        let _ = pop_clone.hide();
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
            get_settings,
            save_app_settings,
            run_ai_diagnosis,
            pause_app_family,
            resume_app_family,
            terminate_process_pid,
            open_detail_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Clime");
}
