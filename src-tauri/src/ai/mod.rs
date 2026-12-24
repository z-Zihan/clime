pub mod redactor;

use crate::models::{
    AiActionSuggestion, AiDiagnosisResponse, AppSettings, MacroTelemetry, SnapshotDiff,
};
use serde_json::{json, Value};

/// Diagnoses current telemetry + optional snapshot diff using configured OpenAI-compatible / Ollama LLM,
/// falling back gracefully to an offline deterministic rule engine when no key is configured or offline.
pub async fn run_diagnosis(
    settings: &AppSettings,
    api_key: Option<String>,
    live: &MacroTelemetry,
    diff: Option<&SnapshotDiff>,
    focus_app_id: Option<&str>,
    language: &str,
) -> AiDiagnosisResponse {
    let (redacted_json, est_tokens) =
        redactor::build_redacted_payload(live, diff, focus_app_id);

    let is_ollama = settings.provider == "ollama";
    let can_call_remote = is_ollama || api_key.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);

    if can_call_remote && !settings.base_url.is_empty() && !settings.model.is_empty() {
        let system_prompt = if language.starts_with("en") {
            "You are Thermal Sentinel, a concise macOS/Windows performance & thermal diagnostics engineer. Analyze the redacted JSON telemetry and snapshot diff. Respond in clean JSON with keys: summary (string, 2-3 sentences), breakdown (array of 3 short strings), actions (array of {priority:'P0'|'P1'|'P2', title, description, actionType:'pause'|'terminate'|'inspect'|'tip', targetFamilyId:null, targetPid:null})."
        } else {
            "你是 Thermal Sentinel（热力哨兵）macOS/Windows 性能与散热诊断专家。请基于脱敏后的整机宏观压力 JSON 和快照差分，输出严格 JSON（不要额外解释），包含字段：summary（2-3 句直击根因）、breakdown（3 条简短拆解字符串数组）、actions（数组，每项含 priority:'P0'|'P1'|'P2', title, description, actionType:'pause'|'terminate'|'inspect'|'tip', targetFamilyId:null, targetPid:null）。"
        };

        let endpoint = format!("{}/chat/completions", settings.base_url.trim_end_matches('/'));
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(28))
            .build();

        if let Ok(http) = client {
            let mut req = http.post(&endpoint).json(&json!({
                "model": settings.model,
                "temperature": 0.2,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": redacted_json }
                ]
            }));
            if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
                req = req.bearer_auth(key);
            }

            if let Ok(resp) = req.send().await {
                if resp.status().is_success() {
                    if let Ok(body) = resp.json::<Value>().await {
                        if let Some(content) = body["choices"][0]["message"]["content"].as_str() {
                            if let Some(parsed) = parse_ai_content(content) {
                                let (summary, breakdown, actions) = parsed;
                                return AiDiagnosisResponse {
                                    model_used: settings.model.clone(),
                                    used_offline_fallback: false,
                                    summary,
                                    breakdown,
                                    actions,
                                    redacted_payload_preview: redacted_json,
                                    estimated_tokens: est_tokens,
                                };
                            }
                        }
                    }
                }
            }
        }
    }

    // Offline deterministic fallback advisor (works immediately with zero API key!)
    build_offline_diagnosis(
        live,
        &settings.model,
        if is_ollama { "local-fallback" } else { "offline-advisor" },
        language,
        redacted_json,
        est_tokens,
    )
}

fn parse_ai_content(raw: &str) -> Option<(String, Vec<String>, Vec<AiActionSuggestion>)> {
    let cleaned = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let val: Value = serde_json::from_str(cleaned).ok()?;
    let summary = val["summary"].as_str()?.to_string();
    let breakdown = val["breakdown"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();
    let actions = val["actions"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    Some(AiActionSuggestion {
                        priority: v["priority"].as_str().unwrap_or("P1").to_string(),
                        title: v["title"].as_str()?.to_string(),
                        description: v["description"].as_str().unwrap_or("").to_string(),
                        action_type: v["actionType"].as_str().unwrap_or("inspect").to_string(),
                        target_family_id: v["targetFamilyId"].as_str().map(String::from),
                        target_pid: v["targetPid"].as_u64().map(|n| n as u32),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Some((summary, breakdown, actions))
}

fn build_offline_diagnosis(
    live: &MacroTelemetry,
    model_name: &str,
    tag: &str,
    language: &str,
    redacted_json: String,
    est_tokens: usize,
) -> AiDiagnosisResponse {
    let is_en = language.starts_with("en");
    let top = live.apps.first();

    let summary = if is_en {
        match top {
            Some(app) if live.macro_score >= 65 => format!(
                "System pressure is elevated at {}/100 ({}% headroom). The primary contributor is {} (score {}, CPU {:.0}%, {:.1} GB RAM).",
                live.macro_score,
                live.headroom_pct,
                app.name,
                app.score,
                app.cpu_pct,
                app.memory_bytes as f64 / (1024.0 * 1024.0 * 1024.0)
            ),
            Some(app) => format!(
                "System is stable ({}/100, {}% headroom). Top active consumer is {} (score {}, CPU {:.0}%).",
                live.macro_score, live.headroom_pct, app.name, app.score, app.cpu_pct
            ),
            None => "System telemetry looks calm with no dominant consumer.".into(),
        }
    } else {
        match top {
            Some(app) if live.macro_score >= 65 => format!(
                "整机宏观负荷偏高（{}/100，剩余可用余量 {}%）。首要消耗源为「{}」（综合分 {}，CPU {:.0}%，物理内存 {:.1} GB）。",
                live.macro_score,
                live.headroom_pct,
                app.name,
                app.score,
                app.cpu_pct,
                app.memory_bytes as f64 / (1024.0 * 1024.0 * 1024.0)
            ),
            Some(app) => format!(
                "整机运行平稳（{}/100，剩余可用余量 {}%），当前最高负载应用为「{}」（综合分 {}），无需紧急干预。",
                live.macro_score, live.headroom_pct, app.name, app.score
            ),
            None => "当前系统负载极低且无异常进程。".into(),
        }
    };

    let mut breakdown = Vec::new();
    let mut actions = Vec::new();

    if let Some(app) = top {
        let hot_child = app.children.iter().find(|c| c.is_hot).or_else(|| app.children.first());
        if is_en {
            breakdown.push(format!("Thermal state: {}, estimated power {:.1}W", live.thermal_state, live.watts_est));
            breakdown.push(format!("Memory pressure: {}%, CPU total: {:.0}%", live.memory_pressure_pct, live.cpu_total_pct));
            if app.is_marathon_alert {
                breakdown.push(format!("Long-running alert: {} active for {} mins", app.name, app.run_time_secs / 60));
            }
        } else {
            breakdown.push(format!("热力与功耗状态：{}，预估整机功耗 {:.1}W", live.thermal_state, live.watts_est));
            breakdown.push(format!("内存压力 {}%，整机 CPU 占用 {:.0}%", live.memory_pressure_pct, live.cpu_total_pct));
            if app.is_marathon_alert {
                breakdown.push(format!("长时任务提醒：「{}」已连续高运营 {} 分钟", app.name, app.run_time_secs / 60));
            }
        }

        if live.macro_score >= 50 && !app.is_protected {
            if app.can_pause && hot_child.is_some() {
                actions.push(AiActionSuggestion {
                    priority: "P0".into(),
                    title: if is_en {
                        format!("Gently pause {}", app.name)
                    } else {
                        format!("温和暂停「{}」(SIGSTOP)", app.name)
                    },
                    description: if is_en {
                        "Freezes execution without losing progress; resume anytime in Detail Mode.".into()
                    } else {
                        "保留当前现场与进度，迅速降低发热，随时可在详情页一键恢复。".into()
                    },
                    action_type: "pause".into(),
                    target_family_id: Some(app.id.clone()),
                    target_pid: hot_child.map(|c| c.pid),
                });
            } else if let Some(child) = hot_child {
                actions.push(AiActionSuggestion {
                    priority: "P1".into(),
                    title: if is_en {
                        format!("Inspect or stop hot child PID {}", child.pid)
                    } else {
                        format!("在详情页检查或单点结束子进程 (PID {})", child.pid)
                    },
                    description: format!("{} · CPU {:.0}%", child.role, child.cpu_pct),
                    action_type: "terminate".into(),
                    target_family_id: Some(app.id.clone()),
                    target_pid: Some(child.pid),
                });
            }
        }
    }

    AiDiagnosisResponse {
        model_used: format!("{} ({})", model_name, tag),
        used_offline_fallback: true,
        summary,
        breakdown,
        actions,
        redacted_payload_preview: redacted_json,
        estimated_tokens: est_tokens,
    }
}
