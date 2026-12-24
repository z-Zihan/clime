import React, { useState } from "react";
import type {
  AppFamily,
  AppSettings,
  MacroTelemetry,
  MinimalDrawerTab,
  ResolvedTheme,
  ResourceSnapshot,
  Language,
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
  IconShield,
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
  snapshots: ResourceSnapshot[];
  resolvedTheme: ResolvedTheme;
  activeDrawer: MinimalDrawerTab | null;
  onToggleDrawer: (tab: MinimalDrawerTab) => void;
  onJumpToAppDetail: (appId: string) => void;
  onOpenDetail: () => void;
  onToggleTheme: (next: ThemePreference) => void;
  onChangeLang: (lang: Language) => void;
}

/**
 * 100% Read-Only Minimal Mode Popover:
 * - Zero destructive/mutation buttons (cannot kill or pause processes here).
 * - Displays macro composite score + pinned Top 3 resource consumers immediately at the top.
 * - Clicking any Top 3 card navigates cleanly into Detail Mode focused on that application.
 */
export const MinimalPopover: React.FC<MinimalPopoverProps> = ({
  telemetry,
  settings,
  snapshots,
  resolvedTheme,
  activeDrawer,
  onToggleDrawer,
  onJumpToAppDetail,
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
    <section className="popover-frame" data-testid="minimal-popover">
      {/* Compact Macro Readout */}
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
              {telemetry.tempC !== null ? `${Math.round(telemetry.tempC)}°C` : `${telemetry.thermalState}`}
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

      {/* Pinned Read-Only Top 3 List (Zero action/mutation controls!) */}
      <div style={{ padding: "12px 15px", display: "flex", flexDirection: "column", gap: 8 }}>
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
              onClick={() => onJumpToAppDetail(app.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && onJumpToAppDetail(app.id)}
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

      {/* Quiet Navigation Footer (Read-only views, Settings, Theme & Language) */}
      <div
        style={{
          padding: "8px 10px",
          background: "var(--surface-inset)",
          borderTop: "1px solid var(--line)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 1 }}>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 8px", color: activeDrawer === "ai" ? "#a5b4fc" : "var(--dim)" }}
            onClick={() => onToggleDrawer("ai")}
          >
            <IconSpark size={12} /> {t.minimal.aiDiag}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 8px", color: activeDrawer === "snapshots" ? "var(--txt)" : "var(--dim)" }}
            onClick={() => onToggleDrawer("snapshots")}
          >
            <IconClock size={12} /> {t.minimal.autoSnap}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 8px" }}
            onClick={onOpenDetail}
            data-testid="minimal-open-detail-btn"
          >
            <IconLayers size={12} /> {t.minimal.openDetail} <IconUpRight size={11} />
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11.5, padding: "5px 8px", color: activeDrawer === "settings" ? "var(--txt)" : "var(--dim)" }}
            onClick={() => onToggleDrawer("settings")}
          >
            <IconSliders size={12} /> {t.minimal.settings}
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 3 }}>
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

      {/* Read-Only Inline Drawer (No process termination actions here!) */}
      {activeDrawer && (
        <div style={{ borderTop: "1px solid var(--line)", padding: "13px 16px", background: "var(--panel)" }} data-testid={`minimal-drawer-${activeDrawer}`}>
          {activeDrawer === "ai" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <IconSpark size={12} /> {t.ai.title}
                </strong>
                <span className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
                  {settings.model}
                </span>
              </div>
              <div style={{ color: "var(--dim)", lineHeight: 1.55 }}>
                {lang === "zh-CN" ? telemetry.summaryZh : telemetry.summaryEn}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 11, color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <IconShield size={11} /> {snapshots.length} {t.snapshots.countUnit}
                </span>
                <button className="btn ai sm" onClick={onOpenDetail}>
                  <IconSpark size={11} /> {t.minimal.openDetail}
                </button>
              </div>
            </div>
          )}

          {activeDrawer === "snapshots" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 7, fontSize: 11.5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", color: "var(--dim)" }}>
                <strong>{t.snapshots.title}</strong>
                <span className="mono" style={{ fontSize: 10.5 }}>
                  {cadenceLabel} · TTL {settings.maxRetentionDays}{t.snapshots.daysUnit}
                </span>
              </div>
              {snapshots.slice(0, 3).map((s) => (
                <div
                  key={s.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "6px 9px",
                    borderRadius: 8,
                    background: "var(--surface)",
                    border: "1px solid var(--line)",
                  }}
                >
                  <span>{new Date(s.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="mono" style={{ color: severityColor(s.macroScore), fontWeight: 700 }}>
                    {s.macroScore}
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeDrawer === "settings" && (
            <div style={{ fontSize: 11.5, color: "var(--dim)", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{t.settings.aiSectionTitle}</span>
                <span className="mono" style={{ color: "var(--txt)" }}>
                  {settings.provider} · {settings.model}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{t.snapshots.retentionTitle}</span>
                <span className="mono">{settings.maxRetentionDays} {t.snapshots.daysUnit}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{t.detail.osLabel}</span>
                <span className="mono">{telemetry.capabilities.os} / {telemetry.capabilities.arch}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subtle Brand Corner */}
      <div style={{ padding: "5px 14px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <SentinelLogo size={13} /> {t.appName}
        </span>
        <span className="mono">{telemetry.capabilities.os} · {telemetry.capabilities.arch}</span>
      </div>
    </section>
  );
};
