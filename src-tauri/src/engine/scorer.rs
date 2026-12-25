use crate::engine::aggregator::aggregate_processes;
use crate::models::{AllocationSlice, MacroTelemetry};
use crate::platform::RawSystemSample;
use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, OnceLock};

static MACRO_TREND_RING: OnceLock<Mutex<VecDeque<u8>>> = OnceLock::new();

fn push_macro_trend(score: u8) -> Vec<u8> {
    let lock = MACRO_TREND_RING.get_or_init(|| Mutex::new(VecDeque::with_capacity(64)));
    let mut ring = lock.lock().unwrap();
    ring.push_back(score);
    while ring.len() > 60 {
        ring.pop_front();
    }
    ring.iter().copied().collect()
}

const PALETTE: &[&str] = &[
    "#ef4444",
    "#f97316",
    "#a855f7",
    "#38bdf8",
    "#f59e0b",
];

/// Computes holistic 0-100 macro pressure score, headroom %, 100% resource allocation bar,
/// and updates rolling 30-minute per-app history trends.
pub fn score_macro_sample(
    sample: &RawSystemSample,
    marathon_secs: u64,
    history: &mut HashMap<String, Vec<u8>>,
) -> MacroTelemetry {
    let mut apps = aggregate_processes(&sample.processes, marathon_secs, sample.memory_total_bytes);
    for app in &mut apps {
        let entry = history.entry(app.id.clone()).or_default();
        entry.push(app.score);
        if entry.len() > 36 {
            let excess = entry.len() - 36;
            entry.drain(0..excess);
        }
        app.trend = entry.clone();
    }

    let mem_ratio = (sample.memory_used_bytes as f64 / sample.memory_total_bytes.max(1) as f64) * 100.0;
    let swap_gb = sample.swap_used_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
    let swap_penalty = (swap_gb * 2.4).min(22.0);
    let mem_pressure_pct = (mem_ratio + swap_penalty).round().clamp(0.0, 100.0) as u8;

    let s_cpu = sample.cpu_total_pct.clamp(0.0, 100.0);
    let s_gpu = sample.gpu_est_pct.clamp(0.0, 100.0);
    let io_mb_s = sample.disk_io_bytes_per_sec as f32 / (1024.0 * 1024.0);
    let s_io = (io_mb_s / 2.6).clamp(0.0, 100.0);

    let base_thermal = if let Some(t) = sample.temp_c {
        ((t - 34.0) / 52.0 * 100.0).clamp(0.0, 100.0)
    } else {
        (s_cpu * 0.72 + s_gpu * 0.28).clamp(10.0, 100.0)
    };

    let thermal_penalty = if base_thermal >= 85.0 {
        14.0
    } else if base_thermal >= 68.0 {
        7.0
    } else {
        0.0
    };

    let raw_macro = 0.34 * s_cpu
        + 0.28 * base_thermal
        + 0.26 * (mem_pressure_pct as f32)
        + 0.12 * s_io
        + thermal_penalty;
    let macro_score = raw_macro.round().clamp(4.0, 96.0) as u8;
    let headroom_pct = 100u8.saturating_sub(macro_score);

    let thermal_state = if macro_score >= 80 || base_thermal >= 82.0 {
        "critical"
    } else if macro_score >= 66 || base_thermal >= 68.0 {
        "serious"
    } else if macro_score >= 40 {
        "fair"
    } else {
        "nominal"
    }
    .to_string();

    // Build closed 100% resource allocation bar across Top 3 + System + Free Headroom
    let mut allocations: Vec<AllocationSlice> = Vec::new();
    let occupied_budget = macro_score.saturating_sub(4);
    let mut remaining = occupied_budget;

    for (idx, app) in apps.iter().take(3).enumerate() {
        if remaining == 0 {
            break;
        }
        let share = ((occupied_budget as f32) * (0.52 / (idx as f32 + 1.0)))
            .round()
            .clamp(3.0, remaining as f32) as u8;
        remaining = remaining.saturating_sub(share);
        allocations.push(AllocationSlice {
            name: short_label(&app.name),
            pct: share,
            color: PALETTE[idx % PALETTE.len()].to_string(),
            family_id: Some(app.id.clone()),
        });
    }

    let system_pct = remaining.max(3).min(occupied_budget.max(3));
    allocations.push(AllocationSlice {
        name: "System".into(),
        pct: system_pct,
        color: "#475569".into(),
        family_id: None,
    });
    allocations.push(AllocationSlice {
        name: "Headroom".into(),
        pct: headroom_pct,
        color: "rgba(34, 197, 94, 0.45)".into(),
        family_id: None,
    });

    let top_name = apps
        .first()
        .map(|a| short_label(&a.name))
        .unwrap_or_else(|| "System".into());

    let (summary_zh, summary_en) = if macro_score >= 72 {
        (
            format!("整机负载高（余量 {}%），主要受「{}」拖累", headroom_pct, top_name),
            format!("High system pressure ({}% headroom), led by {}", headroom_pct, top_name),
        )
    } else if macro_score >= 45 {
        (
            format!("整机负载偏忙（余量 {}%），「{}」占用最高", headroom_pct, top_name),
            format!("Moderate load ({}% headroom), top consumer is {}", headroom_pct, top_name),
        )
    } else {
        (
            format!("整机运行轻松凉爽，剩余可用余量 {}%", headroom_pct),
            format!("System cool & responsive with {}% headroom", headroom_pct),
        )
    };

    let macro_trend = push_macro_trend(macro_score);

    MacroTelemetry {
        timestamp_ms: sample.timestamp_ms,
        macro_score,
        headroom_pct,
        cpu_total_pct: (sample.cpu_total_pct * 10.0).round() / 10.0,
        gpu_est_pct: (sample.gpu_est_pct * 10.0).round() / 10.0,
        temp_c: sample.temp_c.map(|t| (t * 10.0).round() / 10.0),
        thermal_state,
        watts_est: sample.watts_est,
        memory_pressure_pct: mem_pressure_pct,
        memory_used_bytes: sample.memory_used_bytes,
        memory_total_bytes: sample.memory_total_bytes,
        swap_used_bytes: sample.swap_used_bytes,
        disk_io_bytes_per_sec: sample.disk_io_bytes_per_sec,
        summary_zh,
        summary_en,
        allocations,
        total_app_count: apps.len(),
        macro_trend,
        apps,
        capabilities: sample.capabilities.clone(),
    }
}

fn short_label(name: &str) -> String {
    let cleaned = name
        .trim_start_matches("Terminal · ")
        .trim_start_matches("macapp:")
        .trim_start_matches("winapp:");
    cleaned.split_whitespace().next().unwrap_or(cleaned).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::PlatformCapabilities;
    use crate::platform::RawProcess;
    use std::collections::HashMap;

    #[test]
    fn computes_macro_score_headroom_and_allocation_slices() {
        let sample = RawSystemSample {
            timestamp_ms: 1_700_000_000_000,
            cpu_total_pct: 82.0,
            gpu_est_pct: 60.0,
            temp_c: Some(82.0),
            watts_est: 24.5,
            memory_used_bytes: 20 * 1024 * 1024 * 1024,
            memory_total_bytes: 24 * 1024 * 1024 * 1024,
            swap_used_bytes: 5 * 1024 * 1024 * 1024,
            disk_io_bytes_per_sec: 180 * 1024 * 1024,
            processes: vec![RawProcess {
                pid: 100,
                ppid: 1,
                name: "python3".into(),
                exe: "/usr/bin/python3".into(),
                cmd: "python3 train.py".into(),
                cpu_pct: 240.0,
                memory_bytes: 4 * 1024 * 1024 * 1024,
                disk_bytes_per_sec: 100 * 1024 * 1024,
                run_time_secs: 2400,
                is_protected: false,
            }],
            capabilities: PlatformCapabilities {
                os: "macos".into(),
                arch: "arm64".into(),
                supports_pause_signal: true,
                temp_source: "Thermal Load Model".into(),
                has_battery: true,
            },
        };
        let mut history = HashMap::new();
        let result = score_macro_sample(&sample, 600, &mut history);
        assert!(result.macro_score >= 70);
        assert_eq!(result.headroom_pct, 100 - result.macro_score);
        assert!(result.allocations.len() >= 3);
    }
}
