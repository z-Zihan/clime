import React, { useEffect, useRef, useState } from "react";
import { Button as AntButton, Card, Col, ConfigProvider, Row, Space, Statistic, Tag, Tooltip, theme as antdTheme } from "antd";
import {
  Activity,
  Clock,
  Cpu,
  Flame,
  HardDrive,
  Languages,
  MemoryStick,
  Minimize2,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "lucide-react";
import { api, formatBytes } from "./api/bridge";
import { I18nProvider, useI18n } from "./i18n";
import type {
  AiDiagnosisResponse,
  AppLogEntry,
  AppSettings,
  DetailTab,
  Language,
  LogStats,
  MacroTelemetry,
  ResolvedTheme,
  ResourceSnapshot,
  SaveSettingsInput,
  SnapshotDiff,
  SnapshotStats,
  ThemePreference,
} from "./types/telemetry";
import { GaugeRing, severityColor, TrendSparkline } from "./components/GaugeRing";
import { MinimalPopover } from "./components/MinimalPopover";
import { AppInspector } from "./components/AppInspector";
import { SnapshotTimeline } from "./components/SnapshotTimeline";
import { AiDiagnosticsView } from "./components/AiDiagnosticsView";
import { SettingsView } from "./components/SettingsView";
import { SentinelLogo } from "./components/Icons";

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
  logs: AppLogEntry[];
  logStats: LogStats;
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
  onRefreshLogs: (levelFilter?: string | null) => Promise<void>;
  onCleanupLogsOlderThan: (days: number) => Promise<number>;
  onClearAllLogs: () => Promise<number>;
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
  logs,
  logStats,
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
  onRefreshLogs,
  onCleanupLogsOlderThan,
  onClearAllLogs,
  onCompareSnapshots,
  onRunDiagnosis,
  onPauseFamily,
  onResumeFamily,
  onTerminatePid,
}) => {
  const { lang, setLang, t } = useI18n();
  const isZh = lang === "zh-CN";
  const [uiTheme, setUiTheme] = useState<ThemePreference>(settings.theme);
  const [uiLang, setUiLang] = useState<Language>(settings.language);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [aiFocusAppId, setAiFocusAppId] = useState<string | null>(null);

  const resolvedTheme = resolveTheme(uiTheme);
  const isDark = resolvedTheme === "dark";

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
    const id = setTimeout(() => setToastMsg(null), 3000);
    return () => clearTimeout(id);
  }, [toastMsg]);

  const showToast = (m: string) => setToastMsg(m);

  const logClick = (action: string, detail?: string) => {
    if (api.isNativeDesktop()) {
      void api.recordUiLog("action", "ui_click", action, detail ?? null);
    }
  };

  const handleUpdateTheme = (next: ThemePreference) => {
    document.documentElement.setAttribute("data-theme", next === "system" ? resolveTheme("system") : next);
    setUiTheme(next);
    logClick("toggle_theme", next);
    void api.saveSettings({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: null,
      autoSnapshotMinutes: settings.autoSnapshotMinutes,
      autoCaptureSpikes: settings.autoCaptureSpikes,
      maxRetentionDays: settings.maxRetentionDays,
      logMaxRetentionDays: settings.logMaxRetentionDays ?? 7,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme: next,
      language: uiLang,
    });
  };

  const handleUpdateLang = (next: Language) => {
    setLang(next);
    setUiLang(next);
    logClick("toggle_language", next);
    void api.saveSettings({
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: null,
      autoSnapshotMinutes: settings.autoSnapshotMinutes,
      autoCaptureSpikes: settings.autoCaptureSpikes,
      maxRetentionDays: settings.maxRetentionDays,
      logMaxRetentionDays: settings.logMaxRetentionDays ?? 7,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme: uiTheme,
      language: next,
    });
  };

  const handleOpenDetail = async (tab: DetailTab, appId?: string | null) => {
    logClick("open_detail_from_popover", `tab=${tab}${appId ? `, app=${appId}` : ""}`);
    if (appId) onSelectAppId(appId);
    onChangeDetailTab(tab);
    if (isPopoverWindow && api.isNativeDesktop()) {
      await api.openDetailWindow(tab, appId ?? null);
    } else {
      onChangeMode("detail");
    }
  };

  const handleCollapseToMinimal = async () => {
    logClick("collapse_detail_to_menubar");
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

  // =========================================================================
  // NATIVE MENUBAR POPOVER WINDOW (?window=popover inside Tauri desktop):
  // Ultra-lightweight, zero AntD JS overhead, instant Retina NSPanel pop-up!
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
  const macroPoints =
    telemetry.macroTrend && telemetry.macroTrend.length > 0
      ? telemetry.macroTrend
      : [telemetry.macroScore];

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
                {isZh ? "简洁模式" : "Minimal"}
              </button>
              <button className="seg-btn" onClick={() => onChangeMode("detail")} data-testid="switch-detail-btn">
                {isZh ? "详细模式" : "Detail Mode"}
              </button>
            </div>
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
  // FULL DETAIL COCKPIT WINDOW (?window=main, native resizable Ant Design 6 app)
  // =========================================================================
  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          borderRadius: 12,
          colorPrimary: "#6366f1",
          colorBgContainer: isDark ? "#151a25" : "#ffffff",
          colorBgElevated: isDark ? "#1b2230" : "#ffffff",
          fontFamily: "var(--font-sans)",
        },
      }}
    >
      <div className="cockpit-frame" data-testid="detail-cockpit">
        <header className="cockpit-toolbar">
          <div className="brand-inline">
            <SentinelLogo size={24} />
            <span>{t.appName}</span>
            <Tag
              color={telemetry.macroScore >= 75 ? "error" : telemetry.macroScore >= 50 ? "warning" : "success"}
              className="mono"
              style={{ marginInlineStart: 4, marginInlineEnd: 0, fontWeight: 700 }}
            >
              {telemetry.macroScore} ·{" "}
              {telemetry.tempC !== null ? `${Math.round(telemetry.tempC)}°C` : telemetry.thermalState}
            </Tag>
          </div>

          <nav className="win-tabs" aria-label="Main Navigation">
            <button
              className={`win-tab ${detailTab === "macro" ? "active" : ""}`}
              onClick={() => {
                logClick("switch_tab", "macro");
                onChangeDetailTab("macro");
              }}
              data-testid="nav-tab-macro"
            >
              <Activity size={14} /> {t.tabs.macro}
            </button>
            <button
              className={`win-tab ${detailTab === "snapshots" ? "active" : ""}`}
              onClick={() => {
                logClick("switch_tab", "snapshots");
                onChangeDetailTab("snapshots");
              }}
              data-testid="nav-tab-snapshots"
            >
              <Clock size={14} /> {t.tabs.snapshots}
            </button>
            <button
              className={`win-tab ${detailTab === "ai" ? "active" : ""}`}
              onClick={() => {
                logClick("switch_tab", "ai");
                onChangeDetailTab("ai");
              }}
              data-testid="nav-tab-ai"
            >
              <Sparkles size={14} /> {t.tabs.ai}
            </button>
            <button
              className={`win-tab ${detailTab === "settings" ? "active" : ""}`}
              onClick={() => {
                logClick("switch_tab", "settings");
                onChangeDetailTab("settings");
              }}
              data-testid="nav-tab-settings"
            >
              <SlidersHorizontal size={14} /> {t.tabs.settings}
              {logStats.errorCount > 0 && (
                <span
                  className="mono"
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "0 5px",
                    borderRadius: 99,
                    background: "var(--danger-bg)",
                    color: "var(--danger-txt)",
                    border: "1px solid var(--danger-border)",
                  }}
                >
                  {logStats.errorCount}
                </span>
              )}
            </button>
          </nav>

          <Space size={6} wrap>
            <AntButton
              size="small"
              icon={<Minimize2 size={12} />}
              onClick={handleCollapseToMinimal}
              data-testid="switch-minimal-btn"
            >
              {isZh ? "收起到菜单栏" : "Menu Bar"}
            </AntButton>
            <AntButton
              size="small"
              icon={<Languages size={13} />}
              onClick={() => handleUpdateLang(lang === "zh-CN" ? "en-US" : "zh-CN")}
              data-testid="toolbar-lang-btn"
            >
              {lang === "zh-CN" ? "EN" : "中文"}
            </AntButton>
            <AntButton
              size="small"
              icon={isDark ? <Sun size={13} /> : <Moon size={13} />}
              onClick={() => handleUpdateTheme(isDark ? "light" : "dark")}
              title={isDark ? t.theme.switchToLight : t.theme.switchToDark}
              data-testid="toolbar-theme-btn"
            />
          </Space>
        </header>

        <main className="cockpit-body">
          {detailTab === "macro" && (
            <>
              {/* Macro Pressure Hero Card */}
              <Card style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
                <div className="macro-grid">
                  <GaugeRing score={telemetry.macroScore} size={116} label={t.detail.scoreSubtitle} />
                  <div>
                    <Space size={8} wrap style={{ marginBottom: 6 }}>
                      <span style={{ fontSize: 17, fontWeight: 740 }}>
                        {isZh ? telemetry.summaryZh : telemetry.summaryEn}
                      </span>
                      <Tag color="success" className="mono" style={{ marginInlineEnd: 0 }}>
                        {t.detail.headroomLabel} {telemetry.headroomPct}%
                      </Tag>
                    </Space>

                    <div style={{ fontSize: 12, color: "var(--dim)", marginBottom: 10 }}>
                      {t.detail.autoFreqLabel}:{" "}
                      <b className="mono">{settings.autoSnapshotMinutes}m</b> · {isZh ? "快照留存" : "Snapshot TTL"}{" "}
                      <b className="mono">
                        {settings.maxRetentionDays} {t.snapshots.daysUnit}
                      </b>{" "}
                      · {t.snapshots.logRetentionTitle}{" "}
                      <b className="mono">
                        {settings.logMaxRetentionDays ?? 7} {t.snapshots.daysUnit}
                      </b>
                    </div>

                    {/* Interactive 100% Resource Allocation Bar */}
                    <div className="stacked-track" style={{ height: 10, marginBottom: 10 }}>
                      {telemetry.allocations.map((seg, i) => (
                        <Tooltip key={`${seg.name}-${i}`} title={`${seg.name}: ${seg.pct}%`}>
                          <div
                            style={{
                              width: `${seg.pct}%`,
                              background: seg.color,
                              height: "100%",
                              cursor: seg.familyId ? "pointer" : "default",
                            }}
                            onClick={() => {
                              if (seg.familyId) onSelectAppId(seg.familyId);
                            }}
                          />
                        </Tooltip>
                      ))}
                    </div>

                    <Space size={14} wrap style={{ fontSize: 12, color: "var(--dim)" }}>
                      {telemetry.allocations.map((seg, i) => (
                        <span key={`${seg.name}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                          <i style={{ width: 8, height: 8, borderRadius: 2.5, background: seg.color, display: "inline-block" }} />
                          {seg.name}{" "}
                          <b className="mono" style={{ color: "var(--txt)" }}>
                            {seg.pct}%
                          </b>
                        </span>
                      ))}
                    </Space>
                  </div>
                </div>
              </Card>

              {/* 4 Real System KPI Stat Cards */}
              <Row gutter={[12, 12]}>
                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={6}><Cpu size={13} /> {t.detail.cpuTile}</Space>}
                      value={Math.round(telemetry.cpuTotalPct)}
                      suffix="%"
                      styles={{ content: { fontSize: 22, fontFamily: "var(--font-mono)" } }}
                    />
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>{t.detail.cpuSub}</div>
                  </Card>
                </Col>

                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={6}><Flame size={13} color={scCol} /> {t.detail.thermalTile}</Space>}
                      value={telemetry.tempC !== null ? `${telemetry.tempC.toFixed(1)}°C` : telemetry.thermalState}
                      styles={{ content: { fontSize: 22, fontFamily: "var(--font-mono)", color: scCol } }}
                    />
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                      ~{telemetry.wattsEst}W · {telemetry.thermalState}
                    </div>
                  </Card>
                </Col>

                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={6}><MemoryStick size={13} color="var(--mem)" /> {t.detail.memTile}</Space>}
                      value={telemetry.memoryPressurePct}
                      suffix="%"
                      styles={{ content: { fontSize: 22, fontFamily: "var(--font-mono)", color: "var(--mem)" } }}
                    />
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
                      {formatBytes(telemetry.memoryUsedBytes, 1)} / {formatBytes(telemetry.memoryTotalBytes, 0)} ·{" "}
                      {t.detail.swapLabel} {formatBytes(telemetry.swapUsedBytes, 1)}
                    </div>
                  </Card>
                </Col>

                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={6}><HardDrive size={13} color="#0ea5e9" /> {t.detail.diskTile}</Space>}
                      value={`${formatBytes(telemetry.diskIoBytesPerSec, 1)}/s`}
                      styles={{ content: { fontSize: 20, fontFamily: "var(--font-mono)" } }}
                    />
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>{t.detail.diskSub}</div>
                  </Card>
                </Col>
              </Row>

              {/* REAL Live Rolling Macro Pressure Trend (Zero Hardcoded Dummy Numbers!) */}
              <Card
                size="small"
                style={{ background: "var(--surface)", borderColor: "var(--line)" }}
                title={
                  <Space size={7}>
                    <Activity size={14} color={scCol} />
                    <span>{t.detail.trendTitle}</span>
                    <Tag className="mono" style={{ fontSize: 10.5, marginInlineEnd: 0 }}>
                      {macroPoints.length} {isZh ? "次实测" : "samples"}
                    </Tag>
                  </Space>
                }
                extra={
                  <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                    {telemetry.capabilities.os} / {telemetry.capabilities.arch} · {telemetry.capabilities.tempSource}
                  </span>
                }
              >
                <TrendSparkline points={macroPoints} color={scCol} height={84} />
              </Card>

              {/* Master-Detail App Inspector */}
              <AppInspector
                telemetry={telemetry}
                settings={settings}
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
                onTerminatePid={async (pid) => {
                  await onTerminatePid(pid);
                  showToast(t.toast.terminated);
                }}
                onAskAiAboutApp={async (familyId) => {
                  setAiFocusAppId(familyId);
                  onChangeDetailTab("ai");
                  await onRunDiagnosis({ focusAppId: familyId });
                }}
                onRecordUiAction={(act, det) => logClick(act, det)}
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
                setAiFocusAppId(null);
                onChangeDetailTab("ai");
                await onRunDiagnosis({ baseId, targetId });
              }}
              onRecordUiAction={(act, det) => logClick(act, det)}
            />
          )}

          {detailTab === "ai" && (
            <AiDiagnosticsView
              settings={settings}
              resolvedTheme={resolvedTheme}
              telemetry={telemetry}
              diagnosis={diagnosis}
              loading={aiLoading}
              focusAppId={aiFocusAppId}
              onRunDiagnosis={(focusId) => {
                const target = focusId === undefined ? aiFocusAppId : focusId;
                setAiFocusAppId(target);
                return onRunDiagnosis({ focusAppId: target });
              }}
              onGoSettings={() => onChangeDetailTab("settings")}
              onRecordUiAction={(act, det) => logClick(act, det)}
              onExecuteAction={async (actionType, familyId, pid) => {
                if (actionType === "pause" && familyId) {
                  await onPauseFamily(familyId);
                  showToast(t.toast.paused);
                } else if (actionType === "resume" && familyId) {
                  await onResumeFamily(familyId);
                  showToast(t.toast.resumed);
                } else if (actionType === "terminate" && pid) {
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
              logs={logs}
              logStats={logStats}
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
              onRefreshLogs={onRefreshLogs}
              onCleanupLogs7d={async () => {
                const removed = await onCleanupLogsOlderThan(7);
                showToast(t.toast.cleanedToast(7, removed));
              }}
              onClearAllLogs={async () => {
                const removed = await onClearAllLogs();
                showToast(t.toast.clearedAllToast(removed));
              }}
            />
          )}
        </main>

        {toastMsg && <div className="toast-banner">{toastMsg}</div>}
      </div>
    </ConfigProvider>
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
  logMaxRetentionDays: 7,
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
  const [logs, setLogs] = useState<AppLogEntry[]>([]);
  const [logStats, setLogStats] = useState<LogStats>({ totalCount: 0, errorCount: 0, warnCount: 0, totalBytes: 0, oldestMs: null });
  const logFilterRef = useRef<string | null>(null);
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

  const refreshLogs = async (levelFilter?: string | null) => {
    if (levelFilter !== undefined) {
      logFilterRef.current = levelFilter;
    }
    const [list, st] = await Promise.all([
      api.listAppLogs(200, logFilterRef.current),
      api.getLogStats(),
    ]);
    setLogs(list);
    setLogStats(st);
  };

  useEffect(() => {
    if (isPopoverWindow) {
      document.documentElement.classList.add("native-popover");
    } else {
      document.documentElement.classList.remove("native-popover");
    }
  }, [isPopoverWindow]);

  useEffect(() => {
    if (!api.isNativeDesktop()) return;
    const onErr = (ev: ErrorEvent) => {
      void api.recordUiLog(
        "error",
        "runtime",
        `Frontend error: ${ev.message || "Unknown error"}`,
        ev.filename ? `${ev.filename}:${ev.lineno}` : null
      );
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      void api.recordUiLog(
        "error",
        "runtime",
        `Unhandled promise rejection: ${String(ev.reason ?? "")}`,
        null
      );
    };
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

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
    let unlistenLogs: (() => void) | null = null;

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
      await Promise.all([refreshSnapshots(), refreshLogs(null)]);
    })();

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
          unlistenLogs = await listen("logs-updated", () => {
            if (alive) void refreshLogs();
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
      unlistenLogs?.();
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
        logs={logs}
        logStats={logStats}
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
          await Promise.all([refreshSnapshots(), refreshLogs()]);
        }}
        onCleanupOlderThan={async (days) => {
          const removed = await api.cleanupSnapshotsOlderThan(days);
          await Promise.all([refreshSnapshots(), refreshLogs()]);
          return removed;
        }}
        onClearAllSnapshots={async () => {
          const removed = await api.clearAllSnapshots();
          await Promise.all([refreshSnapshots(), refreshLogs()]);
          return removed;
        }}
        onRefreshLogs={async (levelFilter) => {
          await refreshLogs(levelFilter === undefined ? null : levelFilter);
        }}
        onCleanupLogsOlderThan={async (days) => {
          const removed = await api.cleanupLogsOlderThan(days);
          logFilterRef.current = null;
          await refreshLogs(null);
          return removed;
        }}
        onClearAllLogs={async () => {
          const removed = await api.clearAllLogs();
          logFilterRef.current = null;
          await refreshLogs(null);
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
