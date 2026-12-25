import type {
  ActionOutcome,
  AiDiagnosisResponse,
  AppLogEntry,
  AppSettings,
  LogLevel,
  LogStats,
  MacroTelemetry,
  ResourceSnapshot,
  SaveSettingsInput,
  SnapshotDiff,
  SnapshotStats,
} from "../types/telemetry";

const isTauriRuntime = () =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

// === Browser-only Mock Simulation State (used during web preview & Vitest) ===
const GB = 1024 * 1024 * 1024;
let mockSettings: AppSettings = {
  provider: "deepseek",
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-reasoner",
  hasApiKey: true,
  autoSnapshotMinutes: 15,
  autoCaptureSpikes: true,
  maxRetentionDays: 15,
  logMaxRetentionDays: 7,
  marathonThresholdMins: 10,
  theme: "dark",
  language: "zh-CN",
};

const now = Date.now();
let mockLogs: AppLogEntry[] = [
  {
    id: "log-1",
    createdAtMs: now - 15_000,
    level: "info",
    category: "system",
    message: "Clime started on macos/arm64 (snap_retention=15d, log_retention=7d)",
    detail: null,
  },
  {
    id: "log-2",
    createdAtMs: now - 8_000,
    level: "action",
    category: "tray",
    message: "Tray click -> opened Menu Bar popover",
    detail: null,
  },
  {
    id: "log-err-1",
    createdAtMs: now - 4 * 86_400_000,
    level: "warn",
    category: "ai",
    message: "AI diagnosis used offline fallback (no API key configured)",
    detail: "model=deepseek-reasoner",
  },
  {
    id: "log-old-1",
    createdAtMs: now - 11 * 86_400_000,
    level: "error",
    category: "process",
    message: "Terminate PID 48210 denied (operation not permitted)",
    detail: null,
  },
];
let mockSnapshots: ResourceSnapshot[] = [
  {
    id: "snap-1",
    createdAtMs: now - 2 * 60_000,
    triggerKind: "spike_thermal",
    macroScore: 82,
    headroomPct: 18,
    tempC: 74,
    thermalState: "serious",
    cpuTotalPct: 68,
    memoryPressurePct: 76,
    swapUsedBytes: 4.6 * GB,
    diskIoBytesPerSec: 180 * 1024 * 1024,
    approxBytes: 9800,
    topApps: [],
  },
  {
    id: "snap-2",
    createdAtMs: now - 3 * 86_400_000,
    triggerKind: "scheduled",
    macroScore: 48,
    headroomPct: 52,
    tempC: 52,
    thermalState: "fair",
    cpuTotalPct: 38,
    memoryPressurePct: 55,
    swapUsedBytes: 1.2 * GB,
    diskIoBytesPerSec: 42 * 1024 * 1024,
    approxBytes: 7400,
    topApps: [],
  },
  {
    id: "snap-3",
    createdAtMs: now - 11 * 86_400_000,
    triggerKind: "baseline",
    macroScore: 18,
    headroomPct: 82,
    tempC: 38,
    thermalState: "nominal",
    cpuTotalPct: 12,
    memoryPressurePct: 28,
    swapUsedBytes: 0,
    diskIoBytesPerSec: 6 * 1024 * 1024,
    approxBytes: 5200,
    topApps: [],
  },
];

function createMockTelemetry(): MacroTelemetry {
  const isWin = typeof navigator !== "undefined" && navigator.userAgent.includes("Windows");
  return {
    timestampMs: Date.now(),
    macroScore: 82,
    headroomPct: 18,
    cpuTotalPct: 68.4,
    gpuEstPct: 42,
    tempC: 74,
    thermalState: "serious",
    wattsEst: 22.4,
    memoryPressurePct: 76,
    memoryUsedBytes: Math.round(21.4 * GB),
    memoryTotalBytes: 24 * GB,
    swapUsedBytes: Math.round(4.6 * GB),
    diskIoBytesPerSec: 180 * 1024 * 1024,
    summaryZh: "后台 python 脚本吃掉近一半整机资源，正在触发轻度降频",
    summaryEn: "Background python task consumes nearly half of system capacity under thermal pressure",
    allocations: [
      { name: "python3", pct: 44, color: "#ef4444", familyId: "cli:python3:train_lora.py" },
      { name: "Chrome", pct: 20, color: "#f97316", familyId: "macapp:Google Chrome" },
      { name: "OrbStack", pct: 13, color: "#a855f7", familyId: "macapp:OrbStack" },
      { name: "System", pct: 5, color: "#475569", familyId: null },
      { name: "Headroom", pct: 18, color: "rgba(34,197,94,0.48)", familyId: null },
    ],
    totalAppCount: 5,
    macroTrend: [24, 31, 45, 58, 66, 74, 79, 82],
    capabilities: {
      os: isWin ? "windows" : "macos",
      arch: "arm64",
      supportsPauseSignal: !isWin,
      tempSource: isWin ? "Windows Thermal Zone" : "Thermal Load Model",
      hasBattery: true,
    },
    apps: [
      {
        id: "cli:python3:train_lora.py",
        name: "Terminal · python3 train_lora.py",
        subtitle: isWin ? "CLI Task · 2 processes" : "CLI 后台任务 · 2 个子进程",
        iconKind: "terminal",
        score: 92,
        cpuPct: 268,
        gpuPct: 64,
        memoryBytes: Math.round(4.2 * GB),
        diskBytesPerSec: 128 * 1024 * 1024,
        wattsEst: 11.4,
        runTimeSecs: 2520,
        isForeground: false,
        isBackgroundHog: true,
        isMarathonAlert: true,
        isPaused: false,
        isProtected: false,
        canPause: !isWin,
        processCount: 2,
        trend: [25, 42, 68, 82, 88, 92, 90, 92],
        children: [
          {
            pid: 48210,
            role: "模型训练主进程 (MPS)",
            cmd: "python3 /Users/demo/scripts/train_lora.py --mps",
            cpuPct: 244,
            memoryBytes: Math.round(3.6 * GB),
            diskBytesPerSec: 94 * 1024 * 1024,
            isHot: true,
            isProtected: false,
            runTimeSecs: 2520,
          },
          {
            pid: 48244,
            role: "数据预处理子进程",
            cmd: "python3 /Users/demo/scripts/dataloader.py",
            cpuPct: 24,
            memoryBytes: Math.round(0.6 * GB),
            diskBytesPerSec: 34 * 1024 * 1024,
            isHot: false,
            isProtected: false,
            runTimeSecs: 2500,
          },
        ],
      },
      {
        id: "macapp:Google Chrome",
        name: "Google Chrome",
        subtitle: "桌面浏览器 · 聚合 34 个子进程",
        iconKind: "browser",
        score: 74,
        cpuPct: 78,
        gpuPct: 28,
        memoryBytes: Math.round(7.8 * GB),
        diskBytesPerSec: 18 * 1024 * 1024,
        wattsEst: 5.1,
        runTimeSecs: 1140,
        isForeground: false,
        isBackgroundHog: false,
        isMarathonAlert: false,
        isPaused: false,
        isProtected: false,
        canPause: false,
        processCount: 34,
        trend: [34, 38, 45, 62, 71, 74, 72, 74],
        children: [
          {
            pid: 12904,
            role: "闲置直播页渲染器 (19m 未切换)",
            cmd: "Chrome Helper (Renderer) --tab-id=19",
            cpuPct: 52,
            memoryBytes: Math.round(3.1 * GB),
            diskBytesPerSec: 6 * 1024 * 1024,
            isHot: true,
            isProtected: false,
            runTimeSecs: 1140,
          },
          {
            pid: 12918,
            role: "GPU 硬件加速进程",
            cmd: "Chrome Helper (GPU)",
            cpuPct: 18,
            memoryBytes: Math.round(1.4 * GB),
            diskBytesPerSec: 2 * 1024 * 1024,
            isHot: false,
            isProtected: false,
            runTimeSecs: 5400,
          },
          {
            pid: 12860,
            role: "浏览器主进程",
            cmd: "Google Chrome",
            cpuPct: 8,
            memoryBytes: Math.round(3.3 * GB),
            diskBytesPerSec: 10 * 1024 * 1024,
            isHot: false,
            isProtected: false,
            runTimeSecs: 7200,
          },
        ],
      },
      {
        id: "macapp:OrbStack",
        name: "OrbStack (Docker)",
        subtitle: "容器虚拟化引擎 · 6 个子进程",
        iconKind: "container",
        score: 58,
        cpuPct: 44,
        gpuPct: 4,
        memoryBytes: Math.round(6.4 * GB),
        diskBytesPerSec: 34 * 1024 * 1024,
        wattsEst: 3.2,
        runTimeSecs: 4440,
        isForeground: false,
        isBackgroundHog: true,
        isMarathonAlert: false,
        isPaused: false,
        isProtected: false,
        canPause: false,
        processCount: 6,
        trend: [48, 50, 52, 54, 56, 58, 57, 58],
        children: [
          {
            pid: 9021,
            role: "Linux 虚拟机核心",
            cmd: "orbstack-helper --vm",
            cpuPct: 31,
            memoryBytes: Math.round(5.2 * GB),
            diskBytesPerSec: 22 * 1024 * 1024,
            isHot: true,
            isProtected: false,
            runTimeSecs: 4440,
          },
        ],
      },
      {
        id: "macapp:Cursor",
        name: "Cursor",
        subtitle: "当前前台编辑器 · 9 个子进程",
        iconKind: "editor",
        score: 26,
        cpuPct: 38,
        gpuPct: 6,
        memoryBytes: Math.round(2.4 * GB),
        diskBytesPerSec: 5 * 1024 * 1024,
        wattsEst: 1.6,
        runTimeSecs: 3600,
        isForeground: true,
        isBackgroundHog: false,
        isMarathonAlert: false,
        isPaused: false,
        isProtected: false,
        canPause: false,
        processCount: 9,
        trend: [22, 24, 28, 25, 27, 26, 25, 26],
        children: [
          {
            pid: 3102,
            role: "TypeScript 语言服务",
            cmd: "node tsserver.js",
            cpuPct: 21,
            memoryBytes: Math.round(1.1 * GB),
            diskBytesPerSec: 2 * 1024 * 1024,
            isHot: false,
            isProtected: false,
            runTimeSecs: 3600,
          },
        ],
      },
      {
        id: "macapp:WeChat",
        name: "WeChat",
        subtitle: "后台待命 · 5 个子进程",
        iconKind: "chat",
        score: 12,
        cpuPct: 3,
        gpuPct: 1,
        memoryBytes: Math.round(1.2 * GB),
        diskBytesPerSec: 1 * 1024 * 1024,
        wattsEst: 0.2,
        runTimeSecs: 9000,
        isForeground: false,
        isBackgroundHog: false,
        isMarathonAlert: false,
        isPaused: false,
        isProtected: false,
        canPause: false,
        processCount: 5,
        trend: [12, 11, 12, 11, 12, 11, 12, 12],
        children: [
          {
            pid: 8841,
            role: "微信主程序",
            cmd: "WeChat",
            cpuPct: 3,
            memoryBytes: Math.round(1.2 * GB),
            diskBytesPerSec: 1 * 1024 * 1024,
            isHot: false,
            isProtected: false,
            runTimeSecs: 9000,
          },
        ],
      },
    ],
  };
}

let mockLive = createMockTelemetry();

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

let mockLogSeq = 100;
let mockOpenDetailHandler: ((tab: string, appId?: string | null) => void) | null = null;

export const api = {
  isNativeDesktop: isTauriRuntime,

  setOpenDetailFallback(fn: ((tab: string, appId?: string | null) => void) | null) {
    mockOpenDetailHandler = fn;
  },

  async openDetailWindow(tab = "macro", appId?: string | null): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke("open_detail_window", { tab, appId: appId ?? null });
      return;
    }
    mockOpenDetailHandler?.(tab, appId ?? null);
  },

  async collapseToMenubar(): Promise<boolean> {
    if (isTauriRuntime()) {
      await tauriInvoke("collapse_to_menubar");
      return true;
    }
    return false;
  },

  async hidePopover(): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke("hide_popover");
    }
  },

  async resizePopover(height: number): Promise<void> {
    if (isTauriRuntime()) {
      await tauriInvoke("resize_popover", { height });
    }
  },

  async recordUiLog(
    level: LogLevel,
    category: string,
    message: string,
    detail?: string | null
  ): Promise<void> {
    if (isTauriRuntime()) {
      try {
        await tauriInvoke("record_ui_log", {
          level,
          category,
          message,
          detail: detail ?? null,
        });
      } catch {
        // Never recurse on logging failures
      }
      return;
    }
    mockLogs.unshift({
      id: `log-${++mockLogSeq}`,
      createdAtMs: Date.now(),
      level,
      category,
      message,
      detail: detail ?? null,
    });
    mockLogs = mockLogs.slice(0, 500);
  },

  async listAppLogs(limit = 200, levelFilter?: string | null): Promise<AppLogEntry[]> {
    if (isTauriRuntime()) {
      return tauriInvoke("list_app_logs", { limit, levelFilter: levelFilter ?? null });
    }
    const filtered = !levelFilter
      ? mockLogs
      : levelFilter === "issues"
        ? mockLogs.filter((l) => l.level === "warn" || l.level === "error")
        : mockLogs.filter((l) => l.level === levelFilter);
    return filtered.slice(0, limit);
  },

  async getLogStats(): Promise<LogStats> {
    if (isTauriRuntime()) return tauriInvoke("get_log_stats");
    return {
      totalCount: mockLogs.length,
      errorCount: mockLogs.filter((l) => l.level === "error").length,
      warnCount: mockLogs.filter((l) => l.level === "warn").length,
      totalBytes: mockLogs.reduce((s, l) => s + l.message.length + (l.detail?.length ?? 0) + 96, 0),
      oldestMs: mockLogs.length ? mockLogs[mockLogs.length - 1].createdAtMs : null,
    };
  },

  async cleanupLogsOlderThan(days: number): Promise<number> {
    if (isTauriRuntime()) return tauriInvoke("cleanup_logs_older_than", { days });
    const cutoff = Date.now() - days * 86_400_000;
    const before = mockLogs.length;
    mockLogs = mockLogs.filter((l) => l.createdAtMs >= cutoff);
    const removed = before - mockLogs.length;
    if (removed > 0) {
      mockLogs.unshift({
        id: `log-${++mockLogSeq}`,
        createdAtMs: Date.now(),
        level: "action",
        category: "system",
        message: `Cleaned ${removed} log entry(s) older than ${days} day(s)`,
        detail: null,
      });
    }
    return removed;
  },

  async clearAllLogs(): Promise<number> {
    if (isTauriRuntime()) return tauriInvoke("clear_all_logs");
    const count = mockLogs.length;
    mockLogs = [];
    return count;
  },

  async getLiveTelemetry(): Promise<MacroTelemetry> {
    if (isTauriRuntime()) return tauriInvoke("get_live_telemetry");
    return { ...mockLive };
  },

  async getSettings(): Promise<AppSettings> {
    if (isTauriRuntime()) return tauriInvoke("get_settings");
    return { ...mockSettings };
  },

  async saveSettings(input: SaveSettingsInput): Promise<AppSettings> {
    if (isTauriRuntime()) return tauriInvoke("save_app_settings", { input });
    mockSettings = {
      provider: input.provider,
      baseUrl: input.baseUrl,
      model: input.model,
      hasApiKey: Boolean(input.apiKey?.trim()) || mockSettings.hasApiKey,
      autoSnapshotMinutes: input.autoSnapshotMinutes,
      autoCaptureSpikes: input.autoCaptureSpikes,
      maxRetentionDays: input.maxRetentionDays,
      logMaxRetentionDays: input.logMaxRetentionDays ?? mockSettings.logMaxRetentionDays,
      marathonThresholdMins: input.marathonThresholdMins,
      theme: input.theme,
      language: input.language,
    };
    // Enforce retention automatically when maxRetentionDays / logMaxRetentionDays change
    const snapCutoff = Date.now() - mockSettings.maxRetentionDays * 86_400_000;
    mockSnapshots = mockSnapshots.filter((s) => s.createdAtMs >= snapCutoff);
    const logCutoff = Date.now() - mockSettings.logMaxRetentionDays * 86_400_000;
    mockLogs = mockLogs.filter((l) => l.createdAtMs >= logCutoff);
    return { ...mockSettings };
  },

  async listSnapshots(limit = 120): Promise<ResourceSnapshot[]> {
    if (isTauriRuntime()) return tauriInvoke("list_snapshots", { limit });
    return [...mockSnapshots];
  },

  async getSnapshotStats(): Promise<SnapshotStats> {
    if (isTauriRuntime()) return tauriInvoke("get_snapshot_stats");
    return {
      totalCount: mockSnapshots.length,
      totalBytes: mockSnapshots.reduce((s, r) => s + r.approxBytes, 0),
      oldestMs: mockSnapshots.length ? mockSnapshots[mockSnapshots.length - 1].createdAtMs : null,
    };
  },

  async cleanupSnapshotsOlderThan(days: number): Promise<number> {
    if (isTauriRuntime()) return tauriInvoke("cleanup_snapshots_older_than", { days });
    const cutoff = Date.now() - days * 86_400_000;
    const before = mockSnapshots.length;
    mockSnapshots = mockSnapshots.filter((s) => s.createdAtMs >= cutoff);
    return before - mockSnapshots.length;
  },

  async clearAllSnapshots(): Promise<number> {
    if (isTauriRuntime()) return tauriInvoke("clear_all_snapshots");
    const count = mockSnapshots.length;
    mockSnapshots = [];
    return count;
  },

  async diffSnapshots(baseId: string, targetId: string): Promise<SnapshotDiff> {
    if (isTauriRuntime()) return tauriInvoke("diff_snapshots_cmd", { baseId, targetId });
    const base = mockSnapshots.find((s) => s.id === baseId) ?? mockSnapshots[mockSnapshots.length - 1];
    const target = mockSnapshots.find((s) => s.id === targetId) ?? mockSnapshots[0];
    return {
      baseId: base.id,
      targetId: target.id,
      baseTimeMs: base.createdAtMs,
      targetTimeMs: target.createdAtMs,
      scoreDelta: target.macroScore - base.macroScore,
      cpuDelta: +(target.cpuTotalPct - base.cpuTotalPct).toFixed(1),
      swapDeltaBytes: target.swapUsedBytes - base.swapUsedBytes,
      memPressureDelta: target.memoryPressurePct - base.memoryPressurePct,
      newHogs: target.macroScore > base.macroScore + 20 ? ["Terminal · python3 train_lora.py (92)"] : [],
      surgedApps: ["Google Chrome (+24 score)"],
      cooledApps: [],
    };
  },

  async runAiDiagnosis(params: {
    baseSnapshotId?: string | null;
    targetSnapshotId?: string | null;
    focusAppId?: string | null;
  }): Promise<AiDiagnosisResponse> {
    if (isTauriRuntime()) {
      return tauriInvoke("run_ai_diagnosis", {
        baseSnapshotId: params.baseSnapshotId ?? null,
        targetSnapshotId: params.targetSnapshotId ?? null,
        focusAppId: params.focusAppId ?? null,
      });
    }
    const payload = JSON.stringify(
      {
        privacyMode: "redacted_paths_and_secrets",
        macroScore: mockLive.macroScore,
        headroomPct: mockLive.headroomPct,
        topApps: mockLive.apps.slice(0, 5).map((a) => ({
          name: a.name,
          score: a.score,
          cpuPct: a.cpuPct,
          memGb: +(a.memoryBytes / GB).toFixed(2),
        })),
      },
      null,
      2
    );
    const focus = mockLive.apps.find((a) => a.id === params.focusAppId) ?? mockLive.apps[0];
    return {
      modelUsed: `${mockSettings.model}`,
      usedOfflineFallback: false,
      summary:
        mockSettings.language === "en-US"
          ? `System pressure is elevated (${mockLive.macroScore}/100) with ${mockLive.headroomPct}% headroom left. The main driver is ${focus.name} (CPU ${focus.cpuPct}%, ${(focus.memoryBytes / GB).toFixed(1)} GB RAM). It is a local script you can gently pause without losing progress.`
          : `当前整机负载偏高（综合压力 ${mockLive.macroScore}/100，剩余可用余量 ${mockLive.headroomPct}%）。主要发热和占用来源是「${focus.name}」，它属于本地后台任务进程，可以随时安全暂停而不丢进度。`,
      breakdown: [
        mockSettings.language === "en-US"
          ? `${focus.name} — Local CLI task: safe to gently pause (SIGSTOP) and resume anytime without losing checkpoint state.`
          : `${focus.name} — 本地后台脚本：占用 CPU ${focus.cpuPct}% 与 ${(focus.memoryBytes / GB).toFixed(1)} GB 内存，**可安全温和暂停**，不会丢进度，随时可一键恢复。`,
        mockSettings.language === "en-US"
          ? `Google Chrome — Desktop browser: safe to close unused tabs (e.g. PID 12904) without affecting other tabs.`
          : `Google Chrome — 桌面浏览器：闲置硬件加速子进程（PID 12904）占用偏高，**可直接关闭闲置标签页**，不会影响其他已保存工作。`,
        mockSettings.language === "en-US"
          ? `Memory & Swap: ${mockLive.memoryPressurePct}% memory pressure with ${(mockLive.swapUsedBytes / GB).toFixed(1)} GB Swap used.`
          : `内存与交换区：当前内存压力 ${mockLive.memoryPressurePct}%，Swap 交换区占用 ${(mockLive.swapUsedBytes / GB).toFixed(1)} GB，建议先释放高内存标签页。`,
      ],
      actions: [
        focus.canPause
          ? {
              priority: "P0" as const,
              title:
                mockSettings.language === "en-US"
                  ? `Gently pause ${focus.name}`
                  : `温和暂停「${focus.name}」(SIGSTOP)`,
              description:
                mockSettings.language === "en-US"
                  ? "Preserves memory and progress while dropping thermal load rapidly."
                  : "冻结计算并保留断点进度，3 分钟内显著降温，随时一键恢复。",
              actionType: "pause" as const,
              targetFamilyId: focus.id,
              targetPid: focus.children[0]?.pid ?? null,
            }
          : {
              priority: "P1" as const,
              title:
                mockSettings.language === "en-US"
                  ? `Terminate hot child of ${focus.name} (PID ${focus.children[0]?.pid ?? ""})`
                  : `单点结束「${focus.name}」高耗子进程 (PID ${focus.children[0]?.pid ?? ""})`,
              description:
                mockSettings.language === "en-US"
                  ? "Terminates only the rogue helper without closing the entire desktop app."
                  : "仅精准结束异常子进程，不影响主应用其余窗口与标签页。",
              actionType: "terminate" as const,
              targetFamilyId: focus.id,
              targetPid: focus.children[0]?.pid ?? null,
            },
        ...(focus.id !== "macapp:Google Chrome"
          ? [
              {
                priority: "P1" as const,
                title:
                  mockSettings.language === "en-US"
                    ? "Terminate idle Chrome Renderer (PID 12904)"
                    : "单点结束 Chrome 闲置直播页子进程 (PID 12904)",
                description:
                  mockSettings.language === "en-US"
                    ? "Frees 3.1 GB without closing your browser."
                    : "不关闭浏览器主窗口，直接释放 3.1 GB 内存与一半 GPU 负载。",
                actionType: "terminate" as const,
                targetFamilyId: "macapp:Google Chrome",
                targetPid: 12904,
              },
            ]
          : []),
      ],
      redactedPayloadPreview: payload,
      estimatedTokens: Math.max(210, Math.round(payload.length / 4)),
      errorDetail: null,
    };
  },

  async askAiFollowup(params: {
    question: string;
    baseSnapshotId?: string | null;
    targetSnapshotId?: string | null;
    focusAppId?: string | null;
    priorSummary?: string | null;
  }): Promise<{ ok: boolean; modelUsed: string; reply: string; errorDetail: string | null }> {
    if (isTauriRuntime()) {
      return tauriInvoke("ask_ai_followup_cmd", {
        question: params.question,
        baseSnapshotId: params.baseSnapshotId ?? null,
        targetSnapshotId: params.targetSnapshotId ?? null,
        focusAppId: params.focusAppId ?? null,
        priorSummary: params.priorSummary ?? null,
      });
    }
    const top = mockLive.apps[0];
    return {
      ok: true,
      modelUsed: mockSettings.model,
      reply: mockSettings.language === "en-US"
        ? `Based on live telemetry (pressure ${mockLive.macroScore}/100, top: ${top?.name ?? "none"}), ${params.question} -> pausing preserves state safely.`
        : `结合当前实测数据（综合压力 ${mockLive.macroScore}/100，最高占用为 ${top?.name ?? "无"}），针对「${params.question}」：当前资源可控，可按需暂停或持续观察。`,
      errorDetail: null,
    };
  },

  async testAiConnection(): Promise<ActionOutcome> {
    if (isTauriRuntime()) return tauriInvoke("test_ai_connection_cmd");
    return {
      ok: Boolean(mockSettings.baseUrl.trim() && mockSettings.model.trim()),
      message: `Connected to ${mockSettings.model} (124ms)`,
    };
  },

  async pauseAppFamily(familyId: string): Promise<ActionOutcome> {
    if (isTauriRuntime()) return tauriInvoke("pause_app_family", { familyId });
    const app = mockLive.apps.find((a) => a.id === familyId);
    if (app) {
      app.isPaused = true;
      mockLive.macroScore = Math.max(28, mockLive.macroScore - 32);
      mockLive.headroomPct = 100 - mockLive.macroScore;
      mockLive.tempC = Math.max(46, (mockLive.tempC ?? 74) - 16);
      return { ok: true, message: `已温和暂停「${app.name}」(SIGSTOP)` };
    }
    return { ok: false, message: "未找到目标应用" };
  },

  async resumeAppFamily(familyId: string): Promise<ActionOutcome> {
    if (isTauriRuntime()) return tauriInvoke("resume_app_family", { familyId });
    const app = mockLive.apps.find((a) => a.id === familyId);
    if (app) {
      app.isPaused = false;
      return { ok: true, message: `已恢复运行「${app.name}」(SIGCONT)` };
    }
    return { ok: false, message: "未找到目标应用" };
  },

  async terminateProcessPid(pid: number, force = false): Promise<ActionOutcome> {
    if (isTauriRuntime()) return tauriInvoke("terminate_process_pid", { pid, force });
    for (const app of mockLive.apps) {
      app.children = app.children.filter((c) => c.pid !== pid);
    }
    return { ok: true, message: `已精准结束进程 PID ${pid}` };
  },

  async revealAppPath(path: string): Promise<ActionOutcome> {
    if (isTauriRuntime()) return tauriInvoke("reveal_app_path_cmd", { path });
    return { ok: true, message: `已在访达中定位「${path}」` };
  },

  _resetMockForTests() {
    mockSettings = {
      provider: "deepseek",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-reasoner",
      hasApiKey: true,
      autoSnapshotMinutes: 15,
      autoCaptureSpikes: true,
      maxRetentionDays: 15,
      logMaxRetentionDays: 7,
      marathonThresholdMins: 10,
      theme: "dark",
      language: "zh-CN",
    };
    mockLogs = [
      {
        id: "log-1",
        createdAtMs: now - 15_000,
        level: "info",
        category: "system",
        message: "Clime started on macos/arm64 (snap_retention=15d, log_retention=7d)",
        detail: null,
      },
      {
        id: "log-2",
        createdAtMs: now - 8_000,
        level: "action",
        category: "tray",
        message: "Tray click -> opened Menu Bar popover",
        detail: null,
      },
      {
        id: "log-err-1",
        createdAtMs: now - 4 * 86_400_000,
        level: "warn",
        category: "ai",
        message: "AI diagnosis used offline fallback (no API key configured)",
        detail: "model=deepseek-reasoner",
      },
      {
        id: "log-old-1",
        createdAtMs: now - 11 * 86_400_000,
        level: "error",
        category: "process",
        message: "Terminate PID 48210 denied (operation not permitted)",
        detail: null,
      },
    ];
    mockLive = createMockTelemetry();
    mockSnapshots = [
      {
        id: "snap-1",
        createdAtMs: now - 2 * 60_000,
        triggerKind: "spike_thermal",
        macroScore: 82,
        headroomPct: 18,
        tempC: 74,
        thermalState: "serious",
        cpuTotalPct: 68,
        memoryPressurePct: 76,
        swapUsedBytes: 4.6 * GB,
        diskIoBytesPerSec: 180 * 1024 * 1024,
        approxBytes: 9800,
        topApps: [],
      },
      {
        id: "snap-2",
        createdAtMs: now - 3 * 86_400_000,
        triggerKind: "scheduled",
        macroScore: 48,
        headroomPct: 52,
        tempC: 52,
        thermalState: "fair",
        cpuTotalPct: 38,
        memoryPressurePct: 55,
        swapUsedBytes: 1.2 * GB,
        diskIoBytesPerSec: 42 * 1024 * 1024,
        approxBytes: 7400,
        topApps: [],
      },
      {
        id: "snap-3",
        createdAtMs: now - 11 * 86_400_000,
        triggerKind: "baseline",
        macroScore: 18,
        headroomPct: 82,
        tempC: 38,
        thermalState: "nominal",
        cpuTotalPct: 12,
        memoryPressurePct: 28,
        swapUsedBytes: 0,
        diskIoBytesPerSec: 6 * 1024 * 1024,
        approxBytes: 5200,
        topApps: [],
      },
    ];
  },
};

export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx >= 2 ? decimals : 0)} ${units[idx]}`;
}

export function formatDuration(secs: number, lang: "zh-CN" | "en-US"): string {
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return lang === "zh-CN" ? `${mins}m` : `${mins}m`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${h}h ${rem}m`;
}
