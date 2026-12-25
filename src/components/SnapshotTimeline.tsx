import React, { useState } from "react";
import { Button, Card, Col, Empty, Popconfirm, Row, Segmented, Space, Statistic, Tag } from "antd";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Flame,
  History,
  Minus,
  Sparkles,
  Thermometer,
  Trash2,
} from "lucide-react";
import type { ResourceSnapshot, SnapshotDiff, SnapshotStats } from "../types/telemetry";
import { formatBytes } from "../api/bridge";
import { useI18n } from "../i18n";
import { severityColor } from "./GaugeRing";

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
  onRecordUiAction?: (action: string, detail?: string) => void;
}

const FREQ_OPTIONS = [5, 15, 30, 60];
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
  onRecordUiAction,
}) => {
  const { t, lang } = useI18n();
  const isZh = lang === "zh-CN";
  const [selectedId, setSelectedId] = useState<string>(snapshots[0]?.id ?? "");
  const [baseId, setBaseId] = useState<string>(
    snapshots.length > 1 ? snapshots[snapshots.length - 1].id : snapshots[0]?.id ?? ""
  );

  const selected = snapshots.find((s) => s.id === selectedId) ?? snapshots[0];
  const base = snapshots.find((s) => s.id === baseId) ?? snapshots[snapshots.length - 1];

  const triggerMeta = (kind: ResourceSnapshot["triggerKind"]) => {
    switch (kind) {
      case "spike_thermal":
        return { text: t.snapshots.triggerSpikeThermal, color: "volcano" };
      case "spike_marathon":
        return { text: t.snapshots.triggerSpikeMarathon, color: "orange" };
      case "baseline":
        return { text: t.snapshots.triggerBaseline, color: "green" };
      default:
        return { text: t.snapshots.triggerScheduled, color: "purple" };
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

  const renderDeltaIcon = (val: number) => {
    if (val > 0) return <ArrowUpRight size={15} color="#ef4444" />;
    if (val < 0) return <ArrowDownRight size={15} color="#16a34a" />;
    return <Minus size={14} color="var(--muted)" />;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Automatic Capture & Retention Controls */}
      <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div>
            <Space size={6}>
              <History size={15} color="#6366f1" />
              <strong style={{ fontSize: 14 }}>{t.snapshots.title}</strong>
            </Space>
            <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 2 }}>{t.snapshots.desc}</div>
          </div>

          <Space size={14} wrap>
            <Space size={6}>
              <span style={{ fontSize: 12, color: "var(--dim)" }}>{t.snapshots.freqLabel}</span>
              <Segmented
                size="small"
                value={autoSnapshotMinutes}
                onChange={(v) => onChangeFrequency(Number(v))}
                options={FREQ_OPTIONS.map((m) => ({
                  value: m,
                  label: m >= 60 ? `1${t.snapshots.hour}` : `${m}${t.snapshots.minutes}`,
                }))}
              />
            </Space>

            <Space size={6}>
              <span style={{ fontSize: 12, color: "var(--dim)" }}>{t.snapshots.retentionTitle}</span>
              <Segmented
                size="small"
                value={maxRetentionDays}
                onChange={(v) => onChangeRetentionDays(Number(v))}
                options={RETENTION_OPTIONS.map((d) => ({
                  value: d,
                  label: `${d}${t.snapshots.daysUnit}`,
                }))}
              />
            </Space>
          </Space>
        </div>
      </Card>

      {/* Storage Stats & Cleanup Toolbar */}
      <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div className="mono" style={{ fontSize: 12, color: "var(--dim)" }}>
            {t.snapshots.storageStats}: <b style={{ color: "var(--txt)" }}>{stats.totalCount}</b> {t.snapshots.countUnit} ·{" "}
            <b style={{ color: "var(--txt)" }}>{formatBytes(stats.totalBytes, 1)}</b>
          </div>

          <Space size={8}>
            <Button
              size="small"
              icon={<Trash2 size={12} />}
              onClick={() => onCleanupOlderThan(7)}
              disabled={stats.totalCount === 0}
              data-testid="cleanup-7d-btn"
            >
              {t.snapshots.clean7d}
            </Button>

            <Popconfirm
              title={isZh ? `确认清空全部 ${stats.totalCount} 条快照？` : `Clear all ${stats.totalCount} snapshots?`}
              okText={t.snapshots.confirmClearAll}
              cancelText={t.snapshots.cancel}
              okButtonProps={{ danger: true }}
              onConfirm={() => onClearAll()}
              disabled={stats.totalCount === 0}
            >
              <Button
                size="small"
                danger
                icon={<Trash2 size={12} />}
                disabled={stats.totalCount === 0}
                data-testid="clear-all-btn"
              >
                {t.snapshots.clearAll}
              </Button>
            </Popconfirm>
          </Space>
        </div>
      </Card>

      {snapshots.length === 0 ? (
        <Card style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
          <Empty description={t.snapshots.empty} />
        </Card>
      ) : (
        <div className="snap-split">
          {/* LEFT: Vertical Snapshot List */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 580, overflowY: "auto", paddingRight: 2 }}>
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t.snapshots.diffTip}</div>
            {snapshots.map((s) => {
              const isSel = selected && s.id === selected.id;
              const isBase = base && s.id === base.id;
              const badge = triggerMeta(s.triggerKind);
              const sc = severityColor(s.macroScore);
              return (
                <div
                  key={s.id}
                  className={`snap-item ${isSel ? "active" : isBase ? "diff-base" : ""}`}
                  onClick={() => handleSelect(s.id)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                    <Space size={7}>
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSetBase(s.id);
                        }}
                        title={t.snapshots.baseTag}
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 5,
                          border: "1px solid var(--line-hi)",
                          background: isBase ? "#6366f1" : "transparent",
                          color: "#fff",
                          fontSize: 10,
                          display: "inline-grid",
                          placeItems: "center",
                          cursor: "pointer",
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
                      <Tag color={badge.color} style={{ marginInlineEnd: 0, fontSize: 10 }}>
                        {badge.text}
                      </Tag>
                    </Space>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 800, color: sc }}>
                      {s.macroScore}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
                    CPU {Math.round(s.cpuTotalPct)}% · MEM {s.memoryPressurePct}% · Swap{" "}
                    {formatBytes(s.swapUsedBytes, 1)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT: Dual-Snapshot Diff Panel */}
          {selected && base && (
            <Card
              style={{ background: "var(--surface)", borderColor: "var(--line)" }}
              styles={{ body: { display: "flex", flexDirection: "column", gap: 14 } }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--accent-ai)" }}>
                    {t.snapshots.diffHeader}
                  </div>
                  <div className="mono" style={{ fontSize: 16, fontWeight: 730, marginTop: 2 }}>
                    {new Date(base.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} →{" "}
                    {new Date(selected.createdAtMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
                <Button
                  type="primary"
                  size="small"
                  icon={<Sparkles size={13} />}
                  onClick={() => onSendDiffToAi(base.id, selected.id)}
                >
                  {t.snapshots.askAiDiff}
                </Button>
              </div>

              <Row gutter={[10, 10]}>
                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={5}><Flame size={12} /> {t.snapshots.scoreDelta}</Space>}
                      value={diff ? diff.scoreDelta : selected.macroScore - base.macroScore}
                      prefix={renderDeltaIcon(diff ? diff.scoreDelta : selected.macroScore - base.macroScore)}
                      styles={{ content: { fontSize: 20, fontFamily: "var(--font-mono)" } }}
                    />
                  </Card>
                </Col>
                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={5}><Thermometer size={12} /> {t.snapshots.memDelta}</Space>}
                      value={diff ? diff.memPressureDelta : selected.memoryPressurePct - base.memoryPressurePct}
                      suffix="%"
                      prefix={renderDeltaIcon(diff ? diff.memPressureDelta : 0)}
                      styles={{ content: { fontSize: 20, fontFamily: "var(--font-mono)" } }}
                    />
                  </Card>
                </Col>
                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={5}><Clock size={12} /> {t.snapshots.swapDelta}</Space>}
                      value={`${formatBytes(base.swapUsedBytes, 1)} → ${formatBytes(selected.swapUsedBytes, 1)}`}
                      styles={{ content: { fontSize: 14, fontFamily: "var(--font-mono)" } }}
                    />
                  </Card>
                </Col>
                <Col xs={12} md={6}>
                  <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
                    <Statistic
                      title={<Space size={5}><Thermometer size={12} /> {t.snapshots.tempDelta}</Space>}
                      value={`${selected.cpuTotalPct - base.cpuTotalPct >= 0 ? "+" : ""}${Math.round(selected.cpuTotalPct - base.cpuTotalPct)}% CPU`}
                      styles={{ content: { fontSize: 15, fontFamily: "var(--font-mono)" } }}
                    />
                  </Card>
                </Col>
              </Row>

              {diff && (diff.newHogs.length > 0 || diff.surgedApps.length > 0 || diff.cooledApps.length > 0) && (
                <div
                  style={{
                    background: "var(--surface-inset)",
                    border: "1px solid var(--line)",
                    borderRadius: 11,
                    padding: "12px 14px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    fontSize: 12.5,
                  }}
                >
                  {diff.newHogs.length > 0 && (
                    <div>
                      <Tag color="volcano">{isZh ? "新增高耗" : "New Hogs"}</Tag>
                      <span style={{ color: "var(--txt)" }}>{diff.newHogs.join(" · ")}</span>
                    </div>
                  )}
                  {diff.surgedApps.length > 0 && (
                    <div>
                      <Tag color="orange">{isZh ? "负载飙升" : "Surged"}</Tag>
                      <span style={{ color: "var(--txt)" }}>{diff.surgedApps.join(" · ")}</span>
                    </div>
                  )}
                  {diff.cooledApps.length > 0 && (
                    <div>
                      <Tag color="green">{isZh ? "负载回落" : "Cooled"}</Tag>
                      <span style={{ color: "var(--dim)" }}>{diff.cooledApps.join(" · ")}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Compare Top 5 Apps inside Target Snapshot */}
              {selected.topApps.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 660, color: "var(--dim)", marginBottom: 8 }}>
                    {isZh ? "目标快照 Top 5 占用明细" : "Target Snapshot Top 5 Consumers"}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {selected.topApps.slice(0, 5).map((a) => (
                      <div
                        key={a.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "8px 10px",
                          borderRadius: 9,
                          background: "var(--surface-inset)",
                          border: "1px solid var(--line)",
                          fontSize: 12,
                        }}
                      >
                        <span style={{ fontWeight: 620 }}>{a.name}</span>
                        <span className="mono" style={{ color: "var(--dim)", display: "flex", gap: 12 }}>
                          <span>CPU {Math.round(a.cpuPct)}%</span>
                          <span>{formatBytes(a.memoryBytes, 1)}</span>
                          <b style={{ color: severityColor(a.score) }}>{a.score}</b>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
