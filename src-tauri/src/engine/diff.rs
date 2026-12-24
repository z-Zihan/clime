use crate::models::{ResourceSnapshot, SnapshotDiff};
use std::collections::HashMap;

/// Computes structured differences between two automatic resource snapshots for timeline diff & AI diagnosis.
pub fn diff_snapshots(base: &ResourceSnapshot, target: &ResourceSnapshot) -> SnapshotDiff {
    let mut base_map: HashMap<&str, u8> = HashMap::new();
    for app in &base.top_apps {
        base_map.insert(app.name.as_str(), app.score);
    }

    let mut new_hogs = Vec::new();
    let mut surged_apps = Vec::new();
    let mut cooled_apps = Vec::new();

    for app in &target.top_apps {
        match base_map.remove(app.name.as_str()) {
            None if app.score >= 35 => new_hogs.push(format!("{} ({})", app.name, app.score)),
            Some(prev) if app.score >= prev + 12 => {
                surged_apps.push(format!("{} (+{} score)", app.name, app.score - prev));
            }
            Some(prev) if prev >= app.score + 12 => {
                cooled_apps.push(format!("{} (-{} score)", app.name, prev - app.score));
            }
            _ => {}
        }
    }

    SnapshotDiff {
        base_id: base.id.clone(),
        target_id: target.id.clone(),
        base_time_ms: base.created_at_ms,
        target_time_ms: target.created_at_ms,
        score_delta: target.macro_score as i16 - base.macro_score as i16,
        cpu_delta: ((target.cpu_total_pct - base.cpu_total_pct) * 10.0).round() / 10.0,
        swap_delta_bytes: target.swap_used_bytes as i64 - base.swap_used_bytes as i64,
        mem_pressure_delta: target.memory_pressure_pct as i16 - base.memory_pressure_pct as i16,
        new_hogs,
        surged_apps,
        cooled_apps,
    }
}
