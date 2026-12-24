import React from "react";
import type {
  AppFamily,
  AppSettings,
  DetailTab,
  Language,
  MacroTelemetry,
  ResolvedTheme,
  ThemePreference,
} from "../types/telemetry";
import { formatBytes, formatDuration } from "../api/bridge";
import { useI18n } from "../i18n";
import { severityColor } from "./GaugeRing";
import {
  AppKindIcon,
  IconBolt,
  IconChevronRight,
  IconClock,
  IconEye,
  IconLayers,
  IconMemory,
  IconMoon,
  IconSliders,
  IconSpark,
  IconSun,
  IconThermo,
  IconUpRight,
  SentinelLogo,
} from "./Icons";

interface MinimalPopoverProps {
  telemetry: MacroTelemetry;
  settings: AppSettings;
  resolvedTheme: ResolvedTheme;
  nativeMode?: boolean;
  onOpenDetail: (tab: DetailTab, appId?: string | null) => void;
  onToggleTheme: (next: ThemePreference) => void;
  onChangeLang: (lang: Language) => void;
}

/**
 * 100% Read-Only Minimal Mode Popover (anchored right under the Menu Bar icon):
 * - Zero destructive/mutation buttons.
 * - Compact single-screen layout (~428x446px) with Macro Pressure + pinned Top 3 consumers.
 * - Clicking any Top 3 app or footer action dismisses the popover and opens the full Detail Cockpit window.
 */
export const MinimalPopover: React.FC<MinimalPopoverProps> = ({
  telemetry,
  settings,
  resolvedTheme,
  nativeMode = false,
  onOpenDetail,
  onToggleTheme,
  onChangeLang,
}) => {
  const { t, lang } = useI18n();
  const top3: AppFamily[] = telemetry.apps.slice(0, 3);
  const scCol = severityColor(telemetry.macroScore);

  const cadenceLabel =
    settings.autoSnapshotMinutes >= 60
      ? `${settings.autoSnapshotMinutes / 60}${t.snapshots.hour}`
      : `${settings.autoSnapshotMinutes}${t.snapshots.minutes}`;

  return (
    <section
      className="popover-frame"
      style={
        nativeMode
          ? undefined
          : { maxWidth: 428, margin: "0 auto", borderRadius: 16, boxShadow: "var(--shadow-win)" }
      }
      data-testid="minimal-popover"
    >
      {/* Top Macro Pressure Strip */}
      <div style={{ padding: "15px 17px 13px", borderBottom: "1px solid var(--line)" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 9,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 7 }}>
            <span className="mono" style={{ fontSize: 30, fontWeight: 820, lineHeight: 1, color: scCol }}>
              {telemetry.macroScore}
            </span>
            <span style={{ fontSize: 12, color: "var(--dim)" }}>
              {t.minimal.scoreLabel} · {t.minimal.headroom}{" "}
              <b className="mono" style={{ color: "var(--txt)" }}>
                {telemetry.headroomPct}%
              </b>
            </span>
          </div>

          <div className="mono" style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 11.5, color: "var(--dim)" }}>
            <span className="ico" style={{ gap: 3, color: scCol }}>
              <IconThermo size={12} />
              {telemetry.tempC !== null ? `${Math.round(telemetry.tempC)}°C` : telemetry.thermalState}
            </span>
            <span className="ico" style={{ gap: 3 }}>
              <IconMemory size={12} />
              {formatBytes(telemetry.swapUsedBytes, 1)}
            </span>
            <span className="ico" style={{ gap: 3 }}>
              <IconBolt size={12} />
              {telemetry.wattsEst}W
            </span>
          </div>
        </div>

        {/* Single Resource Allocation Bar */}
        <div className="stacked-track" style={{ marginBottom: 8 }}>
          {telemetry.allocations.map((seg, i) => (
            <div
              key={`${seg.name}-${i}`}
              style={{ width: `${seg.pct}%`, background: seg.color, height: "100%" }}
              title={`${seg.name} ${seg.pct}%`}
            />
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11.5, color: "var(--dim)" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {lang === "zh-CN" ? telemetry.summaryZh : telemetry.summaryEn}
          </span>
          <span className="mono" style={{ fontSize: 10.5, color: "var(--muted)", flexShrink: 0 }}>
            {t.minimal.autoSnapHint} · {cadenceLabel}
          </span>
        </div>
      </div>

      {/* Pinned Read-Only Top 3 Consumers */}
      <div style={{ padding: "12px 15px", flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>
          <span>{t.minimal.top3Title}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 500 }}>
            <IconEye size={11} /> {t.minimal.readonlyBadge}
          </span>
        </div>

        {top3.map((app, idx) => {
          const col = severityColor(app.score);
          return (
            <div
              key={app.id}
              className="ro-app-card"
              style={{ borderLeftColor: col }}
              onClick={() => onOpenDetail("macro", app.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && onOpenDetail("macro", app.id)}
              data-testid={`minimal-top-app-${idx}`}
            >
              <div style={{ position: "relative", flexShrink: 0 }}>
                <AppKindIcon kind={app.iconKind} size={34} />
                <span
                  className="mono"
                  style={{
                    position: "absolute",
                    left: -5,
                    top: -5,
                    width: 16,
                    height: 16,
                    borderRadius: 5,
                    background: "var(--panel)",
                    border: "1px solid var(--line-hi)",
                    fontSize: 9.5,
                    fontWeight: 800,
                    display: "grid",
                    placeItems: "center",
                    color: "var(--txt)",
                  }}
                >
                  {idx + 1}
                </span>
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 650, color: "var(--txt)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {app.name}
                </div>
                <div className="mono" style={{ fontSize: 11, color: "var(--dim)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  CPU {Math.round(app.cpuPct)}% · {formatBytes(app.memoryBytes, 1)} · {formatDuration(app.runTimeSecs, lang)}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <span className="mono" style={{ fontSize: 15, fontWeight: 780, color: col, minWidth: 22, textAlign: "right" }}>
                  {app.score}
                </span>
                <span style={{ color: "var(--muted)", display: "inline-flex" }}>
                  <IconChevronRight size={13} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Clean Native Footer Actions (All open the full 1180x800 Detail Cockpit window!) */}
      <div
        style={{
          padding: "8px 10px",
          background: "var(--surface-inset)",
          borderTop: "1px solid var(--line)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "nowrap", overflow: "hidden" }}>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 7px", color: "#a5b4fc" }}
            onClick={() => onOpenDetail("ai", null)}
            data-testid="minimal-open-ai-btn"
          >
            <IconSpark size={12} /> {t.minimal.aiDiag}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 7px" }}
            onClick={() => onOpenDetail("snapshots", null)}
            data-testid="minimal-open-snapshots-btn"
          >
            <IconClock size={12} /> {t.minimal.autoSnap}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 7px" }}
            onClick={() => onOpenDetail("macro", null)}
            data-testid="minimal-open-detail-btn"
          >
            <IconLayers size={12} /> {t.minimal.openDetail}
          </button>
          <button
            className="win-tab"
            style={{ padding: "5px 6px" }}
            onClick={() => onOpenDetail("settings", null)}
            title={t.minimal.settings}
            data-testid="minimal-open-settings-btn"
          >
            <IconSliders size={13} />
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
          <button
            className="win-tab"
            style={{ padding: "5px 6px", fontSize: 11 }}
            onClick={() => onChangeLang(lang === "zh-CN" ? "en-US" : "zh-CN")}
            title="Switch language / 切换语言"
            data-testid="minimal-lang-toggle"
          >
            {lang === "zh-CN" ? "EN" : "中文"}
          </button>
          <button
            className="win-tab"
            style={{ padding: "5px 6px" }}
            onClick={() => onToggleTheme(resolvedTheme === "dark" ? "light" : "dark")}
            title={resolvedTheme === "dark" ? t.theme.switchToLight : t.theme.switchToDark}
            data-testid="minimal-theme-toggle"
          >
            {resolvedTheme === "dark" ? <IconSun size={13} /> : <IconMoon size={13} />}
          </button>
        </div>
      </div>
    </section>
  );
};
