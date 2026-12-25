use crate::models::{AppFamily, ChildProcessInfo};
use crate::platform::RawProcess;
use std::collections::HashMap;

/// Extracts logical app family identity across macOS (.app bundles) and Windows (Program Files / AppData).
pub fn aggregate_processes(raw: &[RawProcess], marathon_secs: u64, total_memory_bytes: u64) -> Vec<AppFamily> {
    let by_pid: HashMap<u32, &RawProcess> = raw.iter().map(|p| (p.pid, p)).collect();
    let mut groups: HashMap<String, Vec<&RawProcess>> = HashMap::new();

    for proc_ in raw {
        if proc_.pid == 0 || proc_.name == "System Idle Process" {
            continue;
        }
        let family_key = resolve_family_key(proc_, &by_pid, 0);
        groups.entry(family_key).or_default().push(proc_);
    }

    let mem_denom = total_memory_bytes.max(1024 * 1024 * 1024) as f64;
    let mut families: Vec<AppFamily> = groups
        .into_iter()
        .map(|(key, mut procs)| {
            procs.sort_by(|a, b| {
                b.cpu_pct
                    .partial_cmp(&a.cpu_pct)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| b.memory_bytes.cmp(&a.memory_bytes))
            });

            let cpu_pct: f32 = procs.iter().map(|p| p.cpu_pct).sum();
            let memory_bytes: u64 = procs.iter().map(|p| p.memory_bytes).sum();
            let disk_bps: u64 = procs.iter().map(|p| p.disk_bytes_per_sec).sum();
            let max_runtime = procs.iter().map(|p| p.run_time_secs).max().unwrap_or(0);
            let is_protected = procs.iter().all(|p| p.is_protected);
            let lead = procs[0];
            let exe_path = extract_reveal_path(&lead.exe);

            let display_name = friendly_family_name(&key, lead);
            let icon_kind = detect_icon_kind(&key, &display_name).to_string();
            let is_cli = icon_kind == "terminal";
            let gpu_est = estimate_gpu_pct(&display_name, cpu_pct);

            let cpu_contrib = (cpu_pct / 180.0 * 45.0).min(48.0);
            let mem_gb = memory_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
            let mem_contrib = (((memory_bytes as f64 / mem_denom) as f32) * 36.0).min(36.0);
            let io_contrib = ((disk_bps as f32 / (120.0 * 1024.0 * 1024.0)) * 12.0).min(12.0);
            let bg_bonus: f32 = if max_runtime >= marathon_secs && cpu_pct >= 35.0 {
                14.0
            } else {
                0.0
            };
            let score = (cpu_contrib + mem_contrib + io_contrib + bg_bonus)
                .round()
                .clamp(1.0, 99.0) as u8;

            let is_marathon = max_runtime >= marathon_secs && (cpu_pct >= 45.0 || mem_gb >= 3.0);
            let watts_est = (((cpu_pct / 100.0) * 7.2 + (gpu_est / 100.0) * 4.0) * 10.0).round() / 10.0;

            let children: Vec<ChildProcessInfo> = procs
                .iter()
                .take(12)
                .map(|p| ChildProcessInfo {
                    pid: p.pid,
                    role: human_child_role(&p.name, &p.cmd),
                    cmd: p.cmd.clone(),
                    cpu_pct: (p.cpu_pct * 10.0).round() / 10.0,
                    memory_bytes: p.memory_bytes,
                    disk_bytes_per_sec: p.disk_bytes_per_sec,
                    is_hot: p.cpu_pct >= 40.0 || p.memory_bytes >= 1_500_000_000,
                    is_protected: p.is_protected,
                    run_time_secs: p.run_time_secs,
                })
                .collect();

            let subtitle = format!(
                "{} · {} {}",
                if is_cli { "CLI / Background Task" } else { "App Family" },
                procs.len(),
                if procs.len() == 1 { "process" } else { "processes" }
            );

            AppFamily {
                id: key,
                name: display_name,
                subtitle,
                icon_kind,
                score,
                cpu_pct: (cpu_pct * 10.0).round() / 10.0,
                gpu_pct: (gpu_est * 10.0).round() / 10.0,
                memory_bytes,
                disk_bytes_per_sec: disk_bps,
                watts_est,
                run_time_secs: max_runtime,
                is_foreground: false,
                is_background_hog: is_marathon,
                is_marathon_alert: is_marathon,
                is_paused: false,
                is_protected,
                can_pause: is_cli && !is_protected,
                process_count: procs.len(),
                exe_path,
                trend: vec![score],
                children,
            }
        })
        .collect();

    families.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| b.memory_bytes.cmp(&a.memory_bytes)));
    families.truncate(25);
    families
}

fn resolve_family_key(p: &RawProcess, by_pid: &HashMap<u32, &RawProcess>, depth: usize) -> String {
    // 1. macOS .app bundle extraction (handles Chrome, Electron, VS Code, WeChat, Docker Desktop)
    if let Some(app_name) = extract_macos_app_bundle(&p.exe) {
        return format!("macapp:{}", app_name);
    }

    // 2. Windows desktop app directory extraction
    if let Some(win_app) = extract_windows_app_group(&p.exe) {
        return format!("winapp:{}", win_app);
    }

    // 3. CLI / scripting runtimes: distinguish standalone tasks by command line prefix
    let lower_name = p.name.to_lowercase();
    if matches!(
        lower_name.as_str(),
        "python" | "python3" | "node" | "bun" | "deno" | "cargo" | "rustc" | "go" | "ffmpeg" | "java" | "ruby"
    ) {
        let script_tag = p
            .cmd
            .split_whitespace()
            .nth(1)
            .map(|s| s.rsplit('/').next().unwrap_or(s))
            .unwrap_or(&p.name);
        return format!("cli:{}:{}", p.name, script_tag);
    }

    // 4. Parent inheritance for helper children
    if depth < 3 && p.ppid > 1 {
        if let Some(parent) = by_pid.get(&p.ppid) {
            if !parent.name.to_lowercase().contains("launchd")
                && !parent.name.eq_ignore_ascii_case("explorer.exe")
                && !parent.name.to_lowercase().contains("services.exe")
            {
                return resolve_family_key(parent, by_pid, depth + 1);
            }
        }
    }

    format!("proc:{}", p.name)
}

fn extract_reveal_path(path: &str) -> Option<String> {
    if path.is_empty() {
        return None;
    }
    if let Some(idx) = path.find(".app/") {
        return Some(format!("{}.app", &path[..idx]));
    }
    Some(path.to_string())
}

fn extract_macos_app_bundle(path: &str) -> Option<String> {
    let idx = path.find(".app/")?;
    let prefix = &path[..idx];
    let name = prefix.rsplit('/').next()?;
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn extract_windows_app_group(path: &str) -> Option<String> {
    let lower = path.to_lowercase();
    for marker in ["\\program files (x86)\\", "\\program files\\", "\\appdata\\local\\programs\\", "\\appdata\\local\\"] {
        if let Some(pos) = lower.find(marker) {
            let rest = &path[pos + marker.len()..];
            let folder = rest.split('\\').next()?;
            if !folder.is_empty() && !folder.eq_ignore_ascii_case("windows") && !folder.eq_ignore_ascii_case("microsoft") {
                return Some(folder.to_string());
            }
        }
    }
    None
}

fn friendly_family_name(key: &str, lead: &RawProcess) -> String {
    if let Some(app) = key.strip_prefix("macapp:").or_else(|| key.strip_prefix("winapp:")) {
        return app.to_string();
    }
    if let Some(cli) = key.strip_prefix("cli:") {
        let mut parts = cli.splitn(2, ':');
        let runtime = parts.next().unwrap_or("cli");
        let script = parts.next().unwrap_or("");
        return if script.is_empty() {
            format!("Terminal · {}", runtime)
        } else {
            format!("Terminal · {} {}", runtime, script)
        };
    }
    lead.name.trim_end_matches(".exe").to_string()
}

fn detect_icon_kind(key: &str, name: &str) -> &'static str {
    let lower = format!("{} {}", key, name).to_lowercase();
    if key.starts_with("cli:") || lower.contains("python") || lower.contains("cargo") || lower.contains("node") {
        "terminal"
    } else if lower.contains("chrome") || lower.contains("safari") || lower.contains("edge") || lower.contains("firefox") || lower.contains("arc") {
        "browser"
    } else if lower.contains("docker") || lower.contains("orbstack") || lower.contains("colima") || lower.contains("wsl") || lower.contains("vm") {
        "container"
    } else if lower.contains("cursor") || lower.contains("code") || lower.contains("xcode") || lower.contains("idea") || lower.contains("zed") {
        "editor"
    } else if lower.contains("wechat") || lower.contains("slack") || lower.contains("lark") || lower.contains("feishu") || lower.contains("discord") || lower.contains("teams") {
        "chat"
    } else if lower.contains("windowserver") || lower.contains("kernel") || lower.contains("svchost") || lower.contains("system") {
        "system"
    } else {
        "app"
    }
}

fn estimate_gpu_pct(name: &str, cpu_pct: f32) -> f32 {
    let l = name.to_lowercase();
    if l.contains("chrome") || l.contains("figma") || l.contains("blender") || l.contains("python") {
        (cpu_pct * 0.35).min(95.0)
    } else if l.contains("windowserver") || l.contains("dwm") {
        (cpu_pct * 0.25).min(60.0)
    } else {
        0.0
    }
}

fn human_child_role(name: &str, cmd: &str) -> String {
    let l = format!("{} {}", name, cmd).to_lowercase();
    if l.contains("gpu") {
        "GPU 硬件加速进程 / GPU Helper".into()
    } else if l.contains("renderer") {
        "页面 / 界面渲染进程 / Renderer".into()
    } else if l.contains("tsserver") || l.contains("sourcekit") || l.contains("rust-analyzer") {
        "代码语言索引服务 / Language Server".into()
    } else if l.contains("dataloader") || l.contains("worker") {
        "后台计算 Worker".into()
    } else if l.contains("train") || l.contains("eval") || l.contains("python") {
        "脚本计算主进程".into()
    } else {
        name.trim_end_matches(".exe").to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_proc(pid: u32, name: &str, exe: &str, cmd: &str, cpu: f32, mem_gb: f64) -> RawProcess {
        RawProcess {
            pid,
            ppid: 1,
            name: name.into(),
            exe: exe.into(),
            cmd: cmd.into(),
            cpu_pct: cpu,
            memory_bytes: (mem_gb * 1024.0 * 1024.0 * 1024.0) as u64,
            disk_bytes_per_sec: 10_000_000,
            run_time_secs: 1800,
            is_protected: false,
        }
    }

    #[test]
    fn aggregates_macos_windows_and_cli_processes_into_families() {
        let procs = vec![
            mk_proc(10, "Google Chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "Chrome", 20.0, 1.2),
            mk_proc(11, "Chrome Helper", "/Applications/Google Chrome.app/Contents/Frameworks/Chrome Helper (Renderer).app/Contents/MacOS/Chrome Helper", "Chrome Helper", 65.0, 2.5),
            mk_proc(20, "Code.exe", "C:\\Program Files\\Microsoft VS Code\\Code.exe", "Code.exe", 18.0, 1.1),
            mk_proc(21, "Code.exe", "C:\\Program Files\\Microsoft VS Code\\resources\\app\\Code.exe", "Code.exe --type=renderer", 25.0, 1.4),
            mk_proc(30, "python3", "/usr/bin/python3", "python3 train_lora.py --mps", 210.0, 3.2),
        ];
        let families = aggregate_processes(&procs, 600, 16 * 1024 * 1024 * 1024);
        assert_eq!(families.len(), 3);
        assert!(families.iter().any(|f| f.name == "Terminal · python3 train_lora.py" && f.process_count == 1));
        assert!(families.iter().any(|f| f.name == "Google Chrome" && f.process_count == 2));
        assert!(families.iter().any(|f| f.name == "Microsoft VS Code" && f.process_count == 2));
    }
}
