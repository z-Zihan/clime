use crate::ai;
use crate::ai::redactor::redact_sensitive;
use crate::engine::{diff::diff_snapshots, scorer::score_macro_sample};
use crate::models::{
    ActionOutcome, AiChatReply, AiDiagnosisResponse, AppLogEntry, AppSettings, LogStats,
    MacroTelemetry, ResourceSnapshot, SaveSettingsInput, SnapshotDiff, SnapshotStats,
};
use crate::platform;
use crate::storage::config::{get_api_key_result, load_settings, save_settings};
use crate::storage::SnapshotStore;
use chrono::Utc;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use sysinfo::{Components, Disks, System};
use uuid::Uuid;

pub struct HubState {
    pub sys: Mutex<System>,
    pub disks: Mutex<Disks>,
    pub components: Mutex<Components>,
    pub history: Mutex<HashMap<String, Vec<u8>>>,
    pub latest: Mutex<Option<MacroTelemetry>>,
    pub store: Mutex<SnapshotStore>,
    pub settings: Mutex<AppSettings>,
    pub config_path: PathBuf,
    pub last_snapshot_at: Mutex<Option<Instant>>,
    pub last_spike_at: Mutex<Option<Instant>>,
    pub paused_pids: Mutex<HashSet<u32>>,
}

impl HubState {
    pub fn new(app_dir: PathBuf) -> Result<Self, String> {
        let db_path = app_dir.join("snapshots.sqlite");
        let config_path = app_dir.join("settings.json");
        let store = SnapshotStore::open(&db_path).map_err(|e| e.to_string())?;
        let settings = load_settings(&config_path);

        // Automatically purge expired snapshots & logs on startup based on configured retention
        let _ = store.purge_older_than_days(settings.max_retention_days);
        let _ = store.purge_logs_older_than_days(settings.log_max_retention_days);

        let mut sys = System::new_all();
        let mut disks = Disks::new_with_refreshed_list();
        let mut components = Components::new_with_refreshed_list();
        platform::refresh_sys(&mut sys, &mut disks, &mut components);

        let initial_sample = platform::collect_raw_sample(&sys, &components);
        let mut history = HashMap::new();
        let initial_telemetry = score_macro_sample(
            &initial_sample,
            settings.marathon_threshold_mins as u64 * 60,
            &mut history,
        );

        // Record an initial baseline snapshot if database is empty
        if store.stats().map(|s| s.total_count).unwrap_or(0) == 0 {
            let _ = store.insert(snapshot_from_telemetry(&initial_telemetry, "baseline"));
        }

        let _ = store.insert_log(AppLogEntry {
            id: Uuid::new_v4().to_string(),
            created_at_ms: Utc::now().timestamp_millis(),
            level: "info".into(),
            category: "system".into(),
            message: format!(
                "Clime started on {}/{} (score={}, apps={}, snap_retention={}d, log_retention={}d)",
                initial_telemetry.capabilities.os,
                initial_telemetry.capabilities.arch,
                initial_telemetry.macro_score,
                initial_telemetry.apps.len(),
                settings.max_retention_days,
                settings.log_max_retention_days
            ),
            detail: None,
        });

        Ok(Self {
            sys: Mutex::new(sys),
            disks: Mutex::new(disks),
            components: Mutex::new(components),
            history: Mutex::new(history),
            latest: Mutex::new(Some(initial_telemetry)),
            store: Mutex::new(store),
            settings: Mutex::new(settings),
            config_path,
            last_snapshot_at: Mutex::new(Some(Instant::now())),
            last_spike_at: Mutex::new(None),
            paused_pids: Mutex::new(HashSet::new()),
        })
    }

    pub fn sample_now(&self) -> MacroTelemetry {
        {
            let mut sys = self.sys.lock().unwrap();
            let mut disks = self.disks.lock().unwrap();
            let mut comps = self.components.lock().unwrap();
            platform::refresh_sys(&mut sys, &mut disks, &mut comps);
        }

        let raw = {
            let sys = self.sys.lock().unwrap();
            let comps = self.components.lock().unwrap();
            platform::collect_raw_sample(&sys, &comps)
        };

        let settings = self.settings.lock().unwrap().clone();
        let mut history = self.history.lock().unwrap();
        let mut telemetry = score_macro_sample(
            &raw,
            settings.marathon_threshold_mins as u64 * 60,
            &mut history,
        );

        let paused = self.paused_pids.lock().unwrap();
        for app in &mut telemetry.apps {
            if app.children.iter().any(|c| paused.contains(&c.pid)) {
                app.is_paused = true;
            }
        }
        drop(paused);

        *self.latest.lock().unwrap() = Some(telemetry.clone());
        self.maybe_auto_capture(&telemetry, &settings);
        telemetry
    }

    /// 100% automatic snapshot scheduler + optional spike capture + automatic retention TTL enforcement.
    fn maybe_auto_capture(&self, telemetry: &MacroTelemetry, settings: &AppSettings) {
        let interval = Duration::from_secs(settings.auto_snapshot_minutes.max(1) as u64 * 60);
        let due_scheduled = {
            let last = self.last_snapshot_at.lock().unwrap();
            last.map(|t| t.elapsed() >= interval).unwrap_or(true)
        };

        let spike_kind = if settings.auto_capture_spikes && telemetry.macro_score >= 78 {
            let last_sp = self.last_spike_at.lock().unwrap();
            let cooled = last_sp
                .map(|t| t.elapsed() >= Duration::from_secs(600))
                .unwrap_or(true);
            if cooled {
                Some(if telemetry.apps.iter().any(|a| a.is_marathon_alert) {
                    "spike_marathon"
                } else {
                    "spike_thermal"
                })
            } else {
                None
            }
        } else {
            None
        };

        if let Some(kind) = spike_kind {
            let snap = snapshot_from_telemetry(telemetry, kind);
            let store = self.store.lock().unwrap();
            let _ = store.insert(snap);
            let _ = store.purge_older_than_days(settings.max_retention_days);
            let _ = store.purge_logs_older_than_days(settings.log_max_retention_days);
            *self.last_spike_at.lock().unwrap() = Some(Instant::now());
            *self.last_snapshot_at.lock().unwrap() = Some(Instant::now());
        } else if due_scheduled {
            let snap = snapshot_from_telemetry(telemetry, "scheduled");
            let store = self.store.lock().unwrap();
            let _ = store.insert(snap);
            let _ = store.purge_older_than_days(settings.max_retention_days);
            let _ = store.purge_logs_older_than_days(settings.log_max_retention_days);
            *self.last_snapshot_at.lock().unwrap() = Some(Instant::now());
        }
    }

    pub fn log_event(
        &self,
        level: &str,
        category: &str,
        message: impl Into<String>,
        detail: Option<String>,
    ) {
        let clean_level = match level {
            "info" | "action" | "warn" | "error" => level.to_string(),
            _ => "info".into(),
        };
        let msg = redact_sensitive(&message.into());
        let clean_detail = detail.map(|d| redact_sensitive(&d));
        let entry = AppLogEntry {
            id: Uuid::new_v4().to_string(),
            created_at_ms: Utc::now().timestamp_millis(),
            level: clean_level,
            category: category.to_string(),
            message: msg,
            detail: clean_detail,
        };
        if let Ok(store) = self.store.lock() {
            let _ = store.insert_log(entry);
        }
    }

    pub fn list_logs(&self, limit: usize, level_filter: Option<String>) -> Vec<AppLogEntry> {
        self.store
            .lock()
            .unwrap()
            .list_logs(limit.clamp(1, 1000), level_filter.as_deref())
            .unwrap_or_default()
    }

    pub fn log_stats(&self) -> LogStats {
        self.store.lock().unwrap().log_stats().unwrap_or(LogStats {
            total_count: 0,
            error_count: 0,
            warn_count: 0,
            total_bytes: 0,
            oldest_ms: None,
        })
    }

    pub fn cleanup_logs_older_than(&self, days: u32) -> Result<usize, String> {
        let store = self.store.lock().unwrap();
        store
            .purge_logs_older_than_days(days)
            .map_err(|e| e.to_string())
    }

    pub fn clear_all_logs(&self) -> Result<usize, String> {
        let store = self.store.lock().unwrap();
        store.clear_all_logs().map_err(|e| e.to_string())
    }

    pub fn get_latest(&self) -> MacroTelemetry {
        if let Some(t) = self.latest.lock().unwrap().clone() {
            return t;
        }
        self.sample_now()
    }

    pub fn list_snapshots(&self, limit: usize) -> Vec<ResourceSnapshot> {
        self.store
            .lock()
            .unwrap()
            .list_recent(limit)
            .unwrap_or_default()
    }

    pub fn diff_by_ids(&self, base_id: &str, target_id: &str) -> Result<SnapshotDiff, String> {
        let store = self.store.lock().unwrap();
        let base = store
            .get_by_id(base_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Base snapshot not found".to_string())?;
        let target = store
            .get_by_id(target_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Target snapshot not found".to_string())?;
        Ok(diff_snapshots(&base, &target))
    }

    /// Manual "Clean > 7 days" (or arbitrary days) cleanup command.
    pub fn cleanup_older_than(&self, days: u32) -> Result<usize, String> {
        let store = self.store.lock().unwrap();
        store.purge_older_than_days(days).map_err(|e| e.to_string())
    }

    /// One-click "Clear All Saved Snapshots" command.
    pub fn clear_all_snapshots(&self) -> Result<usize, String> {
        let store = self.store.lock().unwrap();
        store.clear_all().map_err(|e| e.to_string())
    }

    pub fn snapshot_stats(&self) -> SnapshotStats {
        self.store.lock().unwrap().stats().unwrap_or(SnapshotStats {
            total_count: 0,
            total_bytes: 0,
            oldest_ms: None,
        })
    }

    pub fn get_settings(&self) -> AppSettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn update_settings(&self, input: SaveSettingsInput) -> Result<AppSettings, String> {
        let updated = match save_settings(&self.config_path, input) {
            Ok(u) => u,
            Err(e) => {
                self.log_event("error", "settings", "Failed to save settings", Some(e.clone()));
                return Err(e);
            }
        };
        // Immediately enforce the newly configured retention windows for both snapshots & logs
        {
            let store = self.store.lock().unwrap();
            let _ = store.purge_older_than_days(updated.max_retention_days);
            let _ = store.purge_logs_older_than_days(updated.log_max_retention_days);
        }
        *self.settings.lock().unwrap() = updated.clone();
        self.log_event(
            "action",
            "settings",
            format!(
                "Settings updated (provider={}, model={}, freq={}m, snap_ret={}d, log_ret={}d)",
                updated.provider,
                updated.model,
                updated.auto_snapshot_minutes,
                updated.max_retention_days,
                updated.log_max_retention_days
            ),
            None,
        );
        Ok(updated)
    }

    pub async fn diagnose_with_ai(
        &self,
        base_snapshot_id: Option<String>,
        target_snapshot_id: Option<String>,
        focus_app_id: Option<String>,
    ) -> AiDiagnosisResponse {
        let settings = self.get_settings();
        let key_res = get_api_key_result();
        let live = self.get_latest();

        let diff = match (base_snapshot_id, target_snapshot_id) {
            (Some(b), Some(t)) => self.diff_by_ids(&b, &t).ok(),
            _ => None,
        };

        let res = ai::run_diagnosis(
            &settings,
            key_res,
            &live,
            diff.as_ref(),
            focus_app_id.as_deref(),
            &settings.language,
        )
        .await;

        // Record real HTTP/network/keychain failures as explicit `error` level so the user sees them immediately in App Logs!
        if let Some(ref err) = res.error_detail {
            self.log_event(
                "error",
                "ai",
                format!("AI diagnosis failed ({}): {}", settings.model, err),
                Some(format!("baseUrl={}", settings.base_url)),
            );
        } else {
            self.log_event(
                "action",
                "ai",
                format!(
                    "AI diagnosis succeeded via {} (tokens={})",
                    res.model_used, res.estimated_tokens
                ),
                focus_app_id.map(|id| format!("focus_app={id}")),
            );
        }
        res
    }

    pub async fn ask_ai_followup(
        &self,
        question: String,
        base_snapshot_id: Option<String>,
        target_snapshot_id: Option<String>,
        focus_app_id: Option<String>,
        prior_summary: Option<String>,
    ) -> AiChatReply {
        let settings = self.get_settings();
        let key_res = get_api_key_result();
        let live = self.get_latest();
        let diff = match (base_snapshot_id, target_snapshot_id) {
            (Some(b), Some(t)) => self.diff_by_ids(&b, &t).ok(),
            _ => None,
        };

        let res = ai::ask_followup(
            &settings,
            key_res,
            &live,
            diff.as_ref(),
            focus_app_id.as_deref(),
            prior_summary.as_deref(),
            &question,
            &settings.language,
        )
        .await;

        self.log_event(
            if res.ok { "action" } else { "error" },
            "ai",
            if res.ok {
                format!("AI follow-up answered by {}", res.model_used)
            } else {
                format!("AI follow-up failed ({})", res.model_used)
            },
            res.error_detail.clone(),
        );
        res
    }

    pub async fn test_ai_connection(&self) -> ai::ConnectionTestResult {
        let settings = self.get_settings();
        let key_res = get_api_key_result();
        let res = match key_res {
            Ok(k) => ai::test_connection(&settings, k).await,
            Err(e) => ai::ConnectionTestResult {
                ok: false,
                latency_ms: 0,
                message: format!("系统钥匙串读取 API Key 失败：{e}"),
            },
        };
        self.log_event(
            if res.ok { "info" } else { "error" },
            "ai",
            if res.ok {
                format!("AI connectivity test passed: {}", res.message)
            } else {
                format!("AI connectivity test failed: {}", res.message)
            },
            Some(format!("baseUrl={} model={}", settings.base_url, settings.model)),
        );
        res
    }

    pub fn pause_app_family(&self, family_id: &str) -> ActionOutcome {
        let latest = self.get_latest();
        if let Some(app) = latest.apps.iter().find(|a| a.id == family_id) {
            if app.is_protected {
                let outcome = ActionOutcome {
                    ok: false,
                    message: "受保护的系统核心进程禁止暂停".into(),
                };
                self.log_event("warn", "process", format!("Blocked pause on protected app {}", app.name), None);
                return outcome;
            }
            let paused_any;
            let last_msg;
            {
                let mut pids = self.paused_pids.lock().unwrap();
                let mut any = false;
                let mut msg = String::new();
                for child in app.children.iter().take(4) {
                    if !child.is_protected {
                        let res = platform::pause_process(child.pid);
                        if res.ok {
                            pids.insert(child.pid);
                            any = true;
                        }
                        msg = res.message;
                    }
                }
                paused_any = any;
                last_msg = msg;
            }
            let outcome = ActionOutcome {
                ok: paused_any,
                message: if paused_any {
                    format!("已温和暂停「{}」(SIGSTOP)，进度已保留", app.name)
                } else {
                    last_msg
                },
            };
            self.log_event(
                if outcome.ok { "action" } else { "error" },
                "process",
                format!("Pause app '{}' -> {}", app.name, outcome.message),
                Some(format!("family_id={family_id}")),
            );
            return outcome;
        }
        self.log_event("warn", "process", format!("Pause target not found: {family_id}"), None);
        ActionOutcome {
            ok: false,
            message: "未找到目标应用，可能已退出".into(),
        }
    }

    pub fn resume_app_family(&self, family_id: &str) -> ActionOutcome {
        let latest = self.get_latest();
        if let Some(app) = latest.apps.iter().find(|a| a.id == family_id) {
            let mut resumed_any = false;
            let mut pids = self.paused_pids.lock().unwrap();
            for child in &app.children {
                let res = platform::resume_process(child.pid);
                if res.ok {
                    pids.remove(&child.pid);
                    resumed_any = true;
                }
            }
            let outcome = ActionOutcome {
                ok: resumed_any,
                message: if resumed_any {
                    format!("已恢复运行「{}」(SIGCONT)", app.name)
                } else {
                    "未能恢复该应用（或已不在暂停状态）".into()
                },
            };
            self.log_event(
                if outcome.ok { "action" } else { "warn" },
                "process",
                format!("Resume app '{}' -> {}", app.name, outcome.message),
                Some(format!("family_id={family_id}")),
            );
            return outcome;
        }
        self.log_event("warn", "process", format!("Resume target not found: {family_id}"), None);
        ActionOutcome {
            ok: false,
            message: "未找到目标应用".into(),
        }
    }

    pub fn terminate_pid_safe(&self, pid: u32, force: bool) -> ActionOutcome {
        self.paused_pids.lock().unwrap().remove(&pid);
        let outcome = platform::terminate_process(pid, force);
        self.log_event(
            if outcome.ok { "action" } else { "error" },
            "process",
            format!("Terminate PID {pid} (force={force}) -> {}", outcome.message),
            None,
        );
        outcome
    }

    pub fn reveal_app_path(&self, path: &str) -> ActionOutcome {
        let outcome = platform::reveal_app_path(path);
        self.log_event(
            if outcome.ok { "action" } else { "warn" },
            "ui_click",
            format!("Reveal app path -> {}", outcome.message),
            Some(path.to_string()),
        );
        outcome
    }
}

fn snapshot_from_telemetry(t: &MacroTelemetry, trigger_kind: &str) -> ResourceSnapshot {
    ResourceSnapshot {
        id: Uuid::new_v4().to_string(),
        created_at_ms: Utc::now().timestamp_millis(),
        trigger_kind: trigger_kind.to_string(),
        macro_score: t.macro_score,
        headroom_pct: t.headroom_pct,
        temp_c: t.temp_c,
        thermal_state: t.thermal_state.clone(),
        cpu_total_pct: t.cpu_total_pct,
        memory_pressure_pct: t.memory_pressure_pct,
        swap_used_bytes: t.swap_used_bytes,
        disk_io_bytes_per_sec: t.disk_io_bytes_per_sec,
        top_apps: t.apps.iter().take(12).cloned().collect(),
        approx_bytes: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_live_hub_lifecycle_on_real_hardware() {
        let dir = tempfile::tempdir().unwrap();
        let hub = HubState::new(dir.path().to_path_buf()).expect("HubState init");
        tokio::time::sleep(Duration::from_millis(250)).await;
        let sample = hub.sample_now();

        assert!((4..=96).contains(&sample.macro_score));
        assert_eq!(sample.headroom_pct, 100 - sample.macro_score);
        assert!(sample.memory_total_bytes > 0);
        assert!(!sample.apps.is_empty(), "should aggregate real running processes");
        assert!(!sample.allocations.is_empty());

        // Baseline snapshot created automatically
        let stats0 = hub.snapshot_stats();
        assert!(stats0.total_count >= 1);

        // Verify cleanup_older_than and clear_all work on real SQLite DB on disk
        let _ = hub.cleanup_older_than(7).unwrap();
        let cleared = hub.clear_all_snapshots().unwrap();
        assert!(cleared >= 1);
        assert_eq!(hub.snapshot_stats().total_count, 0);

        // Verify AI diagnosis (offline fallback with redaction) runs cleanly against real processes
        let diag = hub.diagnose_with_ai(None, None, None).await;
        assert!(!diag.summary.is_empty());
        assert!(diag.used_offline_fallback);
        assert!(diag.estimated_tokens >= 120);

        // Verify self-diagnostics app logs recorded startup + AI fallback, and retention cleanup works
        let log_st = hub.log_stats();
        assert!(log_st.total_count >= 2);
        let _ = hub.cleanup_logs_older_than(7).unwrap();
        let cleared_logs = hub.clear_all_logs().unwrap();
        assert!(cleared_logs >= 2);
        assert_eq!(hub.log_stats().total_count, 0);

        println!(
            "LIVE_HOST_OK os={} score={} headroom={}% mem_gb={:.1}/{:.1} swap_mb={:.0} apps={} top1={} ai_tokens={}",
            sample.capabilities.os,
            sample.macro_score,
            sample.headroom_pct,
            sample.memory_used_bytes as f64 / 1e9,
            sample.memory_total_bytes as f64 / 1e9,
            sample.swap_used_bytes as f64 / 1e6,
            sample.apps.len(),
            sample.apps.first().map(|a| a.name.as_str()).unwrap_or("none"),
            diag.estimated_tokens
        );
    }
}
