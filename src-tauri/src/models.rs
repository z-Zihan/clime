use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllocationSlice {
    pub name: String,
    pub pct: u8,
    pub color: String,
    pub family_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChildProcessInfo {
    pub pid: u32,
    pub role: String,
    pub cmd: String,
    pub cpu_pct: f32,
    pub memory_bytes: u64,
    pub disk_bytes_per_sec: u64,
    pub is_hot: bool,
    pub is_protected: bool,
    pub run_time_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppFamily {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub icon_kind: String, // "terminal" | "browser" | "container" | "editor" | "chat" | "system" | "app"
    pub score: u8,
    pub cpu_pct: f32,
    pub gpu_pct: f32,
    pub memory_bytes: u64,
    pub disk_bytes_per_sec: u64,
    pub watts_est: f32,
    pub run_time_secs: u64,
    pub is_foreground: bool,
    pub is_background_hog: bool,
    pub is_marathon_alert: bool,
    pub is_paused: bool,
    pub is_protected: bool,
    pub can_pause: bool,
    pub process_count: usize,
    #[serde(default)]
    pub exe_path: Option<String>,
    pub trend: Vec<u8>,
    pub children: Vec<ChildProcessInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCapabilities {
    pub os: String,
    pub arch: String,
    pub supports_pause_signal: bool,
    pub temp_source: String,
    pub has_battery: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacroTelemetry {
    pub timestamp_ms: i64,
    pub macro_score: u8,
    pub headroom_pct: u8,
    pub cpu_total_pct: f32,
    pub gpu_est_pct: f32,
    pub temp_c: Option<f32>,
    pub thermal_state: String, // "nominal" | "fair" | "serious" | "critical"
    pub watts_est: f32,
    pub memory_pressure_pct: u8,
    pub memory_used_bytes: u64,
    pub memory_total_bytes: u64,
    pub swap_used_bytes: u64,
    pub disk_io_bytes_per_sec: u64,
    pub summary_zh: String,
    pub summary_en: String,
    pub allocations: Vec<AllocationSlice>,
    pub total_app_count: usize,
    #[serde(default)]
    pub macro_trend: Vec<u8>,
    pub apps: Vec<AppFamily>,
    pub capabilities: PlatformCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSnapshot {
    pub id: String,
    pub created_at_ms: i64,
    pub trigger_kind: String, // "scheduled" | "spike_thermal" | "spike_marathon" | "baseline"
    pub macro_score: u8,
    pub headroom_pct: u8,
    pub temp_c: Option<f32>,
    pub thermal_state: String,
    pub cpu_total_pct: f32,
    pub memory_pressure_pct: u8,
    pub swap_used_bytes: u64,
    pub disk_io_bytes_per_sec: u64,
    pub top_apps: Vec<AppFamily>,
    pub approx_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDiff {
    pub base_id: String,
    pub target_id: String,
    pub base_time_ms: i64,
    pub target_time_ms: i64,
    pub score_delta: i16,
    pub cpu_delta: f32,
    pub swap_delta_bytes: i64,
    pub mem_pressure_delta: i16,
    pub new_hogs: Vec<String>,
    pub surged_apps: Vec<String>,
    pub cooled_apps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotStats {
    pub total_count: usize,
    pub total_bytes: u64,
    pub oldest_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLogEntry {
    pub id: String,
    pub created_at_ms: i64,
    pub level: String,    // "info" | "action" | "warn" | "error"
    pub category: String, // "ui_click" | "tray" | "process" | "snapshot" | "ai" | "settings" | "system"
    pub message: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogStats {
    pub total_count: usize,
    pub error_count: usize,
    pub warn_count: usize,
    pub total_bytes: u64,
    pub oldest_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub provider: String, // "deepseek" | "glm" | "openai" | "ollama" | "custom"
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub auto_snapshot_minutes: u32, // 5 | 15 | 30 | 60
    pub auto_capture_spikes: bool,
    pub max_retention_days: u32, // 3 | 7 | 15 | 30
    #[serde(default = "default_log_retention_days")]
    pub log_max_retention_days: u32, // 3 | 7 | 15 | 30
    pub marathon_threshold_mins: u32,
    pub theme: String,   // "system" | "dark" | "light"
    pub language: String, // "zh-CN" | "en-US"
}

fn default_log_retention_days() -> u32 {
    7
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            provider: "deepseek".into(),
            base_url: "https://api.deepseek.com/v1".into(),
            model: "deepseek-reasoner".into(),
            has_api_key: false,
            auto_snapshot_minutes: 15,
            auto_capture_spikes: true,
            max_retention_days: 15,
            log_max_retention_days: default_log_retention_days(),
            marathon_threshold_mins: 10,
            theme: "system".into(),
            language: "zh-CN".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSettingsInput {
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
    pub auto_snapshot_minutes: u32,
    pub auto_capture_spikes: bool,
    pub max_retention_days: u32,
    #[serde(default = "default_log_retention_days")]
    pub log_max_retention_days: u32,
    pub marathon_threshold_mins: u32,
    pub theme: String,
    pub language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiActionSuggestion {
    pub priority: String, // "P0" | "P1" | "P2"
    pub title: String,
    pub description: String,
    pub action_type: String, // "pause" | "terminate" | "inspect" | "tip"
    pub target_family_id: Option<String>,
    pub target_pid: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosisResponse {
    pub model_used: String,
    pub used_offline_fallback: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
    pub summary: String,
    pub breakdown: Vec<String>,
    pub actions: Vec<AiActionSuggestion>,
    pub redacted_payload_preview: String,
    pub estimated_tokens: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatReply {
    pub ok: bool,
    pub model_used: String,
    pub reply: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionOutcome {
    pub ok: bool,
    pub message: String,
}
