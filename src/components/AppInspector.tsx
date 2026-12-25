import React, { useMemo, useState } from "react";
import { Button, Card, Empty, Input, Popconfirm, Segmented, Space, Statistic, Table, Tag, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  Activity,
  Cpu,
  FolderOpen,
  HardDrive,
  Layers,
  MemoryStick,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  XCircle,
} from "lucide-react";
import type { AppFamily, AppSettings, ChildProcessInfo, MacroTelemetry } from "../types/telemetry";
import { api, formatBytes, formatDuration } from "../api/bridge";
import { useI18n } from "../i18n";
import { severityColor, TrendSparkline } from "./GaugeRing";
import { AppKindIcon } from "./Icons";

interface AppInspectorProps {
  telemetry: MacroTelemetry;
  settings: AppSettings;
  selectedAppId: string;
  onSelectApp: (appId: string) => void;
  onPauseFamily: (familyId: string) => Promise<void>;
  onResumeFamily: (familyId: string) => Promise<void>;
  onTerminatePid: (pid: number) => Promise<void>;
  onAskAiAboutApp: (familyId: string) => void;
  onRecordUiAction?: (action: string, detail?: string) => void;
}

type SortKey = "score" | "cpu" | "memory";

/**
 * Unified Ant Design Master-Detail App Explorer:
 * - Real searchable & sortable app family list
 * - Real reveal-in-Finder/Explorer, honest Popconfirm pause/resume & single-PID terminate
 * - Root & OS daemons are automatically protected (zero fake restart buttons or EPERM dead buttons)
 */
export const AppInspector: React.FC<AppInspectorProps> = ({
  telemetry,
  settings,
  selectedAppId,
  onSelectApp,
  onPauseFamily,
  onResumeFamily,
  onTerminatePid,
  onAskAiAboutApp,
  onRecordUiAction,
}) => {
  const { t, lang } = useI18n();
  const isZh = lang === "zh-CN";
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("score");

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? telemetry.apps.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.id.toLowerCase().includes(q) ||
            a.children.some((c) => String(c.pid).includes(q) || c.cmd.toLowerCase().includes(q))
        )
      : [...telemetry.apps];

    list.sort((a, b) => {
      if (sortBy === "cpu") return b.cpuPct - a.cpuPct;
      if (sortBy === "memory") return b.memoryBytes - a.memoryBytes;
      return b.score - a.score || b.memoryBytes - a.memoryBytes;
    });
    return list;
  }, [telemetry.apps, query, sortBy]);

  const selected: AppFamily | undefined =
    telemetry.apps.find((a) => a.id === selectedAppId) ?? filteredApps[0] ?? telemetry.apps[0];

  const columns: ColumnsType<ChildProcessInfo> = useMemo(
    () => [
      {
        title: "PID",
        dataIndex: "pid",
        key: "pid",
        width: 78,
        render: (pid: number) => (
          <span className="mono" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
            {pid}
          </span>
        ),
      },
      {
        title: isZh ? "进程角色与命令行" : "Role & Command",
        key: "cmd",
        ellipsis: true,
        render: (_, row) => (
          <Tooltip title={<span className="mono">{row.cmd}</span>} placement="topLeft">
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12.5, fontWeight: 640, color: "var(--txt)" }}>
                  {row.role}
                </span>
                {row.isHot && (
                  <Tag
                    color="volcano"
                    style={{ marginInlineEnd: 0, fontSize: 10.5, lineHeight: "16px", padding: "0 6px" }}
                  >
                    {t.detail.hotFocus}
                  </Tag>
                )}
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  color: "var(--muted)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  marginTop: 2,
                }}
              >
                {row.cmd}
              </div>
            </div>
          </Tooltip>
        ),
      },
      {
        title: "CPU",
        dataIndex: "cpuPct",
        key: "cpu",
        width: 78,
        align: "right",
        render: (v: number) => <span className="mono">{Math.round(v)}%</span>,
      },
      {
        title: isZh ? "内存" : "RAM",
        dataIndex: "memoryBytes",
        key: "mem",
        width: 92,
        align: "right",
        render: (v: number) => <span className="mono">{formatBytes(v, 1)}</span>,
      },
      {
        title: isZh ? "运行" : "Uptime",
        dataIndex: "runTimeSecs",
        key: "uptime",
        width: 82,
        align: "right",
        render: (v: number) => <span className="mono">{formatDuration(v, lang)}</span>,
      },
      {
        title: isZh ? "操作" : "Action",
        key: "act",
        width: 108,
        align: "right",
        render: (_, row) =>
          row.isProtected ? (
            <Tag icon={<ShieldCheck size={11} />} color="success" style={{ marginInlineEnd: 0 }}>
              {t.detail.protectedBadge}
            </Tag>
          ) : (
            <Popconfirm
              title={isZh ? `确认结束进程 PID ${row.pid}？` : `Terminate PID ${row.pid}?`}
              description={
                isZh
                  ? "会向该子进程发送优雅退出信号（SIGTERM），不影响同组其他进程。"
                  : "Sends a graceful termination signal to this single PID only."
              }
              okText={isZh ? "确认结束" : "Terminate"}
              cancelText={t.snapshots.cancel}
              okButtonProps={{ danger: true }}
              onConfirm={() => onTerminatePid(row.pid)}
            >
              <Button
                size="small"
                danger
                icon={<XCircle size={12} />}
                data-testid={`kill-pid-${row.pid}`}
              >
                {selected && selected.children.length > 1 ? t.detail.killSingle : t.detail.killProc}
              </Button>
            </Popconfirm>
          ),
      },
    ],
    [isZh, lang, onTerminatePid, selected, t.detail, t.snapshots.cancel]
  );

  const col = selected ? severityColor(selected.score) : "var(--ok)";
  const supportsPause = telemetry.capabilities.supportsPauseSignal;

  return (
    <div className="explorer-grid">
      {/* LEFT: Searchable & Sortable App Families List */}
      <Card
        size="small"
        style={{ background: "var(--surface)", borderColor: "var(--line)" }}
        styles={{ body: { padding: 12, display: "flex", flexDirection: "column", gap: 10 } }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Space size={6}>
            <Layers size={14} color="#6366f1" />
            <strong style={{ fontSize: 13 }}>{isZh ? "全部应用家族" : "App Families"}</strong>
          </Space>
          <Tag style={{ marginInlineEnd: 0 }}>
            <span className="mono">
              {filteredApps.length} / {telemetry.apps.length}
            </span>
          </Tag>
        </div>

        <Input
          size="small"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          prefix={<Search size={13} color="var(--muted)" />}
          placeholder={isZh ? "搜索应用名或 PID..." : "Filter by app name or PID..."}
          data-testid="app-search-input"
        />

        <Segmented
          block
          size="small"
          value={sortBy}
          onChange={(v) => setSortBy(v as SortKey)}
          options={[
            { label: isZh ? "综合压力" : "Score", value: "score" },
            { label: "CPU", value: "cpu" },
            { label: isZh ? "内存" : "RAM", value: "memory" },
          ]}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 540, overflowY: "auto", paddingRight: 2 }}>
          {filteredApps.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isZh ? "无匹配应用" : "No matching apps"} />
          ) : (
            filteredApps.map((app, idx) => {
              const isSel = selected?.id === app.id;
              const appCol = severityColor(app.score);
              return (
                <div
                  key={app.id}
                  className={`app-pick ${isSel ? "selected" : ""}`}
                  style={{
                    borderLeft: "none",
                    padding: "9px 10px",
                    opacity: app.isPaused ? 0.65 : 1,
                  }}
                  onClick={() => {
                    onRecordUiAction?.("select_app_family", app.name);
                    onSelectApp(app.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === "Enter" && onSelectApp(app.id)}
                  data-testid={`detail-app-item-${app.id}`}
                >
                  <div style={{ position: "relative", flexShrink: 0 }}>
                    <AppKindIcon kind={app.iconKind} size={30} />
                    {idx < 3 && !query && (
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
                      <span
                        className="mono"
                        style={{
                          fontSize: 12.5,
                          fontWeight: 760,
                          color: app.isPaused ? "var(--muted)" : appCol,
                          flexShrink: 0,
                        }}
                      >
                        {app.isPaused ? t.detail.pausedBadge : app.score}
                      </span>
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        color: "var(--muted)",
                        marginTop: 2,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      CPU {Math.round(app.cpuPct)}% · {formatBytes(app.memoryBytes, 1)} ·{" "}
                      {formatDuration(app.runTimeSecs, lang)}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* RIGHT: Deep Application Inspector */}
      {selected && (
        <Card
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          styles={{ body: { display: "flex", flexDirection: "column", gap: 16 } }}
        >
          {/* App Header + Honest Safe Actions */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
              <AppKindIcon kind={selected.iconKind} size={44} />
              <div style={{ minWidth: 0 }}>
                <Space size={8} wrap>
                  <span style={{ fontSize: 16.5, fontWeight: 740 }} data-testid="inspector-app-name">
                    {selected.name}
                  </span>
                  <Tag color={selected.isPaused ? "default" : selected.score >= 70 ? "volcano" : selected.score >= 45 ? "orange" : "green"}>
                    <span className="mono">
                      {selected.isPaused ? t.detail.pausedBadge : `${t.detail.pressureBadge} ${selected.score}`}
                    </span>
                  </Tag>
                  {selected.isProtected && (
                    <Tag icon={<ShieldCheck size={11} />} color="success">
                      {t.detail.protectedBadge}
                    </Tag>
                  )}
                </Space>
                <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 3 }}>
                  {selected.subtitle} · {selected.processCount} PIDs
                  {selected.exePath ? ` · ${selected.exePath}` : ""}
                </div>
              </div>
            </div>

            <Space size={8} wrap>
              <Button
                type="primary"
                icon={<Sparkles size={13} />}
                onClick={() => {
                  onRecordUiAction?.("click_ask_ai_about_app", selected.name);
                  onAskAiAboutApp(selected.id);
                }}
              >
                {t.detail.askAiApp}
              </Button>

              {selected.exePath && (
                <Button
                  icon={<FolderOpen size={13} />}
                  onClick={async () => {
                    onRecordUiAction?.("click_reveal_app_path", selected.exePath ?? "");
                    await api.revealAppPath(selected.exePath!);
                  }}
                >
                  {isZh ? "定位位置" : "Reveal"}
                </Button>
              )}

              {!selected.isProtected && supportsPause && selected.canPause && (
                <Popconfirm
                  title={
                    selected.isPaused
                      ? isZh
                        ? `恢复运行「${selected.name}」？`
                        : `Resume "${selected.name}"?`
                      : isZh
                        ? `温和暂停「${selected.name}」？`
                        : `Gently pause "${selected.name}"?`
                  }
                  description={
                    selected.isPaused
                      ? isZh
                        ? "发送 SIGCONT 从原断点无缝恢复计算。"
                        : "Sends SIGCONT to resume execution."
                      : isZh
                        ? "发送 SIGSTOP 挂起调度并保留内存与断点进度，随时可一键恢复。"
                        : "Sends SIGSTOP to freeze CPU usage while keeping memory and progress intact."
                  }
                  okText={selected.isPaused ? t.detail.resume : t.detail.gentlePause}
                  cancelText={t.snapshots.cancel}
                  onConfirm={() =>
                    selected.isPaused ? onResumeFamily(selected.id) : onPauseFamily(selected.id)
                  }
                >
                  <Button
                    danger={!selected.isPaused}
                    icon={selected.isPaused ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                  >
                    {selected.isPaused ? t.detail.resume : t.detail.gentlePause}
                  </Button>
                </Popconfirm>
              )}
            </Space>
          </div>

          {/* 4 Real Metric Tiles */}
          <div className="kpi-4">
            <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
              <Statistic
                title={<Space size={5}><Cpu size={12} /> {t.detail.cpuUsage}</Space>}
                value={Math.round(selected.cpuPct)}
                suffix="%"
                styles={{ content: { fontSize: 19, fontFamily: "var(--font-mono)", color: col } }}
              />
            </Card>
            <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
              <Statistic
                title={<Space size={5}><MemoryStick size={12} /> {t.detail.physMem}</Space>}
                value={formatBytes(selected.memoryBytes, 2)}
                styles={{ content: { fontSize: 18, fontFamily: "var(--font-mono)", color: "var(--mem)" } }}
              />
            </Card>
            <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
              <Statistic
                title={<Space size={5}><HardDrive size={12} /> {t.detail.diskTile}</Space>}
                value={`${formatBytes(selected.diskBytesPerSec, 0)}/s`}
                styles={{ content: { fontSize: 17, fontFamily: "var(--font-mono)" } }}
              />
            </Card>
            <Card size="small" style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}>
              <Statistic
                title={<Space size={5}><Timer size={12} /> {isZh ? "持续运行" : "Uptime"}</Space>}
                value={formatDuration(selected.runTimeSecs, lang)}
                styles={{ content: { fontSize: 18, fontFamily: "var(--font-mono)" } }}
              />
            </Card>
          </div>

          {/* REAL Measured Single-App Load Curve */}
          <Card
            size="small"
            style={{ background: "var(--surface-inset)", borderColor: "var(--line)" }}
            title={
              <Space size={6} style={{ fontSize: 12.5 }}>
                <Activity size={13} color={col} />
                <span>{t.detail.appTrendTitle}</span>
              </Space>
            }
            extra={<span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{selected.id}</span>}
          >
            <TrendSparkline
              points={selected.trend.length ? selected.trend : [selected.score]}
              color={col}
              height={74}
              caption={isZh ? `实时采样点：${selected.trend.length}` : `Live samples: ${selected.trend.length}`}
            />
          </Card>

          {/* Child Process Family Table */}
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>{t.detail.childTreeTitle}</strong>
              <span className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
                {selected.children.length} {t.detail.keyProcs}
              </span>
            </div>

            <Table<ChildProcessInfo>
              rowKey="pid"
              size="small"
              pagination={false}
              columns={columns}
              dataSource={selected.children}
              scroll={{ x: 540 }}
            />
          </div>
        </Card>
      )}
    </div>
  );
};
