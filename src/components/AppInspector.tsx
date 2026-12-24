import React from "react";
import type { AppFamily, MacroTelemetry } from "../types/telemetry";
import { formatBytes, formatDuration } from "../api/bridge";
import { useI18n } from "../i18n";
import { severityColor, TrendSparkline } from "./GaugeRing";
import {
  AppKindIcon,
  IconActivity,
  IconLayers,
  IconPause,
  IconPlay,
  IconRefresh,
  IconShield,
  IconSpark,
  IconXCircle,
} from "./Icons";

interface AppInspectorProps {
  telemetry: MacroTelemetry;
  selectedAppId: string;
  onSelectApp: (appId: string) => void;
  onPauseFamily: (familyId: string) => void;
  onResumeFamily: (familyId: string) => void;
  onRestartFamily: (familyId: string, pid: number) => void;
  onTerminatePid: (pid: number) => void;
  onAskAiAboutApp: (familyId: string) => void;
}

/**
 * Detail Mode Master-Detail App Explorer:
 * - Click ANY app family on the left to inspect its complete telemetry, 30-min trend,
 *   full child process tree with command lines, and execute safe actions on the right.
 */
export const AppInspector: React.FC<AppInspectorProps> = ({
  telemetry,
  selectedAppId,
  onSelectApp,
  onPauseFamily,
  onResumeFamily,
  onRestartFamily,
  onTerminatePid,
  onAskAiAboutApp,
}) => {
  const { t, lang } = useI18n();
  const selected: AppFamily =
    telemetry.apps.find((a) => a.id === selectedAppId) ?? telemetry.apps[0];

  if (!selected) {
    return null;
  }

  const col = severityColor(selected.score);
  const leadPid = selected.children[0]?.pid;
  const supportsPause = telemetry.capabilities.supportsPauseSignal;

  return (
    <div className="explorer-grid">
      {/* LEFT: Clickable App Families List */}
      <div className="surface-card" style={{ padding: 13 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <strong style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <IconLayers size={13} /> {t.detail.allAppsTitle}
          </strong>
          <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            {telemetry.apps.length} {t.detail.appsCount}
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          {telemetry.apps.map((app, idx) => {
            const isSel = app.id === selected.id;
            const appCol = severityColor(app.score);
            return (
              <div
                key={app.id}
                className={`app-pick ${isSel ? "selected" : ""}`}
                style={{
                  borderLeftColor: app.isPaused ? "var(--muted)" : appCol,
                  opacity: app.isPaused ? 0.55 : 1,
                }}
                onClick={() => onSelectApp(app.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onSelectApp(app.id)}
                data-testid={`detail-app-item-${app.id}`}
              >
                <div style={{ position: "relative", flexShrink: 0 }}>
                  <AppKindIcon kind={app.iconKind} size={30} />
                  {idx < 3 && (
                    <span
                      className="mono"
                      style={{
                        position: "absolute",
                        left: -5,
                        top: -5,
                        width: 15,
                        height: 15,
                        borderRadius: 5,
                        background: "var(--panel)",
                        border: "1px solid var(--line-hi)",
                        fontSize: 9,
                        fontWeight: 800,
                        display: "grid",
                        placeItems: "center",
                      }}
                    >
                      {idx + 1}
                    </span>
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 640,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {app.name}
                    </span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 760, color: app.isPaused ? "var(--muted)" : appCol }}>
                      {app.isPaused ? t.detail.pausedBadge : app.score}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    CPU {Math.round(app.cpuPct)}% · {formatBytes(app.memoryBytes, 1)} · {formatDuration(app.runTimeSecs, lang)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RIGHT: Deep Application Inspector */}
      <div className="surface-card" style={{ borderColor: "var(--line-hi)", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
            <AppKindIcon kind={selected.iconKind} size={44} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 16, fontWeight: 740 }} data-testid="inspector-app-name">
                  {selected.name}
                </span>
                <span
                  className="mono"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 740,
                    padding: "2px 8px",
                    borderRadius: 7,
                    background: "var(--surface-inset)",
                    color: col,
                  }}
                >
                  {selected.isPaused ? t.detail.pausedBadge : `${t.detail.pressureBadge} ${selected.score}`}
                </span>
                {selected.isProtected && (
                  <span className="tag tag-ok">
                    <IconShield size={10} /> {t.detail.protectedBadge}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 3 }}>
                {selected.subtitle} · {selected.processCount} PIDs
              </div>
            </div>
          </div>

          {/* Process Actions Concentrated Safely in Detail Mode */}
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            <button className="btn ai sm" onClick={() => onAskAiAboutApp(selected.id)}>
              <IconSpark size={12} /> {t.detail.askAiApp}
            </button>
            {!selected.isProtected && supportsPause && selected.canPause && (
              <button
                className={`btn sm ${selected.isPaused ? "ok" : "hot"}`}
                onClick={() =>
                  selected.isPaused ? onResumeFamily(selected.id) : onPauseFamily(selected.id)
                }
              >
                {selected.isPaused ? <IconPlay size={11} /> : <IconPause size={11} />}
                {selected.isPaused ? t.detail.resume : t.detail.gentlePause}
              </button>
            )}
            {!selected.isProtected && leadPid !== undefined && (
              <button
                className="btn sm"
                onClick={() => onRestartFamily(selected.id, leadPid)}
                title="Graceful restart / 优雅重启释放"
              >
                <IconRefresh size={11} /> {t.detail.gracefulRestart}
              </button>
            )}
          </div>
        </div>

        {/* 4 Granular Metric Cards */}
        <div className="kpi-4 mono">
          <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, color: "var(--muted)" }}>{t.detail.cpuUsage}</div>
            <div style={{ fontSize: 15, fontWeight: 750, marginTop: 3 }}>{Math.round(selected.cpuPct)}%</div>
          </div>
          <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, color: "var(--muted)" }}>{t.detail.physMem}</div>
            <div style={{ fontSize: 15, fontWeight: 750, marginTop: 3, color: "var(--mem)" }}>
              {formatBytes(selected.memoryBytes, 2)}
            </div>
          </div>
          <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, color: "var(--muted)" }}>{t.detail.diskGpu}</div>
            <div style={{ fontSize: 14, fontWeight: 740, marginTop: 3 }}>
              {formatBytes(selected.diskBytesPerSec, 0)}/s · {Math.round(selected.gpuPct)}%
            </div>
          </div>
          <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: "9px 11px" }}>
            <div style={{ fontSize: 10, color: "var(--muted)" }}>{t.detail.runtimeWatts}</div>
            <div style={{ fontSize: 14, fontWeight: 740, marginTop: 3 }}>
              {formatDuration(selected.runTimeSecs, lang)} · {selected.wattsEst}W
            </div>
          </div>
        </div>

        {/* 30-Minute Single-App Trend Curve */}
        <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 12, padding: "10px 13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, fontSize: 11.5, color: "var(--dim)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <IconActivity size={12} /> {t.detail.appTrendTitle}
            </span>
            <span className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
              ID: {selected.id}
            </span>
          </div>
          <TrendSparkline points={selected.trend} color={col} height={66} />
        </div>

        {/* Child Process Family Tree */}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12 }}>
            <strong>{t.detail.childTreeTitle}</strong>
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              {selected.children.length} {t.detail.keyProcs}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {selected.children.map((child) => (
              <div
                key={child.pid}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "9px 11px",
                  borderRadius: 10,
                  background: "var(--surface-inset)",
                  border: "1px solid var(--line)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 620 }}>{child.role}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
                      PID {child.pid}
                    </span>
                    {child.isHot && <span className="tag tag-hot">{t.detail.hotFocus}</span>}
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 10.5,
                      color: "var(--muted)",
                      marginTop: 3,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {child.cmd}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 11, flexShrink: 0 }}>
                  <div className="mono" style={{ textAlign: "right", fontSize: 11, color: "var(--dim)" }}>
                    <div>CPU <b style={{ color: "var(--txt)" }}>{Math.round(child.cpuPct)}%</b></div>
                    <div>MEM <b style={{ color: "var(--mem)" }}>{formatBytes(child.memoryBytes, 1)}</b></div>
                  </div>
                  {!child.isProtected && (
                    <button
                      className="btn danger sm"
                      onClick={() => onTerminatePid(child.pid)}
                    >
                      <IconXCircle size={11} />
                      {selected.children.length > 1 ? t.detail.killSingle : t.detail.killProc}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
