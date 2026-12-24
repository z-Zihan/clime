import React, { useEffect, useState } from "react";
import type {
  AppSettings,
  Language,
  ProviderId,
  SaveSettingsInput,
  SnapshotStats,
  ThemePreference,
} from "../types/telemetry";
import { formatBytes } from "../api/bridge";
import { useI18n } from "../i18n";
import { IconShield, IconTrash } from "./Icons";

interface SettingsViewProps {
  settings: AppSettings;
  snapshotStats: SnapshotStats;
  osLabel: string;
  tempSource: string;
  onSaveSettings: (input: SaveSettingsInput) => Promise<void>;
  onCleanup7d: () => Promise<void>;
  onClearAll: () => Promise<void>;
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

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  snapshotStats,
  osLabel,
  tempSource,
  onSaveSettings,
  onCleanup7d,
  onClearAll,
}) => {
  const { t } = useI18n();
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState("");
  const [autoMins, setAutoMins] = useState(settings.autoSnapshotMinutes);
  const [autoSpikes, setAutoSpikes] = useState(settings.autoCaptureSpikes);
  const [maxDays, setMaxDays] = useState(settings.maxRetentionDays);
  const [theme, setTheme] = useState<ThemePreference>(settings.theme);
  const [language, setLanguage] = useState<Language>(settings.language);

  useEffect(() => {
    setProvider(settings.provider);
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
  }, [settings.provider, settings.baseUrl, settings.model]);

  useEffect(() => {
    setAutoMins(settings.autoSnapshotMinutes);
    setAutoSpikes(settings.autoCaptureSpikes);
    setMaxDays(settings.maxRetentionDays);
  }, [settings.autoSnapshotMinutes, settings.autoCaptureSpikes, settings.maxRetentionDays]);

  useEffect(() => {
    setTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    setLanguage(settings.language);
  }, [settings.language]);

  const handlePickProvider = (id: ProviderId) => {
    setProvider(id);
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
      marathonThresholdMins: settings.marathonThresholdMins,
      theme,
      language,
    });
    setApiKey("");
  };

  return (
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
          <input className="field-in mono" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://..." />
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
      </div>

      {/* Auto-Snapshot Retention & Cleanup Policy */}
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

      {/* Save Footer */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11.5, color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>
          <IconShield size={13} /> {t.settings.privacyFooter}
        </span>
        <button type="submit" className="btn ai" data-testid="settings-save-btn">
          <IconShield size={13} /> {t.settings.saveTest}
        </button>
      </div>
    </form>
  );
};
