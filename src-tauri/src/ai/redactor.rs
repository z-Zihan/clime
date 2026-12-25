use crate::models::{MacroTelemetry, ResourceSnapshot, SnapshotDiff};
use regex::Regex;
use serde::Serialize;
use std::sync::OnceLock;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CompressedAiPayload<'a> {
    os: &'a str,
    macro_score: u8,
    headroom_pct: u8,
    cpu_total_pct: f32,
    temp_c: Option<f32>,
    thermal_state: &'a str,
    memory_pressure_pct: u8,
    swap_gb: f64,
    diff_summary: Option<DiffCompact<'a>>,
    top_apps: Vec<AppCompact>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DiffCompact<'a> {
    score_delta: i16,
    cpu_delta: f32,
    swap_delta_gb: f64,
    new_hogs: &'a [String],
    surged_apps: &'a [String],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppCompact {
    id: String,
    name: String,
    path: Option<String>,
    is_protected: bool,
    can_pause: bool,
    score: u8,
    cpu_pct: f32,
    mem_gb: f64,
    runtime_mins: u64,
    hot_children: Vec<String>,
}

/// Redacts secrets, tokens, API keys, and local OS username paths before sending telemetry to any LLM.
pub fn redact_sensitive(input: &str) -> String {
    static BEARER_RE: OnceLock<Regex> = OnceLock::new();
    static SECRET_FLAG_RE: OnceLock<Regex> = OnceLock::new();
    static KEY_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
    static UNIX_USER_RE: OnceLock<Regex> = OnceLock::new();
    static WIN_USER_RE: OnceLock<Regex> = OnceLock::new();

    let bearer = BEARER_RE.get_or_init(|| Regex::new(r"(?i)bearer\s+[A-Za-z0-9._\-]{8,}").unwrap());
    let secret_flag = SECRET_FLAG_RE.get_or_init(|| {
        Regex::new(r"(?i)(--?(?:api[-_]?key|token|secret|password|auth)|api_key|token|password|secret)\s*[=:]\s*\S+").unwrap()
    });
    let key_prefix = KEY_PREFIX_RE
        .get_or_init(|| Regex::new(r"\b(sk-[A-Za-z0-9_\-]{12,}|ghp_[A-Za-z0-9]{16,})\b").unwrap());
    let unix_user = UNIX_USER_RE.get_or_init(|| Regex::new(r"/Users/[^/\s]+").unwrap());
    let win_user = WIN_USER_RE.get_or_init(|| Regex::new(r"(?i)[A-Z]:\\Users\\[^\\\s]+").unwrap());

    let s = bearer.replace_all(input, "Bearer [REDACTED]");
    let s = secret_flag.replace_all(&s, "$1=[REDACTED]");
    let s = key_prefix.replace_all(&s, "[REDACTED_KEY]");
    let s = unix_user.replace_all(&s, "/Users/<USER>");
    let s = win_user.replace_all(&s, "C:\\Users\\<USER>");
    s.into_owned()
}

pub fn build_redacted_payload(
    live: &MacroTelemetry,
    diff: Option<&SnapshotDiff>,
    focus_app_id: Option<&str>,
) -> (String, usize) {
    let mut top_apps: Vec<AppCompact> = live
        .apps
        .iter()
        .take(10)
        .map(|app| AppCompact {
            id: app.id.clone(),
            name: redact_sensitive(&app.name),
            path: app.exe_path.as_deref().map(redact_sensitive),
            is_protected: app.is_protected,
            can_pause: app.can_pause,
            score: app.score,
            cpu_pct: app.cpu_pct,
            mem_gb: ((app.memory_bytes as f64 / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0,
            runtime_mins: app.run_time_secs / 60,
            hot_children: app
                .children
                .iter()
                .take(2)
                .map(|c| {
                    let clean_cmd = redact_sensitive(&c.cmd);
                    let short_cmd: String = clean_cmd.chars().take(84).collect();
                    format!(
                        "PID {} {} (CPU {:.0}%, {:.1}GB)",
                        c.pid,
                        short_cmd,
                        c.cpu_pct,
                        c.memory_bytes as f64 / (1024.0 * 1024.0 * 1024.0)
                    )
                })
                .collect(),
        })
        .collect();

    if let Some(focus_id) = focus_app_id {
        top_apps.sort_by_key(|a| if a.name.contains(focus_id) { 0 } else { 1 });
    }

    let diff_summary = diff.map(|d| DiffCompact {
        score_delta: d.score_delta,
        cpu_delta: d.cpu_delta,
        swap_delta_gb: ((d.swap_delta_bytes as f64 / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0,
        new_hogs: &d.new_hogs,
        surged_apps: &d.surged_apps,
    });

    let payload = CompressedAiPayload {
        os: &live.capabilities.os,
        macro_score: live.macro_score,
        headroom_pct: live.headroom_pct,
        cpu_total_pct: live.cpu_total_pct,
        temp_c: live.temp_c,
        thermal_state: &live.thermal_state,
        memory_pressure_pct: live.memory_pressure_pct,
        swap_gb: ((live.swap_used_bytes as f64 / (1024.0 * 1024.0 * 1024.0)) * 100.0).round() / 100.0,
        diff_summary,
        top_apps,
    };

    let json = serde_json::to_string_pretty(&payload).unwrap_or_default();
    let est_tokens = (json.len() / 4).max(120);
    (json, est_tokens)
}

pub fn build_snapshot_diff_payload(base: &ResourceSnapshot, target: &ResourceSnapshot, diff: &SnapshotDiff) -> (String, usize) {
    let pseudo_live = MacroTelemetry {
        timestamp_ms: target.created_at_ms,
        macro_score: target.macro_score,
        headroom_pct: target.headroom_pct,
        cpu_total_pct: target.cpu_total_pct,
        gpu_est_pct: 0.0,
        temp_c: target.temp_c,
        thermal_state: target.thermal_state.clone(),
        watts_est: 0.0,
        memory_pressure_pct: target.memory_pressure_pct,
        memory_used_bytes: 0,
        memory_total_bytes: 0,
        swap_used_bytes: target.swap_used_bytes,
        disk_io_bytes_per_sec: target.disk_io_bytes_per_sec,
        summary_zh: String::new(),
        summary_en: String::new(),
        allocations: vec![],
        total_app_count: target.top_apps.len(),
        macro_trend: vec![],
        apps: target.top_apps.clone(),
        capabilities: crate::models::PlatformCapabilities {
            os: std::env::consts::OS.into(),
            arch: std::env::consts::ARCH.into(),
            supports_pause_signal: cfg!(unix),
            temp_source: "Snapshot".into(),
            has_battery: false,
        },
    };
    let _ = base;
    build_redacted_payload(&pseudo_live, Some(diff), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_keys_tokens_and_user_paths() {
        let raw = "python3 /Users/alice/dev/train.py --api-key=secret123 -H 'Bearer eyJhbGciOi12345678' sk-abcdef1234567890 C:\\Users\\alice\\app.exe";
        let out = redact_sensitive(raw);
        assert!(!out.contains("alice"));
        assert!(!out.contains("secret123"));
        assert!(!out.contains("eyJhbGciOi"));
        assert!(!out.contains("sk-abcdef1234567890"));
        assert!(out.contains("/Users/<USER>"));
        assert!(out.contains("C:\\Users\\<USER>"));
    }
}
