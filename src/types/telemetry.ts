export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";
export type Language = "zh-CN" | "en-US";
export type ProviderId = "deepseek" | "glm" | "openai" | "ollama" | "custom";
export type DetailTab = "macro" | "snapshots" | "ai" | "settings";
export type MinimalDrawerTab = "ai" | "snapshots" | "settings";

export interface AllocationSlice {
  name: string;
  pct: number;
  color: string;
  familyId: string | null;
}

export interface ChildProcessInfo {
  pid: number;
  role: string;
  cmd: string;
  cpuPct: number;
  memoryBytes: number;
  diskBytesPerSec: number;
  isHot: boolean;
  isProtected: boolean;
  runTimeSecs: number;
}

export interface AppFamily {
  id: string;
  name: string;
  subtitle: string;
  iconKind: "terminal" | "browser" | "container" | "editor" | "chat" | "system" | "app";
  score: number;
  cpuPct: number;
  gpuPct: number;
  memoryBytes: number;
  diskBytesPerSec: number;
  wattsEst: number;
  runTimeSecs: number;
  isForeground: boolean;
  isBackgroundHog: boolean;
  isMarathonAlert: boolean;
  isPaused: boolean;
  isProtected: boolean;
  canPause: boolean;
  processCount: number;
  exePath?: string | null;
  trend: number[];
  children: ChildProcessInfo[];
}

export interface PlatformCapabilities {
  os: string;
  arch: string;
  supportsPauseSignal: boolean;
  tempSource: string;
  hasBattery: boolean;
}

export interface MacroTelemetry {
  timestampMs: number;
  macroScore: number;
  headroomPct: number;
  cpuTotalPct: number;
  gpuEstPct: number;
  tempC: number | null;
  thermalState: "nominal" | "fair" | "serious" | "critical";
  wattsEst: number;
  memoryPressurePct: number;
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  swapUsedBytes: number;
  diskIoBytesPerSec: number;
  summaryZh: string;
  summaryEn: string;
  allocations: AllocationSlice[];
  totalAppCount: number;
  macroTrend?: number[];
  apps: AppFamily[];
  capabilities: PlatformCapabilities;
}

export interface ResourceSnapshot {
  id: string;
  createdAtMs: number;
  triggerKind: "scheduled" | "spike_thermal" | "spike_marathon" | "baseline";
  macroScore: number;
  headroomPct: number;
  tempC: number | null;
  thermalState: string;
  cpuTotalPct: number;
  memoryPressurePct: number;
  swapUsedBytes: number;
  diskIoBytesPerSec: number;
  topApps: AppFamily[];
  approxBytes: number;
}

export interface SnapshotDiff {
  baseId: string;
  targetId: string;
  baseTimeMs: number;
  targetTimeMs: number;
  scoreDelta: number;
  cpuDelta: number;
  swapDeltaBytes: number;
  memPressureDelta: number;
  newHogs: string[];
  surgedApps: string[];
  cooledApps: string[];
}

export interface SnapshotStats {
  totalCount: number;
  totalBytes: number;
  oldestMs: number | null;
}

export type LogLevel = "info" | "action" | "warn" | "error";

export interface AppLogEntry {
  id: string;
  createdAtMs: number;
  level: LogLevel;
  category: string;
  message: string;
  detail: string | null;
}

export interface LogStats {
  totalCount: number;
  errorCount: number;
  warnCount: number;
  totalBytes: number;
  oldestMs: number | null;
}

export interface AppSettings {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  autoSnapshotMinutes: number;
  autoCaptureSpikes: boolean;
  maxRetentionDays: number;
  logMaxRetentionDays: number;
  marathonThresholdMins: number;
  theme: ThemePreference;
  language: Language;
}

export interface SaveSettingsInput {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string | null;
  autoSnapshotMinutes: number;
  autoCaptureSpikes: boolean;
  maxRetentionDays: number;
  logMaxRetentionDays: number;
  marathonThresholdMins: number;
  theme: ThemePreference;
  language: Language;
}

export interface AiActionSuggestion {
  priority: "P0" | "P1" | "P2";
  title: string;
  description: string;
  actionType: "pause" | "resume" | "terminate" | "inspect" | "tip";
  targetFamilyId: string | null;
  targetPid: number | null;
}

export interface AiDiagnosisResponse {
  modelUsed: string;
  usedOfflineFallback: boolean;
  errorDetail?: string | null;
  summary: string;
  breakdown: string[];
  actions: AiActionSuggestion[];
  redactedPayloadPreview: string;
  estimatedTokens: number;
}

export interface ActionOutcome {
  ok: boolean;
  message: string;
}
