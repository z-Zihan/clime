import React, { useState } from "react";
import type { ResourceSnapshot, SnapshotDiff, SnapshotStats } from "../types/telemetry";
import { formatBytes } from "../api/bridge";
import { useI18n } from "../i18n";
import { IconClock, IconSpark, IconTrash } from "./Icons";

interface SnapshotTimelineProps {
  snapshots: ResourceSnapshot[];
  stats: SnapshotStats;
  diff: SnapshotDiff | null;
  autoSnapshotMinutes: number;
  maxRetentionDays: number;
  onChangeFrequency: (minutes: number) => void;
  onChangeRetentionDays: (days: number) => void;
  onCompare: (baseId: string, targetId: string) => void;
  onCleanupOlderThan: (days: number) => void;
  onClearAll: () => void;
  onSendDiffToAi: (baseId: string, targetId: string) => void;
}

const FREQ_OPTIONS = [
  { mins: 5, label: "5m" },
  { mins: 15, label: "15m" },
  { mins: 30, label: "30m" },
  { mins: 60, label: "1h" },
];

const RETENTION_OPTIONS = [3, 7, 15, 30];

export const SnapshotTimeline: React.FC<SnapshotTimelineProps> = ({
  snapshots,
  stats,
  diff,
  autoSnapshotMinutes,
  maxRetentionDays,
  onChangeFrequency,
  onChangeRetentionDays,
  onCompare,
  onCleanupOlderThan,
  onClearAll,
  onSendDiffToAi,
}) => {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string>(snapshots[0]?.id ?? "");
  const [baseId, setBaseId] = useState<string>(
    snapshots.length > 1 ? snapshots[snapshots.length - 1].id : snapshots[0]?.id ?? ""
  );
  const [confirmClear, setConfirmClear] = useState(false);

  const selected = snapshots.find((s) => s.id === selectedId) ?? snapshots[0];
  const base = snapshots.find((s) => s.id === baseId) ?? snapshots[snapshots.length - 1];

  const triggerLabel = (kind: ResourceSnapshot["triggerKind"]) => {
    switch (kind) {
      case "spike_thermal":
        return { text: t.snapshots.triggerSpikeThermal, cls: "tag-hot" };
      case "spike_marathon":
        return { text: t.snapshots.triggerSpikeMarathon, cls: "tag-hot" };
      case "baseline":
        return { text: t.snapshots.triggerBaseline, cls: "tag-ok" };
      default:
        return { text: t.snapshots.triggerScheduled, cls: "tag-mem" };
    }
  };

  const handleSelect = (id: string) => {
    setSelectedId(id);
    if (baseId && id !== baseId) {
      onCompare(baseId, id);
    }
  };

  const handleSetBase = (id: string) => {
    setBaseId(id);
    if (selected && selected.id !== id) {
      onCompare(id, selected.id);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Automatic Schedule + Retention + Explicit Cleanup Toolbar (Zero manual capture!) */}
      <div
        className="surface-card"
        style={{
          padding: "13px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <strong style={{ fontSize: 13.5, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <IconClock size={13} /> {t.snapshots.title}
          </strong>
          <span style={{ fontSize: 11.5, color: "var(--dim)" }}>{t.snapshots.desc}</span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {/* Capture Frequency */}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t.snapshots.freqLabel}</span>
            <div className="seg">
              {FREQ_OPTIONS.map((opt) => (
                <button
                  key={opt.mins}
                  className={`seg-btn ${autoSnapshotMinutes === opt.mins ? "active" : ""}`}
                  onClick={() => onChangeFrequency(opt.mins)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Max Auto-Retention Duration */}
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{t.snapshots.retentionTitle}</span>
            <div className="seg">
              {RETENTION_OPTIONS.map((d) => (
                <button
                  key={d}
                  className={`seg-btn ${maxRetentionDays === d ? "active" : ""}`}
                  onClick={() => onChangeRetentionDays(d)}
                  data-testid={`retention-days-${d}`}
                >
                  {d}{t.snapshots.daysUnit}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Storage Stats + Explicit Cleanup Buttons (Clean > 7 Days & Clear All) */}
      <div
        className="surface-card"
        style={{
          padding: "11px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div className="mono" style={{ fontSize: 12, color: "var(--dim)" }}>
          {t.snapshots.storageStats}: <b style={{ color: "var(--txt)" }}>{stats.totalCount}</b> {t.snapshots.countUnit} ·{" "}
          <b style={{ color: "var(--txt)" }}>{formatBytes(stats.totalBytes, 1)}</b>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            className="btn sm"
            onClick={() => onCleanupOlderThan(7)}
            disabled={stats.totalCount === 0}
            data-testid="cleanup-7d-btn"
          >
            <IconTrash size={12} /> {t.snapshots.clean7d}
          </button>

          {!confirmClear ? (
            <button
              className="btn danger sm"
              onClick={() => setConfirmClear(true)}
              disabled={stats.totalCount === 0}
              data-testid="clear-all-btn"
            >
              <IconTrash size={12} /> {t.snapshots.clearAll}
            </button>
          ) : (
            <div style={{ display: "inline-flex", gap: 6 }}>
              <button
                className="btn hot sm"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                data-testid="confirm-clear-all-btn"
              >
                {t.snapshots.confirmClearAll} ({stats.totalCount})
              </button>
              <button className="btn sm" onClick={() => setConfirmClear(false)}>
                {t.snapshots.cancel}
              </button>
            </div>
          )}
        </div>
      </div>

      {snapshots.length === 0 ? (
        <div className="surface-card" style={{ textAlign: "center", padding: 32, color: "var(--muted)", fontSize: 13 }}>
          {t.snapshots.empty}
        </div>
      ) : (
        <div className="snap-split">
          {/* LEFT: Vertical Snapshot List */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t.snapshots.diffTip}</div>
            {snapshots.map((s) => {
              const isSel = selected && s.id === selected.id;
              const isBase = base && s.id === base.id;
              const badge = triggerLabel(s.triggerKind);
              return (
                <div
                  key={s.id}
                  className={`snap-item ${isSel ? "active" : isBase ? "diff-base" : ""}`}
                  onClick={() => handleSelect(s.id)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSetBase(s.id);
                        }}
                        title={t.snapshots.baseTag}
                        style={{
                          width: 15,
                          height: 15,
                          borderRadius: 4,
                          border: "1px solid var(--line-hi)",
                          background: isBase ? "#6366f1" : "transparent",
                          color: "#fff",
                          fontSize: 10,
                          display: "inline-grid",
                          placeItems: "center",
                        }}
                      >
                        {isBase ? "✓" : ""}
                      </span>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                        {new Date(s.createdAtMs).toLocaleString([], {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span className={`tag ${badge.cls}`}>{badge.text}</span>
                    </div>
                    <span className="mono" style={{ fontSize: 12.5, fontWeight: 760, color: "var(--txt)" }}>
                      {s.macroScore}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
                    CPU {Math.round(s.cpuTotalPct)}% · MEM {s.memoryPressurePct}% · Swap {formatBytes(s.swapUsedBytes, 1)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT: Dual-Snapshot Diff Panel */}
          <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {selected && base && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#6366f1" }}>{t.snapshots.diffHeader}</div>
                    <div style={{ fontSize: 15.5, fontWeight: 730, marginTop: 2 }}>
                      {new Date(base.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} →{" "}
                      {new Date(selected.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </div>
                  <button
                    className="btn ai sm"
                    onClick={() => onSendDiffToAi(base.id, selected.id)}
                  >
                    <IconSpark size={12} /> {t.snapshots.askAiDiff}
                  </button>
                </div>

                <div className="kpi-4 mono">
                  <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }}>
                    <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{t.snapshots.scoreDelta}</div>
                    <div style={{ fontSize: 18, fontWeight: 760, marginTop: 3 }}>
                      {diff ? `${diff.scoreDelta >= 0 ? "+" : ""}${diff.scoreDelta}` : selected.macroScore - base.macroScore}
                    </div>
                  </div>
                  <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }}>
                    <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{t.snapshots.tempDelta}</div>
                    <div style={{ fontSize: 15, fontWeight: 740, marginTop: 3 }}>
                      {base.tempC !== null ? `${Math.round(base.tempC)}°C` : "--"} →{" "}
                      {selected.tempC !== null ? `${Math.round(selected.tempC)}°C` : "--"}
                    </div>
                  </div>
                  <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }}>
                    <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{t.snapshots.swapDelta}</div>
                    <div style={{ fontSize: 14, fontWeight: 740, marginTop: 3 }}>
                      {formatBytes(base.swapUsedBytes, 1)} → {formatBytes(selected.swapUsedBytes, 1)}
                    </div>
                  </div>
                  <div style={{ background: "var(--surface-inset)", border: "1px solid var(--line)", borderRadius: 10, padding: 10 }}>
                    <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{t.snapshots.memDelta}</div>
                    <div style={{ fontSize: 16, fontWeight: 740, marginTop: 3 }}>
                      {diff ? `${diff.memPressureDelta >= 0 ? "+" : ""}${diff.memPressureDelta}%` : `${selected.memoryPressurePct}%`}
                    </div>
                  </div>
                </div>

                {diff && (diff.newHogs.length > 0 || diff.surgedApps.length > 0) && (
                  <div
                    style={{
                      background: "var(--surface-inset)",
                      border: "1px solid var(--line)",
                      borderRadius: 11,
                      padding: "11px 13px",
                      fontSize: 12,
                      lineHeight: 1.6,
                      color: "var(--dim)",
                    }}
                  >
                    {diff.newHogs.length > 0 && (
                      <div>
                        <strong style={{ color: "var(--txt)" }}>+ New Hogs:</strong> {diff.newHogs.join(", ")}
                      </div>
                    )}
                    {diff.surgedApps.length > 0 && (
                      <div>
                        <strong style={{ color: "var(--txt)" }}>↑ Surged:</strong> {diff.surgedApps.join(", ")}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
