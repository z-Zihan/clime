import React, { useEffect, useRef } from "react";
import { api } from "../api/bridge";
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
 * - Tight, compact 360x312px layout with zero blank outer rim and pinned Top 3 consumers.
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
  const frameRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!nativeMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void api.hidePopover();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nativeMode]);

  useEffect(() => {
    if (!nativeMode || !frameRef.current) return;
    let lastHeight = 0;
    let rafId = 0;
    const syncHeight = () => {
      const el = frameRef.current;
      if (!el) return;
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 120 && Math.abs(h - lastHeight) >= 1) {
        lastHeight = h;
        void api.resizePopover(h);
      }
    };
    syncHeight();
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncHeight);
    });
    ro.observe(frameRef.current);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [nativeMode, telemetry.apps.length, lang]);

  const cadenceLabel =
    settings.autoSnapshotMinutes >= 60
      ? `${settings.autoSnapshotMinutes / 60}${t.snapshots.hour}`
      : `${settings.autoSnapshotMinutes}${t.snapshots.minutes}`;

  return (
    <section
      ref={frameRef}
      className="popover-frame"
      style={
        nativeMode
          ? undefined
          : { maxWidth: 360, margin: "0 auto", borderRadius: 16, boxShadow: "var(--shadow-win)" }
      }
      data-testid="minimal-popover"
    >
      {/* Top Macro Pressure Strip */}
      <div style={{ padding: "11px 14px 9px", borderBottom: "1px solid var(--line)" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 6,
            marginBottom: 7,
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
            <span className="mono" style={{ fontSize: 26, fontWeight: 820, lineHeight: 1, color: scCol }}>
              {telemetry.macroScore}
            </span>
            <span style={{ fontSize: 11.5, color: "var(--dim)" }}>
              {t.minimal.scoreLabel} · {t.minimal.headroom}{" "}
              <b className="mono" style={{ color: "var(--txt)" }}>
                {telemetry.headroomPct}%
              </b>
            </span>
          </div>

          <div className="mono" style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, color: "var(--dim)" }}>
            <span className="ico" style={{ gap: 2.5, color: scCol }}>
              <IconThermo size={11} />
              {telemetry.tempC !== null ? `${Math.round(telemetry.tempC)}°C` : telemetry.thermalState}
            </span>
            <span className="ico" style={{ gap: 2.5 }}>
              <IconMemory size={11} />
              {formatBytes(telemetry.swapUsedBytes, 1)}
            </span>
            <span className="ico" style={{ gap: 2.5 }}>
              <IconBolt size={11} />
              {telemetry.wattsEst}W
            </span>
          </div>
        </div>

        {/* Single Resource Allocation Bar */}
        <div className="stacked-track" style={{ height: 5, marginBottom: 6 }}>
          {telemetry.allocations.map((seg, i) => (
            <div
              key={`${seg.name}-${i}`}
              style={{ width: `${seg.pct}%`, background: seg.color, height: "100%" }}
              title={`${seg.name} ${seg.pct}%`}
            />
          ))}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11, color: "var(--dim)" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {lang === "zh-CN" ? telemetry.summaryZh : telemetry.summaryEn}
          </span>
          <span className="mono" style={{ fontSize: 10, color: "var(--muted)", flexShrink: 0 }}>
            {t.minimal.autoSnapHint} · {cadenceLabel}
          </span>
        </div>
      </div>

      {/* Pinned Read-Only Top 3 Consumers */}
      <div style={{ padding: "8px 11px 9px", flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted)", fontWeight: 600 }}>
          <span>{t.minimal.top3Title}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3.5, fontWeight: 500 }}>
            <IconEye size={10.5} /> {t.minimal.readonlyBadge}
          </span>
        </div>

        {top3.map((app, idx) => {
          const col = severityColor(app.score);
          return (
            <div
              key={app.id}
              className="ro-app-card"
              onClick={() => onOpenDetail("macro", app.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && onOpenDetail("macro", app.id)}
              data-testid={`minimal-top-app-${idx}`}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 3,
                  height: 24,
                  borderRadius: 99,
                  background: col,
                  flexShrink: 0,
                }}
              />
              <div style={{ position: "relative", flexShrink: 0 }}>
                <AppKindIcon kind={app.iconKind} size={28} />
                <span
                  className="mono"
                  style={{
                    position: "absolute",
                    left: -4,
                    top: -4,
                    width: 14,
                    height: 14,
                    borderRadius: 4,
                    background: "var(--panel)",
                    border: "1px solid var(--line-hi)",
                    fontSize: 9,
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
                <div style={{ fontSize: 12.5, fontWeight: 640, color: "var(--txt)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {app.name}
                </div>
                <div className="mono" style={{ fontSize: 10.5, color: "var(--dim)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  CPU {Math.round(app.cpuPct)}% · {formatBytes(app.memoryBytes, 1)} · {formatDuration(app.runTimeSecs, lang)}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                <span className="mono" style={{ fontSize: 14, fontWeight: 780, color: col, minWidth: 20, textAlign: "right" }}>
                  {app.score}
                </span>
                <span style={{ color: "var(--muted)", display: "inline-flex" }}>
                  <IconChevronRight size={12} />
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Clean Native Footer Actions (All open the full 1180x800 Detail Cockpit window!) */}
      <div
        style={{
          padding: "6px 8px",
          background: "var(--surface-inset)",
          borderTop: "1px solid var(--line)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "nowrap", overflow: "hidden" }}>
          <button
            className="win-tab"
            style={{ fontSize: 11, padding: "4px 6px", color: "var(--accent-ai)" }}
            onClick={() => onOpenDetail("ai", null)}
            data-testid="minimal-open-ai-btn"
          >
            <IconSpark size={11.5} /> {t.minimal.aiDiag}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11, padding: "4px 6px" }}
            onClick={() => onOpenDetail("snapshots", null)}
            data-testid="minimal-open-snapshots-btn"
          >
            <IconClock size={11.5} /> {t.minimal.autoSnap}
          </button>
          <button
            className="win-tab"
            style={{ fontSize: 11, padding: "4px 6px" }}
            onClick={() => onOpenDetail("macro", null)}
            data-testid="minimal-open-detail-btn"
          >
            <IconLayers size={11.5} /> {t.minimal.openDetail}
          </button>
          <button
            className="win-tab"
            style={{ padding: "4px 5px" }}
            onClick={() => onOpenDetail("settings", null)}
            title={t.minimal.settings}
            data-testid="minimal-open-settings-btn"
          >
            <IconSliders size={12} />
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
          <button
            className="win-tab"
            style={{ padding: "4px 5px", fontSize: 10.5 }}
            onClick={() => onChangeLang(lang === "zh-CN" ? "en-US" : "zh-CN")}
            title="Switch language / 切换语言"
            data-testid="minimal-lang-toggle"
          >
            {lang === "zh-CN" ? "EN" : "中文"}
          </button>
          <button
            className="win-tab"
            style={{ padding: "4px 5px" }}
            onClick={() => onToggleTheme(resolvedTheme === "dark" ? "light" : "dark")}
            title={resolvedTheme === "dark" ? t.theme.switchToLight : t.theme.switchToDark}
            data-testid="minimal-theme-toggle"
          >
            {resolvedTheme === "dark" ? <IconSun size={12} /> : <IconMoon size={12} />}
          </button>
        </div>
      </div>
    </section>
  );
};
