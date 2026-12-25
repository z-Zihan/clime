import React, { useEffect, useState } from "react";
import type {
  AppLogEntry,
  AppSettings,
  Language,
  LogStats,
  ProviderId,
  SaveSettingsInput,
  SnapshotStats,
  ThemePreference,
} from "../types/telemetry";
import { api, formatBytes } from "../api/bridge";
import { useI18n } from "../i18n";
import { IconRefresh, IconShield, IconTrash } from "./Icons";

interface SettingsViewProps {
  settings: AppSettings;
  snapshotStats: SnapshotStats;
  logs: AppLogEntry[];
  logStats: LogStats;
  osLabel: string;
  tempSource: string;
  onSaveSettings: (input: SaveSettingsInput) => Promise<void>;
  onCleanup7d: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onRefreshLogs: (levelFilter?: string | null) => Promise<void>;
  onCleanupLogs7d: () => Promise<void>;
  onClearAllLogs: () => Promise<void>;
}

const PRESETS: Record<
  ProviderId,
  { baseUrl: string; model: string; needsKey: boolean }
> = {
  deepseek: { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-reasoner", needsKey: true },
  glm: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4.5", needsKey: true },
  openai: { baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini", needsKey: true },
  ollama: { baseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:14b", needsKey: false },
  custom: { baseUrl: "", model: "", needsKey: true },
};

const PROVIDER_ORDER: ProviderId[] = ["deepseek", "glm", "openai", "ollama", "custom"];

function formatLogTime(tsMs: number): string {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  snapshotStats,
  logs,
  logStats,
  osLabel,
  tempSource,
  onSaveSettings,
  onCleanup7d,
  onClearAll,
  onRefreshLogs,
  onCleanupLogs7d,
  onClearAllLogs,
}) => {
  const { t, lang } = useI18n();
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState("");
  const [autoMins, setAutoMins] = useState(settings.autoSnapshotMinutes);
  const [autoSpikes, setAutoSpikes] = useState(settings.autoCaptureSpikes);
  const [maxDays, setMaxDays] = useState(settings.maxRetentionDays);
  const [logMaxDays, setLogMaxDays] = useState(settings.logMaxRetentionDays ?? 7);
  const [theme, setTheme] = useState<ThemePreference>(settings.theme);
  const [language, setLanguage] = useState<Language>(settings.language);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  const [logFilter, setLogFilter] = useState<"all" | "action" | "issues">("all");
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  useEffect(() => {
    setProvider(settings.provider);
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
  }, [settings.provider, settings.baseUrl, settings.model]);

  useEffect(() => {
    setAutoMins(settings.autoSnapshotMinutes);
    setAutoSpikes(settings.autoCaptureSpikes);
    setMaxDays(settings.maxRetentionDays);
    setLogMaxDays(settings.logMaxRetentionDays ?? 7);
  }, [
    settings.autoSnapshotMinutes,
    settings.autoCaptureSpikes,
    settings.maxRetentionDays,
    settings.logMaxRetentionDays,
  ]);

  useEffect(() => {
    setTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    setLanguage(settings.language);
  }, [settings.language]);

  const handlePickProvider = (id: ProviderId) => {
    setProvider(id);
    setConnResult(null);
    const p = PRESETS[id];
    if (id !== "custom") {
      setBaseUrl(p.baseUrl);
      setModel(p.model);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      provider,
      baseUrl,
      model,
      apiKey: apiKey.trim() ? apiKey.trim() : null,
      autoSnapshotMinutes: autoMins,
      autoCaptureSpikes: autoSpikes,
      maxRetentionDays: maxDays,
      logMaxRetentionDays: logMaxDays,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme,
      language,
    });
    setApiKey("");
    // Run real live connectivity check right after saving!
    setTestingConn(true);
    try {
      const res = await api.testAiConnection();
      setConnResult(res);
    } finally {
      setTestingConn(false);
    }
  };

  const levelStyle = (lvl: AppLogEntry["level"]): React.CSSProperties => {
    if (lvl === "error") {
      return { background: "var(--danger-bg)", color: "var(--danger-txt)", borderColor: "var(--danger-border)" };
    }
    if (lvl === "warn") {
      return { background: "rgba(245, 158, 11, 0.14)", color: "var(--warn)" };
    }
    if (lvl === "action") {
      return { background: "var(--ai-bg)", color: "var(--accent-ai)" };
    }
    return { background: "var(--surface-inset)", color: "var(--dim)" };
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* AI Model Presets & Keychain Config */}
        <div className="surface-card">
          <div style={{ fontSize: 15, fontWeight: 730, marginBottom: 4 }}>{t.settings.aiSectionTitle}</div>
          <div style={{ fontSize: 12, color: "var(--dim)", marginBottom: 15 }}>{t.settings.aiSectionDesc}</div>

          <div className="prov-grid">
            {PROVIDER_ORDER.map((id) => (
              <button
                type="button"
                key={id}
                className={`prov-card ${provider === id ? "active" : ""}`}
                onClick={() => handlePickProvider(id)}
                data-testid={`provider-card-${id}`}
              >
                <div style={{ fontSize: 12.5, fontWeight: 680 }}>{t.providers[id].name}</div>
                <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 3 }}>{t.providers[id].sub}</div>
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <label style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.baseUrl}</label>
            <input
              className="field-in mono"
              data-testid="settings-base-url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <label style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.apiKey}</label>
            <input
              className="field-in mono"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              disabled={provider === "ollama"}
              placeholder={
                provider === "ollama"
                  ? "Ollama (no key required)"
                  : settings.hasApiKey
                    ? "•••••••• (saved in OS Keychain)"
                    : t.settings.apiKeyPlaceholder
              }
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", alignItems: "center", gap: 12 }}>
            <label style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.modelName}</label>
            <input className="field-in mono" value={model} onChange={(e) => setModel(e.target.value)} placeholder="deepseek-reasoner" />
          </div>

          {connResult && (
            <div
              className="mono"
              style={{
                marginTop: 12,
                padding: "8px 11px",
                borderRadius: 9,
                fontSize: 11.5,
                background: connResult.ok ? "var(--ok-soft)" : "var(--danger-bg)",
                border: `1px solid ${connResult.ok ? "rgba(34,197,94,0.35)" : "var(--danger-border)"}`,
                color: connResult.ok ? "var(--ok)" : "var(--danger-txt)",
              }}
              data-testid="settings-conn-result"
            >
              {connResult.ok ? "✓ " : "✗ "}
              {connResult.message}
            </div>
          )}
        </div>

        {/* Auto-Snapshot & App Logs Retention Policy */}
        <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 13 }}>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 730, marginBottom: 3 }}>{t.settings.snapSectionTitle}</div>
            <div style={{ fontSize: 12, color: "var(--dim)" }}>{t.settings.snapSectionDesc}</div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.freqLabel}</span>
              <div className="seg">
                {[5, 15, 30, 60].map((m) => (
                  <button
                    type="button"
                    key={m}
                    className={`seg-btn ${autoMins === m ? "active" : ""}`}
                    onClick={() => setAutoMins(m)}
                  >
                    {m >= 60 ? `1${t.snapshots.hour}` : `${m}${t.snapshots.minutes}`}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.retentionTitle}</span>
              <div className="seg">
                {[3, 7, 15, 30].map((d) => (
                  <button
                    type="button"
                    key={d}
                    className={`seg-btn ${maxDays === d ? "active" : ""}`}
                    onClick={() => setMaxDays(d)}
                  >
                    {d}{t.snapshots.daysUnit}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.logRetentionTitle}</span>
              <div className="seg">
                {[3, 7, 15, 30].map((d) => (
                  <button
                    type="button"
                    key={d}
                    className={`seg-btn ${logMaxDays === d ? "active" : ""}`}
                    onClick={() => setLogMaxDays(d)}
                    data-testid={`log-retention-${d}`}
                  >
                    {d}{t.snapshots.daysUnit}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label style={{ fontSize: 12, color: "var(--dim)", display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input type="checkbox" checked={autoSpikes} onChange={(e) => setAutoSpikes(e.target.checked)} />
            {t.settings.spikeToggle}
          </label>

          <div
            style={{
              borderTop: "1px solid var(--line)",
              paddingTop: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <span className="mono" style={{ fontSize: 12, color: "var(--dim)" }}>
              {t.settings.cleanupNow}: <b style={{ color: "var(--txt)" }}>{snapshotStats.totalCount}</b> {t.snapshots.countUnit} ({formatBytes(snapshotStats.totalBytes, 1)})
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn sm" onClick={onCleanup7d} disabled={snapshotStats.totalCount === 0}>
                <IconTrash size={12} /> {t.snapshots.clean7d}
              </button>
              <button type="button" className="btn danger sm" onClick={onClearAll} disabled={snapshotStats.totalCount === 0}>
                <IconTrash size={12} /> {t.snapshots.clearAll}
              </button>
            </div>
          </div>
        </div>

        {/* Appearance (Light / Dark / System) & Language */}
        <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 14.5, fontWeight: 730 }}>{t.settings.appearanceTitle}</div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 14 }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.themeLabel}</span>
              <div className="seg">
                {(["system", "light", "dark"] as ThemePreference[]).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    className={`seg-btn ${theme === mode ? "active" : ""}`}
                    onClick={() => setTheme(mode)}
                    data-testid={`settings-theme-${mode}`}
                  >
                    {t.theme[mode]}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.langLabel}</span>
              <div className="seg">
                <button
                  type="button"
                  className={`seg-btn ${language === "zh-CN" ? "active" : ""}`}
                  onClick={() => setLanguage("zh-CN")}
                >
                  简体中文
                </button>
                <button
                  type="button"
                  className={`seg-btn ${language === "en-US" ? "active" : ""}`}
                  onClick={() => setLanguage("en-US")}
                >
                  English
                </button>
              </div>
            </div>
          </div>

          <div className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
            {t.detail.osLabel}: {osLabel} · {t.detail.tempSourceLabel}: {tempSource}
          </div>
        </div>

        {/* Save & Test Connectivity Footer */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12 }}>
          <button type="submit" className="btn ai" disabled={testingConn} data-testid="settings-save-btn">
            <IconShield size={13} /> {testingConn ? (lang === "zh-CN" ? "测试连通中..." : "Testing...") : t.settings.saveTest}
          </button>
        </div>
      </form>

      {/* App Self-Diagnostics & Click/Error Log Viewer */}
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 12 }} data-testid="app-logs-panel">
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 730, marginBottom: 3 }}>{t.settings.logsTitle}</div>
            <div style={{ fontSize: 12, color: "var(--dim)" }}>{t.settings.logsDesc}</div>
          </div>
          <div className="mono" style={{ fontSize: 11.5, color: "var(--dim)", display: "flex", gap: 10, alignItems: "center" }}>
            <span>
              {logStats.totalCount} {t.snapshots.countUnit} ({formatBytes(logStats.totalBytes, 1)})
            </span>
            {logStats.errorCount > 0 && (
              <span style={{ color: "var(--danger-txt)", fontWeight: 650 }}>
                {logStats.errorCount} {t.settings.logsErrorsUnit}
              </span>
            )}
            {logStats.warnCount > 0 && (
              <span style={{ color: "var(--warn)", fontWeight: 650 }}>
                {logStats.warnCount} {t.settings.logsWarnsUnit}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div className="seg">
            <button
              type="button"
              className={`seg-btn ${logFilter === "all" ? "active" : ""}`}
              onClick={() => {
                setLogFilter("all");
                void onRefreshLogs(null);
              }}
              data-testid="logs-filter-all"
            >
              {t.settings.logsFilterAll}
            </button>
            <button
              type="button"
              className={`seg-btn ${logFilter === "action" ? "active" : ""}`}
              onClick={() => {
                setLogFilter("action");
                void onRefreshLogs("action");
              }}
              data-testid="logs-filter-action"
            >
              {t.settings.logsFilterAction}
            </button>
            <button
              type="button"
              className={`seg-btn ${logFilter === "issues" ? "active" : ""}`}
              onClick={() => {
                setLogFilter("issues");
                void onRefreshLogs("issues");
              }}
              data-testid="logs-filter-issues"
            >
              {t.settings.logsFilterIssues}
            </button>
          </div>

          <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
            <button
              type="button"
              className="btn sm"
              onClick={() => void onRefreshLogs(logFilter === "all" ? null : logFilter)}
            >
              <IconRefresh size={11} /> {t.settings.logsRefresh}
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={onCleanupLogs7d}
              disabled={logStats.totalCount === 0}
              data-testid="logs-cleanup-7d-btn"
            >
              <IconTrash size={11} /> {t.settings.logsClean7d}
            </button>
            {confirmClearLogs ? (
              <div style={{ display: "inline-flex", gap: 5 }}>
                <button
                  type="button"
                  className="btn danger sm"
                  onClick={async () => {
                    await onClearAllLogs();
                    setConfirmClearLogs(false);
                  }}
                  data-testid="logs-confirm-clear-btn"
                >
                  {t.settings.logsConfirmClear}
                </button>
                <button type="button" className="btn sm" onClick={() => setConfirmClearLogs(false)}>
                  {t.snapshots.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn danger sm"
                onClick={() => setConfirmClearLogs(true)}
                disabled={logStats.totalCount === 0}
                data-testid="logs-clear-all-btn"
              >
                <IconTrash size={11} /> {t.settings.logsClearAll}
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            background: "var(--surface-inset)",
            maxHeight: 280,
            overflowY: "auto",
            padding: logs.length ? "6px 8px" : "22px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 5,
          }}
          data-testid="app-logs-list"
        >
          {logs.length === 0 ? (
            <div style={{ textAlign: "center", fontSize: 12, color: "var(--muted)" }}>{t.settings.logsEmpty}</div>
          ) : (
            logs.slice(0, 120).map((entry) => (
              <div
                key={entry.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "104px 58px 72px 1fr",
                  gap: 8,
                  alignItems: "baseline",
                  fontSize: 11.5,
                  padding: "5px 7px",
                  borderRadius: 7,
                  background: entry.level === "error" ? "var(--danger-bg)" : "transparent",
                }}
              >
                <span className="mono" style={{ color: "var(--muted)", fontSize: 10.5 }}>
                  {formatLogTime(entry.createdAtMs)}
                </span>
                <span
                  className="tag mono"
                  style={{
                    fontSize: 9.5,
                    justifyContent: "center",
                    textTransform: "uppercase",
                    ...levelStyle(entry.level),
                  }}
                >
                  {entry.level}
                </span>
                <span className="mono" style={{ color: "var(--dim)", fontSize: 10.5 }}>
                  {entry.category}
                </span>
                <div style={{ minWidth: 0, wordBreak: "break-word" }}>
                  <div style={{ color: entry.level === "error" ? "var(--danger-txt)" : "var(--txt)" }}>
                    {entry.message}
                  </div>
                  {entry.detail && (
                    <div className="mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2 }}>
                      {entry.detail}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
