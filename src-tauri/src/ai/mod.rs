pub mod redactor;

use crate::models::{
    AiActionSuggestion, AiChatReply, AiDiagnosisResponse, AppSettings, MacroTelemetry, SnapshotDiff,
};
use serde_json::{json, Value};
use std::time::Instant;

#[derive(Debug, Clone)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub message: String,
}

/// Builds candidate OpenAI-compatible `/chat/completions` endpoints from a user-supplied base URL.
/// Bare gateway roots like `https://api-gateway.glm.ai` automatically prioritize `/v1/chat/completions`,
/// eliminating HTTP 404/405 errors when users omit `/v1`.
fn candidate_endpoints(base_url: &str) -> Vec<String> {
    let clean = base_url.trim().trim_end_matches('/');
    if clean.is_empty() {
        return vec![];
    }
    if clean.ends_with("/chat/completions") {
        return vec![clean.to_string()];
    }
    // Check whether URL already has a path after scheme://host
    let has_path = clean
        .split_once("://")
        .map(|(_, rest)| rest.contains('/'))
        .unwrap_or(false);

    if !has_path {
        vec![
            format!("{clean}/v1/chat/completions"),
            format!("{clean}/chat/completions"),
            format!("{clean}/v4/chat/completions"),
        ]
    } else {
        vec![format!("{clean}/chat/completions")]
    }
}

/// Sends a tiny real chat-completion probe to verify baseUrl + model + API key connectivity.
pub async fn test_connection(settings: &AppSettings, api_key: Option<String>) -> ConnectionTestResult {
    let started = Instant::now();
    let is_ollama = settings.provider == "ollama";
    if settings.base_url.trim().is_empty() {
        return ConnectionTestResult {
            ok: false,
            latency_ms: 0,
            message: "Base URL is empty".into(),
        };
    }
    if settings.model.trim().is_empty() {
        return ConnectionTestResult {
            ok: false,
            latency_ms: 0,
            message: "Model name is empty".into(),
        };
    }
    if !is_ollama && api_key.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true) {
        return ConnectionTestResult {
            ok: false,
            latency_ms: 0,
            message: "API Key 未配置或未能从系统钥匙串读取（请重新粘贴 API Key 并保存）".into(),
        };
    }

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return ConnectionTestResult {
                ok: false,
                latency_ms: started.elapsed().as_millis() as u64,
                message: format!("HTTP client init failed: {e}"),
            }
        }
    };

    let endpoints = candidate_endpoints(&settings.base_url);
    let mut last_err = String::new();

    for endpoint in &endpoints {
        let req = http_post_chat(
            &client,
            endpoint,
            settings,
            api_key.as_deref(),
            &[json!({ "role": "user", "content": "Reply with exact word: OK" })],
            Some(16),
        );
        match req.send().await {
            Ok(resp) => {
                let status = resp.status();
                let body_text = resp.text().await.unwrap_or_default();
                let latency_ms = started.elapsed().as_millis() as u64;
                if status.is_success() {
                    match serde_json::from_str::<Value>(&body_text) {
                        Ok(body) => {
                            if extract_message_text(&body).is_some() {
                                return ConnectionTestResult {
                                    ok: true,
                                    latency_ms,
                                    message: format!(
                                        "Connected to {} via {} ({}ms)",
                                        settings.model, endpoint, latency_ms
                                    ),
                                };
                            }
                            last_err = format!("HTTP 200 from {endpoint} but empty assistant content");
                        }
                        Err(e) => {
                            last_err = format!("Invalid JSON response from {endpoint}: {e}");
                        }
                    }
                } else {
                    last_err = format!(
                        "HTTP {} from {}: {}",
                        status.as_u16(),
                        endpoint,
                        truncate_error_body(&body_text)
                    );
                    // Retry next candidate only on 404/405 path mismatches
                    if status.as_u16() != 404 && status.as_u16() != 405 {
                        break;
                    }
                }
            }
            Err(e) => {
                last_err = format!("Network error calling {endpoint}: {e}");
                break;
            }
        }
    }

    ConnectionTestResult {
        ok: false,
        latency_ms: started.elapsed().as_millis() as u64,
        message: last_err,
    }
}

fn http_post_chat(
    client: &reqwest::Client,
    endpoint: &str,
    settings: &AppSettings,
    api_key: Option<&str>,
    messages: &[Value],
    max_tokens: Option<u32>,
) -> reqwest::RequestBuilder {
    let mut payload = json!({
        "model": settings.model,
        "temperature": 0.2,
        "messages": messages
    });
    if let Some(mt) = max_tokens {
        payload["max_tokens"] = json!(mt);
    }
    let mut req = client.post(endpoint).json(&payload);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key);
    }
    let _ = endpoint;
    let _ = settings;
    req
}

/// Diagnoses current telemetry + optional snapshot diff using the configured real OpenAI-compatible / Ollama LLM.
/// Surfaces the exact HTTP/network/Keychain error reason if the remote call fails instead of failing silently.
pub async fn run_diagnosis(
    settings: &AppSettings,
    api_key_res: Result<Option<String>, String>,
    live: &MacroTelemetry,
    diff: Option<&SnapshotDiff>,
    focus_app_id: Option<&str>,
    language: &str,
) -> AiDiagnosisResponse {
    let (redacted_json, est_tokens) =
        redactor::build_redacted_payload(live, diff, focus_app_id);

    let is_ollama = settings.provider == "ollama";
    let mut error_detail: Option<String> = None;

    let resolved_key = match api_key_res {
        Ok(k) => k,
        Err(e) => {
            error_detail = Some(e);
            None
        }
    };

    let has_key = resolved_key
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    if error_detail.is_none() && !is_ollama && !has_key {
        error_detail = Some(if language.starts_with("en") {
            "No API Key stored in OS Keychain. Open Settings, paste your API Key, and save.".into()
        } else {
            "系统钥匙串中未读到 API Key，请前往「模型与设置」粘贴并保存 API Key。".into()
        });
    } else if error_detail.is_none() && (settings.base_url.trim().is_empty() || settings.model.trim().is_empty()) {
        error_detail = Some("Base URL or Model Name is empty.".into());
    }

    let can_call_remote =
        (is_ollama || has_key) && !settings.base_url.trim().is_empty() && !settings.model.trim().is_empty();

    if can_call_remote && error_detail.is_none() {
        let system_prompt = if language.starts_with("en") {
            "You are Clime, a plain-spoken macOS/Windows performance & thermal assistant for everyday and developer users. \
Rules: \
1) NEVER output raw JSON/code field names such as macroScore, critical, serious, headroomPct, or thermalState; translate them into clear plain language (e.g. 'high thermal load', 'pressure 84/100'). \
2) Users often do NOT know what a system daemon or process does, or whether it is safe to close. For every major process mentioned, explicitly state: (a) what this program/service is (built-in OS daemon vs third-party app vs dev script), and (b) whether it is safe to close/pause/restart (and what happens if stopped). \
3) Do NOT repeat the same facts between summary and breakdown. \
4) Respond ONLY with valid JSON matching: \
{\
  \"summary\": \"1-2 concise plain sentences answering what is slowing down/heating up the machine and the primary root cause.\",\
  \"breakdown\": [\"3-4 short bullet strings explaining each top abnormal process/system factor: what it does + whether safe to close/pause + key measured metric\"],\
  \"actions\": [{\"priority\":\"P0|P1|P2\",\"title\":\"clear short action title\",\"description\":\"what it does and safety/data-loss note\",\"actionType\":\"pause|terminate|inspect|tip\",\"targetFamilyId\":\"matching apps[].id or null\",\"targetPid\":\"matching child PID number or null\"}]\
} \
Only use actionType 'pause' for non-protected pausable apps, 'terminate' for safe single-PID termination, 'inspect' to highlight an app in detail view, and 'tip' for OS settings / manual steps (e.g. macOS system daemons that should be restarted safely or checked in System Settings)."
        } else {
            "你是 Clime（机候）的电脑性能与散热诊断助手，面向普通用户与开发者，请用通俗易懂、直接明了的中文回答。\
必须遵守以下规则：\
1) 严禁直接输出原始字段名或英文状态码（如 macroScore、critical、serious、headroomPct、thermalState），必须改写为大白话（例如「整机负载偏高（84/100）」「机身处于高温降频边缘」）。\
2) 用户往往不知道这些进程是干嘛的、能不能关。凡提到主要异常进程或后台服务，必须说清两点：① 它是什么程序（系统自带核心服务 / 第三方软件 / 本地开发脚本，负责什么）；② 能不能安全关掉或暂停（会不会丢数据、是否需要手动重启还是系统会自动拉起）。\
3) summary 与 breakdown 严禁重复车轱辘话：summary 用 1-2 句话直接说清当前卡顿/发热的主因与紧急程度；breakdown 用 3-4 条精简要点分别说清主要异常进程（是什么 + 能不能关 + 实测数据）或内存/温度瓶颈。\
4) 只输出严格合法 JSON（不要包裹 markdown 代码块），格式如下：\
{\"summary\":\"1-2 句直击主因的结论\",\"breakdown\":[\"要点1（含程序用途、能否安全关闭与实测数据）\",\"要点2\",\"要点3\"],\"actions\":[{\"priority\":\"P0|P1|P2\",\"title\":\"明确的处理动作\",\"description\":\"具体怎么做以及是否安全/会不会丢数据\",\"actionType\":\"pause|terminate|inspect|tip\",\"targetFamilyId\":\"对应 apps[].id 或 null\",\"targetPid\":null}]}\
其中 actionType 说明：仅对非受保护的第三方/脚本任务使用 pause（温和暂停）或 terminate（结束指定子进程 PID）；仅想定位查看时用 inspect；对于系统内置服务（如 accountsd/contactsd 建议安全重启或在系统设置排查）或手动操作，一律使用 tip，不要误导用户强杀系统核心进程。"
        };

        match call_chat_completion(
            settings,
            resolved_key.as_deref(),
            vec![
                json!({ "role": "system", "content": system_prompt }),
                json!({ "role": "user", "content": redacted_json }),
            ],
            None,
        )
        .await
        {
            Ok(content) => {
                let (summary, breakdown, actions) = parse_ai_content_or_prose(&content, language);
                return AiDiagnosisResponse {
                    model_used: settings.model.clone(),
                    used_offline_fallback: false,
                    error_detail: None,
                    summary,
                    breakdown,
                    actions,
                    redacted_payload_preview: redacted_json,
                    estimated_tokens: est_tokens,
                };
            }
            Err(e) => {
                error_detail = Some(e);
            }
        }
    }

    let mut fallback = build_offline_diagnosis(
        live,
        &settings.model,
        if error_detail.is_some() { "fallback" } else { "offline" },
        language,
        redacted_json,
        est_tokens,
    );
    fallback.error_detail = error_detail;
    fallback
}

/// Real LLM follow-up Q&A backed by live redacted telemetry + prior diagnosis context.
pub async fn ask_followup(
    settings: &AppSettings,
    api_key_res: Result<Option<String>, String>,
    live: &MacroTelemetry,
    diff: Option<&SnapshotDiff>,
    focus_app_id: Option<&str>,
    prior_summary: Option<&str>,
    question: &str,
    language: &str,
) -> AiChatReply {
    let clean_q = redactor::redact_sensitive(question.trim());
    if clean_q.is_empty() {
        return AiChatReply {
            ok: false,
            model_used: settings.model.clone(),
            reply: String::new(),
            error_detail: Some("Question is empty".into()),
        };
    }

    let resolved_key = match api_key_res {
        Ok(k) => k,
        Err(e) => {
            return AiChatReply {
                ok: false,
                model_used: settings.model.clone(),
                reply: String::new(),
                error_detail: Some(format!("钥匙串读取 API Key 失败：{e}")),
            };
        }
    };

    let is_ollama = settings.provider == "ollama";
    if !is_ollama && resolved_key.as_deref().map(|s| s.trim().is_empty()).unwrap_or(true) {
        return AiChatReply {
            ok: false,
            model_used: settings.model.clone(),
            reply: String::new(),
            error_detail: Some(if language.starts_with("en") {
                "No API Key found in OS Keychain. Please configure your API key in Settings first.".into()
            } else {
                "未检测到 API Key，请先在「模型与设置」中填写并保存 API Key。".into()
            }),
        };
    }

    if settings.base_url.trim().is_empty() || settings.model.trim().is_empty() {
        return AiChatReply {
            ok: false,
            model_used: settings.model.clone(),
            reply: String::new(),
            error_detail: Some("请先在设置中填写接口地址 URL 和模型名称。".into()),
        };
    }

    let (redacted_json, _) = redactor::build_redacted_payload(live, diff, focus_app_id);
    let sys_prompt = if language.starts_with("en") {
        "You are Clime, a plain-spoken macOS/Windows performance assistant. Answer strictly based on the live telemetry below—never invent processes or metrics, and never print raw JSON keys like macroScore/critical. \
When the user asks about a program or asks what to do, structure your short Markdown answer clearly: \
1) **What it is** (built-in OS service vs user app vs dev script, and what job it does); \
2) **Can I close or pause it?** (yes / pause only / restart safely — explicitly state whether data will be lost or if the OS restarts it automatically); \
3) **Concrete next steps** (ordered, easy to execute in under 30 seconds)."
    } else {
        "你是 Clime（机候）的电脑性能与散热助手，请严格基于下方实时遥测数据用通俗、精炼的中文 Markdown 回答，不要编造不存在的进程或指标，严禁出现 macroScore、critical 等原始英文字段名。\
当用户询问某个进程或排查方案时，请按清晰结构直接说明：\
1. **这个程序是干嘛的**：是大白话说明它属于 macOS/Windows 系统自带服务、第三方软件还是本地脚本，以及它负责什么。\
2. **能不能安全关闭 / 暂停 / 重启**：直接给明确结论（能直接关 / 建议暂停 / 建议安全重启 / 核心进程切勿强杀），并说清会不会丢数据、关闭后会不会自动拉起。\
3. **具体操作步骤**：给出 1-3 条简洁、马上能照着做的步骤。"
    };

    let mut user_msg = format!("【当前实时系统遥测】\n{redacted_json}\n");
    if let Some(prev) = prior_summary.filter(|s| !s.trim().is_empty()) {
        user_msg.push_str(&format!("\n【上一次诊断结论】\n{prev}\n"));
    }
    user_msg.push_str(&format!("\n【用户追问】\n{clean_q}"));

    match call_chat_completion(
        settings,
        resolved_key.as_deref(),
        vec![
            json!({ "role": "system", "content": sys_prompt }),
            json!({ "role": "user", "content": user_msg }),
        ],
        None,
    )
    .await
    {
        Ok(answer) => AiChatReply {
            ok: true,
            model_used: settings.model.clone(),
            reply: answer,
            error_detail: None,
        },
        Err(e) => AiChatReply {
            ok: false,
            model_used: settings.model.clone(),
            reply: String::new(),
            error_detail: Some(e),
        },
    }
}

async fn call_chat_completion(
    settings: &AppSettings,
    api_key: Option<&str>,
    messages: Vec<Value>,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let endpoints = candidate_endpoints(&settings.base_url);
    let mut last_err = String::new();

    for endpoint in &endpoints {
        let resp = match http_post_chat(&client, endpoint, settings, api_key, &messages, max_tokens)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return Err(format!("请求接口失败 ({endpoint}): {e}")),
        };

        let status = resp.status();
        let body_text = resp
            .text()
            .await
            .map_err(|e| format!("读取响应失败 ({endpoint}): {e}"))?;

        if status.is_success() {
            let body: Value = serde_json::from_str(&body_text)
                .map_err(|e| format!("响应不是有效 JSON ({endpoint}): {e}"))?;
            if let Some(text) = extract_message_text(&body) {
                return Ok(text);
            }
            last_err = format!(
                "接口返回 200 但未找到有效内容 ({endpoint}): {}",
                truncate_error_body(&body_text)
            );
        } else {
            last_err = format!(
                "HTTP {} ({}): {}",
                status.as_u16(),
                endpoint,
                truncate_error_body(&body_text)
            );
            // Only try alternate path prefix if server returned 404/405 route mismatch
            if status.as_u16() != 404 && status.as_u16() != 405 {
                return Err(last_err);
            }
        }
    }

    Err(last_err)
}

fn extract_message_text(body: &Value) -> Option<String> {
    let msg = &body["choices"][0]["message"];
    if let Some(c) = msg["content"].as_str() {
        let trimmed = strip_think_tags(c);
        if !trimmed.is_empty() {
            return Some(trimmed);
        }
    }
    // Reasoning models (GLM / DeepSeek-R1) occasionally place text in reasoning_content
    if let Some(rc) = msg["reasoning_content"].as_str() {
        let trimmed = rc.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn strip_think_tags(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    while let (Some(start), Some(end)) = (s.find("<think>"), s.find("</think>")) {
        if end > start {
            s.replace_range(start..(end + "</think>".len()), "");
        } else {
            break;
        }
    }
    s.trim().to_string()
}

fn truncate_error_body(body: &str) -> String {
    let flat = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.len() > 240 {
        format!("{}...", &flat[..240])
    } else if flat.is_empty() {
        "(empty body)".into()
    } else {
        flat
    }
}

fn parse_ai_content_or_prose(
    raw: &str,
    _language: &str,
) -> (String, Vec<String>, Vec<AiActionSuggestion>) {
    let cleaned_raw = strip_think_tags(raw);
    // Extract outermost JSON object even if wrapped in markdown fences or explanatory prose
    let candidate = if let (Some(l), Some(r)) = (cleaned_raw.find('{'), cleaned_raw.rfind('}')) {
        if r > l {
            &cleaned_raw[l..=r]
        } else {
            cleaned_raw.trim()
        }
    } else {
        cleaned_raw.trim()
    };

    if let Ok(val) = serde_json::from_str::<Value>(candidate) {
        if let Some(summary) = val["summary"].as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            let breakdown = val["breakdown"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let actions = val["actions"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| {
                            let ty = v["actionType"]
                                .as_str()
                                .or_else(|| v["action_type"].as_str())
                                .unwrap_or("inspect")
                                .to_string();
                            Some(AiActionSuggestion {
                                priority: v["priority"].as_str().unwrap_or("P1").to_string(),
                                title: v["title"].as_str()?.to_string(),
                                description: v["description"].as_str().unwrap_or("").to_string(),
                                action_type: ty,
                                target_family_id: v["targetFamilyId"]
                                    .as_str()
                                    .or_else(|| v["target_family_id"].as_str())
                                    .map(String::from),
                                target_pid: v["targetPid"]
                                    .as_u64()
                                    .or_else(|| v["target_pid"].as_u64())
                                    .map(|n| n as u32),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            return (summary, breakdown, actions);
        }
    }

    // If the model replied in clean prose/markdown rather than JSON, show its REAL answer directly!
    (cleaned_raw.trim().to_string(), vec![], vec![])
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
        error_detail: None,
        summary,
        breakdown,
        actions,
        redacted_payload_preview: redacted_json,
        estimated_tokens: est_tokens,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prioritizes_v1_for_bare_gateway_urls_and_parses_prose() {
        let eps = candidate_endpoints("https://api-gateway.glm.ai");
        assert_eq!(eps[0], "https://api-gateway.glm.ai/v1/chat/completions");
        assert_eq!(eps[1], "https://api-gateway.glm.ai/chat/completions");

        let versioned = candidate_endpoints("https://api.deepseek.com/v1/");
        assert_eq!(versioned, vec!["https://api.deepseek.com/v1/chat/completions"]);

        let (sum, _, _) = parse_ai_content_or_prose("<think>thinking</think>\nCPU load is driven by ZCode.", "en-US");
        assert_eq!(sum, "CPU load is driven by ZCode.");
    }
}
