import React, { useEffect, useState } from "react";
import { api } from "./api/bridge";
import { I18nProvider, useI18n } from "./i18n";
import type {
  AiDiagnosisResponse,
  AppSettings,
  DetailTab,
  Language,
  MacroTelemetry,
  ResolvedTheme,
  ResourceSnapshot,
  SaveSettingsInput,
  SnapshotDiff,
  SnapshotStats,
  ThemePreference,
} from "./types/telemetry";
import { formatBytes } from "./api/bridge";
import { GaugeRing, severityColor, TrendSparkline } from "./components/GaugeRing";
import { MinimalPopover } from "./components/MinimalPopover";
import { AppInspector } from "./components/AppInspector";
import { SnapshotTimeline } from "./components/SnapshotTimeline";
import { AiDiagnosticsView } from "./components/AiDiagnosticsView";
import { SettingsView } from "./components/SettingsView";
import {
  IconActivity,
  IconClock,
  IconCpu,
  IconDisk,
  IconMemory,
  IconMoon,
  IconSliders,
  IconSpark,
  IconSun,
  IconThermo,
  IconUpRight,
  SentinelLogo,
} from "./components/Icons";

function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

const SentinelAppInner: React.FC<{
  isPopoverWindow: boolean;
  settings: AppSettings;
  telemetry: MacroTelemetry;
  snapshots: ResourceSnapshot[];
  stats: SnapshotStats;
  diff: SnapshotDiff | null;
  diagnosis: AiDiagnosisResponse | null;
  aiLoading: boolean;
  mode: "minimal" | "detail";
  detailTab: DetailTab;
  selectedAppId: string;
  onChangeMode: (m: "minimal" | "detail") => void;
  onChangeDetailTab: (tab: DetailTab) => void;
  onSelectAppId: (id: string) => void;
  onSaveSettings: (input: SaveSettingsInput) => Promise<void>;
  onCleanupOlderThan: (days: number) => Promise<number>;
  onClearAllSnapshots: () => Promise<number>;
  onCompareSnapshots: (baseId: string, targetId: string) => Promise<void>;
  onRunDiagnosis: (opts?: { baseId?: string | null; targetId?: string | null; focusAppId?: string | null }) => Promise<void>;
  onPauseFamily: (familyId: string) => Promise<void>;
  onResumeFamily: (familyId: string) => Promise<void>;
  onTerminatePid: (pid: number) => Promise<void>;
}> = ({
  isPopoverWindow,
  settings,
  telemetry,
  snapshots,
  stats,
  diff,
  diagnosis,
  aiLoading,
  mode,
  detailTab,
  selectedAppId,
  onChangeMode,
  onChangeDetailTab,
  onSelectAppId,
  onSaveSettings,
  onCleanupOlderThan,
  onClearAllSnapshots,
  onCompareSnapshots,
  onRunDiagnosis,
  onPauseFamily,
  onResumeFamily,
  onTerminatePid,
}) => {
  const { lang, setLang } = useI18n();
  const [uiTheme, setUiTheme] = useState<ThemePreference>(settings.theme);
  const [uiLang, setUiLang] = useState<Language>(settings.language);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const { t } = useI18n();
  const resolvedTheme = resolveTheme(uiTheme);

  useEffect(() => {
    setUiTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    setUiLang(settings.language);
  }, [settings.language]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    if (!toastMsg) return;
    const id = setTimeout(() => setToastMsg(null), 2800);
    return () => clearTimeout(id);
  }, [toastMsg]);

  const showToast = (m: string) => setToastMsg(m);

  const handleUpdateTheme = (next: ThemePreference) => {
    document.documentElement.setAttribute("data-theme", next === "system" ? resolveTheme("system") : next);
    setUiTheme(next);
    void api.saveSettings({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: null,
      autoSnapshotMinutes: settings.autoSnapshotMinutes,
      autoCaptureSpikes: settings.autoCaptureSpikes,
      maxRetentionDays: settings.maxRetentionDays,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme: next,
      language: uiLang,
    });
  };

  const handleUpdateLang = (next: Language) => {
    setLang(next);
    setUiLang(next);
    void api.saveSettings({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: null,
      autoSnapshotMinutes: settings.autoSnapshotMinutes,
      autoCaptureSpikes: settings.autoCaptureSpikes,
      maxRetentionDays: settings.maxRetentionDays,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme: uiTheme,
      language: next,
    });
  };

  const handleOpenDetail = async (tab: DetailTab, appId?: string | null) => {
    if (appId) onSelectAppId(appId);
    onChangeDetailTab(tab);
    if (isPopoverWindow && api.isNativeDesktop()) {
      // Native macOS / Windows: dismiss 428px popover and bring up the spacious 1180x800 Detail Cockpit window
      await api.openDetailWindow(tab, appId ?? null);
    } else {
      onChangeMode("detail");
    }
  };

  const handleCollapseToMinimal = async () => {
    if (!isPopoverWindow && api.isNativeDesktop()) {
      await api.collapseToMenubar();
    } else {
      onChangeMode("minimal");
    }
  };

  const handleQuickFreq = async (minutes: number) => {
    await onSaveSettings({ ...settings, apiKey: null, autoSnapshotMinutes: minutes });
  };

  const handleQuickRetention = async (days: number) => {
    await onSaveSettings({ ...settings, apiKey: null, maxRetentionDays: days });
  };

  const renderQuickControls = () => (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
      <button
        className="btn sm"
        onClick={() => handleUpdateLang(lang === "zh-CN" ? "en-US" : "zh-CN")}
        data-testid="toolbar-lang-btn"
      >
        {lang === "zh-CN" ? "EN" : "中文"}
      </button>
      <button
        className="btn sm"
        onClick={() => handleUpdateTheme(resolvedTheme === "dark" ? "light" : "dark")}
        title={resolvedTheme === "dark" ? t.theme.switchToLight : t.theme.switchToDark}
        data-testid="toolbar-theme-btn"
      >
        {resolvedTheme === "dark" ? <IconSun size={13} /> : <IconMoon size={13} />}
      </button>
    </div>
  );

  // =========================================================================
  // NATIVE MENUBAR POPOVER WINDOW (?window=popover inside Tauri desktop):
  // Pure transparent drop-down anchored right under the clicked Menu Bar icon!
  // =========================================================================
  if (isPopoverWindow && api.isNativeDesktop()) {
    return (
      <div className="popover-native-shell">
        <MinimalPopover
          telemetry={telemetry}
          settings={settings}
          resolvedTheme={resolvedTheme}
          nativeMode={true}
          onOpenDetail={handleOpenDetail}
          onToggleTheme={handleUpdateTheme}
          onChangeLang={handleUpdateLang}
        />
      </div>
    );
  }

  const scCol = severityColor(telemetry.macroScore);

  // Browser preview minimal mode (when not running inside Tauri native popover window)
  if (mode === "minimal") {
    return (
      <div className="popover-preview-shell">
        <div style={{ maxWidth: 360, margin: "0 auto 12px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div className="brand-inline">
            <SentinelLogo size={22} />
            <span>{t.appName}</span>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <div className="seg">
              <button className="seg-btn active" data-testid="switch-minimal-btn">
                {lang === "zh-CN" ? "简洁模式" : "Minimal"}
              </button>
              <button className="seg-btn" onClick={() => onChangeMode("detail")} data-testid="switch-detail-btn">
                {lang === "zh-CN" ? "详细模式" : "Detail Mode"}
              </button>
            </div>
            {renderQuickControls()}
          </div>
        </div>

        <MinimalPopover
          telemetry={telemetry}
          settings={settings}
          resolvedTheme={resolvedTheme}
          nativeMode={false}
          onOpenDetail={handleOpenDetail}
          onToggleTheme={handleUpdateTheme}
          onChangeLang={handleUpdateLang}
        />

        {toastMsg && <div className="toast-banner">{toastMsg}</div>}
      </div>
    );
  }

  // =========================================================================
  // FULL DETAIL COCKPIT WINDOW (?window=main, 1180x800 resizable)
  // =========================================================================
  return (
    <div className="cockpit-frame" data-testid="detail-cockpit">
      <header className="cockpit-toolbar">
        <div className="brand-inline">
          <SentinelLogo size={22} />
          <span>{t.appName}</span>
        </div>

        <nav className="win-tabs">
          <button className={`win-tab ${detailTab === "macro" ? "active" : ""}`} onClick={() => onChangeDetailTab("macro")}>
            <IconActivity size={13} /> {t.tabs.macro}
          </button>
          <button className={`win-tab ${detailTab === "snapshots" ? "active" : ""}`} onClick={() => onChangeDetailTab("snapshots")}>
            <IconClock size={13} /> {t.tabs.snapshots}
          </button>
          <button className={`win-tab ${detailTab === "ai" ? "active" : ""}`} onClick={() => onChangeDetailTab("ai")}>
            <IconSpark size={13} /> {t.tabs.ai}
          </button>
          <button className={`win-tab ${detailTab === "settings" ? "active" : ""}`} onClick={() => onChangeDetailTab("settings")}>
            <IconSliders size={13} /> {t.tabs.settings}
          </button>
        </nav>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span className="mono" style={{ fontSize: 11.5, color: scCol, fontWeight: 700 }}>
            {telemetry.macroScore} · {telemetry.tempC !== null ? `${Math.round(telemetry.tempC)}°C` : telemetry.thermalState}
          </span>
          <button
            className="btn sm"
            onClick={handleCollapseToMinimal}
            data-testid="switch-minimal-btn"
            title="Collapse to menu bar / 收起到菜单栏"
          >
            <IconUpRight size={11} style={{ transform: "rotate(90deg)" }} />
            {lang === "zh-CN" ? "收起到菜单栏" : "Menu Bar"}
          </button>
          {renderQuickControls()}
        </div>
      </header>

      <main className="cockpit-body">
        {detailTab === "macro" && (
          <>
            <div className="surface-card">
              <div className="macro-grid">
                <GaugeRing score={telemetry.macroScore} size={114} label={t.detail.scoreSubtitle} />
                <div>
                  <div style={{ fontSize: 17, fontWeight: 740, marginBottom: 4 }}>
                    {lang === "zh-CN" ? telemetry.summaryZh : telemetry.summaryEn}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--dim)", marginBottom: 11 }}>
                    {t.detail.headroomLabel}{" "}
                    <b className="mono" style={{ color: "var(--ok)" }}>
                      {telemetry.headroomPct}%
                    </b>{" "}
                    · {t.detail.autoFreqLabel}:{" "}
                    <b className="mono">{settings.autoSnapshotMinutes}m</b> ·{" "}
                    <b className="mono">
                      {settings.maxRetentionDays} {t.snapshots.daysUnit}
                    </b>
                  </div>
                  <div className="stacked-track" style={{ height: 9, marginBottom: 9 }}>
                    {telemetry.allocations.map((seg, i) => (
                      <div key={`${seg.name}-${i}`} style={{ width: `${seg.pct}%`, background: seg.color }} />
                    ))}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 11.5, color: "var(--dim)" }}>
                    {telemetry.allocations.map((seg, i) => (
                      <span key={`${seg.name}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <i style={{ width: 7, height: 7, borderRadius: 2, background: seg.color, display: "inline-block" }} />
                        {seg.name} <b className="mono" style={{ color: "var(--txt)" }}>{seg.pct}%</b>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="kpi-4 mono">
              <div className="kpi-tile">
                <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span>{t.detail.cpuTile}</span>
                  <IconCpu size={13} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 760 }}>{Math.round(telemetry.cpuTotalPct)}%</div>
                <div style={{ fontSize: 11, color: "var(--dim)", marginTop: 4 }}>{t.detail.cpuSub}</div>
              </div>

              <div className="kpi-tile">
                <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span>{t.detail.thermalTile}</span>
                  <IconThermo size={13} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 760, color: scCol }}>
                  {telemetry.tempC !== null ? `${telemetry.tempC.toFixed(1)}°C` : telemetry.thermalState}
                </div>
                <div style={{ fontSize: 11, color: "var(--dim)", marginTop: 4 }}>
                  ~{telemetry.wattsEst}W · {telemetry.thermalState}
                </div>
              </div>

              <div className="kpi-tile">
                <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span>{t.detail.memTile}</span>
                  <IconMemory size={13} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 760, color: "var(--mem)" }}>{telemetry.memoryPressurePct}%</div>
                <div style={{ fontSize: 11, color: "var(--dim)", marginTop: 4 }}>
                  {t.detail.swapLabel} {formatBytes(telemetry.swapUsedBytes, 1)}
                </div>
              </div>

              <div className="kpi-tile">
                <div style={{ fontSize: 11, color: "var(--muted)", display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                  <span>{t.detail.diskTile}</span>
                  <IconDisk size={13} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 760 }}>{formatBytes(telemetry.diskIoBytesPerSec, 1)}/s</div>
                <div style={{ fontSize: 11, color: "var(--dim)", marginTop: 4 }}>{t.detail.diskSub}</div>
              </div>
            </div>

            <div className="surface-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12.5 }}>
                <strong>{t.detail.trendTitle}</strong>
                <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                  {telemetry.capabilities.os} / {telemetry.capabilities.arch} · {telemetry.capabilities.tempSource}
                </span>
              </div>
              <TrendSparkline
                points={[18, 22, 26, 34, 48, 60, 68, 76, 74, 81, telemetry.macroScore]}
                color={scCol}
                height={82}
              />
            </div>

            <AppInspector
              telemetry={telemetry}
              selectedAppId={selectedAppId}
              onSelectApp={onSelectAppId}
              onPauseFamily={async (id) => {
                await onPauseFamily(id);
                showToast(t.toast.paused);
              }}
              onResumeFamily={async (id) => {
                await onResumeFamily(id);
                showToast(t.toast.resumed);
              }}
              onRestartFamily={async (_id, pid) => {
                await onTerminatePid(pid);
                showToast(t.toast.terminated);
              }}
              onTerminatePid={async (pid) => {
                await onTerminatePid(pid);
                showToast(t.toast.terminated);
              }}
              onAskAiAboutApp={async (familyId) => {
                onChangeDetailTab("ai");
                await onRunDiagnosis({ focusAppId: familyId });
              }}
            />
          </>
        )}

        {detailTab === "snapshots" && (
          <SnapshotTimeline
            snapshots={snapshots}
            stats={stats}
            diff={diff}
            autoSnapshotMinutes={settings.autoSnapshotMinutes}
            maxRetentionDays={settings.maxRetentionDays}
            onChangeFrequency={handleQuickFreq}
            onChangeRetentionDays={handleQuickRetention}
            onCompare={onCompareSnapshots}
            onCleanupOlderThan={async (days) => {
              const removed = await onCleanupOlderThan(days);
              showToast(t.toast.cleanedToast(days, removed));
            }}
            onClearAll={async () => {
              const removed = await onClearAllSnapshots();
              showToast(t.toast.clearedAllToast(removed));
            }}
            onSendDiffToAi={async (baseId, targetId) => {
              onChangeDetailTab("ai");
              await onRunDiagnosis({ baseId, targetId });
            }}
          />
        )}

        {detailTab === "ai" && (
          <AiDiagnosticsView
            settings={settings}
            diagnosis={diagnosis}
            loading={aiLoading}
            onRunDiagnosis={() => onRunDiagnosis({ focusAppId: selectedAppId })}
            onGoSettings={() => onChangeDetailTab("settings")}
            onExecuteAction={async (actionType, familyId, pid) => {
              if (actionType === "pause" && familyId) {
                await onPauseFamily(familyId);
                showToast(t.toast.paused);
              } else if (pid) {
                await onTerminatePid(pid);
                showToast(t.toast.terminated);
              } else if (familyId) {
                onSelectAppId(familyId);
                onChangeDetailTab("macro");
              }
            }}
          />
        )}

        {detailTab === "settings" && (
          <SettingsView
            settings={settings}
            snapshotStats={stats}
            osLabel={`${telemetry.capabilities.os} (${telemetry.capabilities.arch})`}
            tempSource={telemetry.capabilities.tempSource}
            onSaveSettings={async (input) => {
              setLang(input.language);
              setUiLang(input.language);
              setUiTheme(input.theme);
              await onSaveSettings(input);
              showToast(t.toast.settingsSaved);
            }}
            onCleanup7d={async () => {
              const removed = await onCleanupOlderThan(7);
              showToast(t.toast.cleanedToast(7, removed));
            }}
            onClearAll={async () => {
              const removed = await onClearAllSnapshots();
              showToast(t.toast.clearedAllToast(removed));
            }}
          />
        )}
      </main>

      {toastMsg && <div className="toast-banner">{toastMsg}</div>}
    </div>
  );
};

const DEFAULT_SETTINGS: AppSettings = {
  provider: "deepseek",
  baseUrl: "https://api.deepseek.com/v1",
  model: "deepseek-reasoner",
  hasApiKey: false,
  autoSnapshotMinutes: 15,
  autoCaptureSpikes: true,
  maxRetentionDays: 15,
  marathonThresholdMins: 10,
  theme: "dark",
  language: "zh-CN",
};

export const App: React.FC = () => {
  const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const isPopoverWindow = params.get("window") === "popover";

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [telemetry, setTelemetry] = useState<MacroTelemetry | null>(null);
  const [snapshots, setSnapshots] = useState<ResourceSnapshot[]>([]);
  const [stats, setStats] = useState<SnapshotStats>({ totalCount: 0, totalBytes: 0, oldestMs: null });
  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [diagnosis, setDiagnosis] = useState<AiDiagnosisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [mode, setMode] = useState<"minimal" | "detail">(isPopoverWindow ? "minimal" : "detail");
  const [detailTab, setDetailTab] = useState<DetailTab>("macro");
  const [selectedAppId, setSelectedAppId] = useState<string>("");

  const refreshSnapshots = async () => {
    const [list, st] = await Promise.all([api.listSnapshots(120), api.getSnapshotStats()]);
    setSnapshots(list);
    setStats(st);
    if (list.length >= 2) {
      const d = await api.diffSnapshots(list[list.length - 1].id, list[0].id);
      setDiff(d);
    } else {
      setDiff(null);
    }
  };

  useEffect(() => {
    if (isPopoverWindow) {
      document.documentElement.classList.add("native-popover");
    } else {
      document.documentElement.classList.remove("native-popover");
    }
  }, [isPopoverWindow]);

  useEffect(() => {
    api.setOpenDetailFallback((tab, appId) => {
      if (appId) setSelectedAppId(appId);
      setDetailTab(tab as DetailTab);
      setMode("detail");
    });
    return () => api.setOpenDetailFallback(null);
  }, []);

  useEffect(() => {
    let alive = true;
    let unlistenNav: (() => void) | null = null;
    let unlistenTel: (() => void) | null = null;
    let unlistenCfg: (() => void) | null = null;

    (async () => {
      const [t, s] = await Promise.all([api.getLiveTelemetry(), api.getSettings()]);
      if (!alive) return;
      const overrideTheme = params.get("theme") as ThemePreference | null;
      const overrideLang = params.get("lang") as Language | null;
      const effectiveSettings: AppSettings = {
        ...s,
        ...(overrideTheme && ["light", "dark", "system"].includes(overrideTheme) ? { theme: overrideTheme } : {}),
        ...(overrideLang && ["zh-CN", "en-US"].includes(overrideLang) ? { language: overrideLang } : {}),
      };
      setTelemetry(t);
      setSettings(effectiveSettings);
      setSelectedAppId((prev) => prev || t.apps[0]?.id || "");
      await refreshSnapshots();
    })();

    // Subscribe to native Tauri IPC events when running inside desktop .app
    if (api.isNativeDesktop()) {
      (async () => {
        try {
          const { listen } = await import("@tauri-apps/api/event");
          unlistenNav = await listen<{ tab: DetailTab; appId?: string | null }>(
            "navigate-target",
            (ev) => {
              if (ev.payload.appId) setSelectedAppId(ev.payload.appId);
              if (ev.payload.tab) setDetailTab(ev.payload.tab);
              setMode("detail");
            }
          );
          unlistenTel = await listen<MacroTelemetry>("telemetry-updated", (ev) => {
            if (alive && ev.payload) setTelemetry(ev.payload);
          });
          unlistenCfg = await listen<AppSettings>("settings-updated", (ev) => {
            if (alive && ev.payload) setSettings(ev.payload);
          });
        } catch {
          // ignore in non-tauri environment
        }
      })();
    }

    const timer = setInterval(async () => {
      if (api.isNativeDesktop()) return;
      const live = await api.getLiveTelemetry();
      if (alive) setTelemetry(live);
    }, 3000);

    return () => {
      alive = false;
      clearInterval(timer);
      unlistenNav?.();
      unlistenTel?.();
      unlistenCfg?.();
    };
  }, []);

  if (!telemetry) {
    return null;
  }

  return (
    <I18nProvider
      lang={settings.language}
      onChangeLang={(next) => setSettings((prev) => ({ ...prev, language: next }))}
    >
      <SentinelAppInner
        isPopoverWindow={isPopoverWindow}
        settings={settings}
        telemetry={telemetry}
        snapshots={snapshots}
        stats={stats}
        diff={diff}
        diagnosis={diagnosis}
        aiLoading={aiLoading}
        mode={mode}
        detailTab={detailTab}
        selectedAppId={selectedAppId || telemetry.apps[0]?.id || ""}
        onChangeMode={setMode}
        onChangeDetailTab={setDetailTab}
        onSelectAppId={setSelectedAppId}
        onSaveSettings={async (input) => {
          const updated = await api.saveSettings(input);
          setSettings(updated);
          await refreshSnapshots();
        }}
        onCleanupOlderThan={async (days) => {
          const removed = await api.cleanupSnapshotsOlderThan(days);
          await refreshSnapshots();
          return removed;
        }}
        onClearAllSnapshots={async () => {
          const removed = await api.clearAllSnapshots();
          await refreshSnapshots();
          return removed;
        }}
        onCompareSnapshots={async (baseId, targetId) => {
          const d = await api.diffSnapshots(baseId, targetId);
          setDiff(d);
        }}
        onRunDiagnosis={async (opts) => {
          setAiLoading(true);
          try {
            const res = await api.runAiDiagnosis({
              baseSnapshotId: opts?.baseId ?? null,
              targetSnapshotId: opts?.targetId ?? null,
              focusAppId: opts?.focusAppId ?? null,
            });
            setDiagnosis(res);
          } finally {
            setAiLoading(false);
          }
        }}
        onPauseFamily={async (familyId) => {
          await api.pauseAppFamily(familyId);
          setTelemetry(await api.getLiveTelemetry());
        }}
        onResumeFamily={async (familyId) => {
          await api.resumeAppFamily(familyId);
          setTelemetry(await api.getLiveTelemetry());
        }}
        onTerminatePid={async (pid) => {
          await api.terminateProcessPid(pid, false);
          setTelemetry(await api.getLiveTelemetry());
        }}
      />
    </I18nProvider>
  );
};

export default App;
