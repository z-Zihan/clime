import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  KeyRound,
  Link2,
  Palette,
  RefreshCw,
  Save,
  ScrollText,
  Trash2,
  XCircle,
} from "lucide-react";
import type {
  AppLogEntry,
  AppSettings,
  Language,
  LogStats,
  ProviderId,
  SaveSettingsInput,
  SnapshotStats,
  ThemePreference,
} from "../types/telemetry";
import { api, formatBytes } from "../api/bridge";
import { useI18n } from "../i18n";

interface SettingsViewProps {
  settings: AppSettings;
  snapshotStats: SnapshotStats;
  logs: AppLogEntry[];
  logStats: LogStats;
  osLabel: string;
  tempSource: string;
  onSaveSettings: (input: SaveSettingsInput) => Promise<void>;
  onCleanup7d: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onRefreshLogs: (levelFilter?: string | null) => Promise<void>;
  onCleanupLogs7d: () => Promise<void>;
  onClearAllLogs: () => Promise<void>;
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

function formatLogTime(tsMs: number): string {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  snapshotStats,
  logs,
  logStats,
  osLabel,
  tempSource,
  onSaveSettings,
  onCleanup7d,
  onClearAll,
  onRefreshLogs,
  onCleanupLogs7d,
  onClearAllLogs,
}) => {
  const { t, lang } = useI18n();
  const isZh = lang === "zh-CN";
  const [provider, setProvider] = useState<ProviderId>(settings.provider);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState("");
  const [autoMins, setAutoMins] = useState(settings.autoSnapshotMinutes);
  const [autoSpikes, setAutoSpikes] = useState(settings.autoCaptureSpikes);
  const [maxDays, setMaxDays] = useState(settings.maxRetentionDays);
  const [logMaxDays, setLogMaxDays] = useState(settings.logMaxRetentionDays ?? 7);
  const [theme, setTheme] = useState<ThemePreference>(settings.theme);
  const [language, setLanguage] = useState<Language>(settings.language);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [logFilter, setLogFilter] = useState<"all" | "action" | "issues">("all");

  useEffect(() => {
    setProvider(settings.provider);
    setBaseUrl(settings.baseUrl);
    setModel(settings.model);
  }, [settings.provider, settings.baseUrl, settings.model]);

  useEffect(() => {
    setAutoMins(settings.autoSnapshotMinutes);
    setAutoSpikes(settings.autoCaptureSpikes);
    setMaxDays(settings.maxRetentionDays);
    setLogMaxDays(settings.logMaxRetentionDays ?? 7);
  }, [
    settings.autoSnapshotMinutes,
    settings.autoCaptureSpikes,
    settings.maxRetentionDays,
    settings.logMaxRetentionDays,
  ]);

  useEffect(() => {
    setTheme(settings.theme);
  }, [settings.theme]);

  useEffect(() => {
    setLanguage(settings.language);
  }, [settings.language]);

  const handlePickProvider = (id: ProviderId) => {
    setProvider(id);
    setConnResult(null);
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
      logMaxRetentionDays: logMaxDays,
      marathonThresholdMins: settings.marathonThresholdMins,
      theme,
      language,
    });
    setApiKey("");
    setTestingConn(true);
    try {
      const res = await api.testAiConnection();
      setConnResult(res);
    } finally {
      setTestingConn(false);
    }
  };

  const logColumns: ColumnsType<AppLogEntry> = useMemo(
    () => [
      {
        title: isZh ? "时间" : "Time",
        dataIndex: "createdAtMs",
        key: "time",
        width: 118,
        render: (ts: number) => (
          <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            {formatLogTime(ts)}
          </span>
        ),
      },
      {
        title: isZh ? "级别" : "Level",
        dataIndex: "level",
        key: "level",
        width: 78,
        render: (lvl: AppLogEntry["level"]) => {
          const color =
            lvl === "error" ? "error" : lvl === "warn" ? "warning" : lvl === "action" ? "geekblue" : "default";
          return (
            <Tag color={color} className="mono" style={{ fontSize: 10, textTransform: "uppercase", marginInlineEnd: 0 }}>
              {lvl}
            </Tag>
          );
        },
      },
      {
        title: isZh ? "分类" : "Category",
        dataIndex: "category",
        key: "category",
        width: 92,
        render: (cat: string) => (
          <span className="mono" style={{ fontSize: 11, color: "var(--dim)" }}>
            {cat}
          </span>
        ),
      },
      {
        title: isZh ? "事件详情" : "Event",
        key: "msg",
        render: (_, row) => (
          <Tooltip title={row.detail || row.message} placement="topLeft">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: row.level === "error" ? "var(--danger-txt)" : "var(--txt)" }}>
                {row.message}
              </div>
              {row.detail && (
                <div
                  className="mono"
                  style={{
                    fontSize: 10.5,
                    color: "var(--muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {row.detail}
                </div>
              )}
            </div>
          </Tooltip>
        ),
      },
    ],
    [isZh]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* AI Model Presets & Keychain Config */}
        <Card
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          title={<Space size={7}><Cpu size={15} color="#6366f1" /> {t.settings.aiSectionTitle}</Space>}
        >
          <div style={{ fontSize: 12, color: "var(--dim)", marginBottom: 14 }}>{t.settings.aiSectionDesc}</div>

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

          <Row gutter={[12, 12]} align="middle">
            <Col xs={24} sm={4}>
              <Space size={5} style={{ fontSize: 12.5, color: "var(--dim)" }}>
                <Link2 size={13} /> {t.settings.baseUrl}
              </Space>
            </Col>
            <Col xs={24} sm={20}>
              <Input
                className="mono"
                data-testid="settings-base-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api-gateway.glm.ai/v1"
              />
            </Col>

            <Col xs={24} sm={4}>
              <Space size={5} style={{ fontSize: 12.5, color: "var(--dim)" }}>
                <KeyRound size={13} /> {t.settings.apiKey}
              </Space>
            </Col>
            <Col xs={24} sm={20}>
              <Input.Password
                className="mono"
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
            </Col>

            <Col xs={24} sm={4}>
              <Space size={5} style={{ fontSize: 12.5, color: "var(--dim)" }}>
                <Cpu size={13} /> {t.settings.modelName}
              </Space>
            </Col>
            <Col xs={24} sm={20}>
              <Input
                className="mono"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="glm-5.4 / deepseek-reasoner"
              />
            </Col>
          </Row>

          {connResult && (
            <Alert
              style={{ marginTop: 14 }}
              type={connResult.ok ? "success" : "error"}
              showIcon
              icon={connResult.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
              message={<span className="mono">{connResult.message}</span>}
              data-testid="settings-conn-result"
            />
          )}
        </Card>

        {/* Auto-Snapshot & App Logs Retention Policy */}
        <Card
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          title={<Space size={7}><Database size={15} color="#0ea5e9" /> {t.settings.snapSectionTitle}</Space>}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ fontSize: 12, color: "var(--dim)" }}>{t.settings.snapSectionDesc}</div>

            <Space size={16} wrap align="center">
              <Space size={8}>
                <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.freqLabel}</span>
                <Segmented
                  size="small"
                  value={autoMins}
                  onChange={(v) => setAutoMins(Number(v))}
                  options={[5, 15, 30, 60].map((m) => ({
                    value: m,
                    label: m >= 60 ? `1${t.snapshots.hour}` : `${m}${t.snapshots.minutes}`,
                  }))}
                />
              </Space>

              <Space size={8}>
                <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.retentionTitle}</span>
                <Segmented
                  size="small"
                  value={maxDays}
                  onChange={(v) => setMaxDays(Number(v))}
                  options={[3, 7, 15, 30].map((d) => ({
                    value: d,
                    label: `${d}${t.snapshots.daysUnit}`,
                  }))}
                />
              </Space>

              <Space size={8}>
                <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.snapshots.logRetentionTitle}</span>
                <Segmented
                  size="small"
                  value={logMaxDays}
                  onChange={(v) => setLogMaxDays(Number(v))}
                  options={[3, 7, 15, 30].map((d) => ({
                    value: d,
                    label: `${d}${t.snapshots.daysUnit}`,
                  }))}
                />
              </Space>
            </Space>

            <Space size={8} align="center">
              <Switch size="small" checked={autoSpikes} onChange={(v) => setAutoSpikes(v)} />
              <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.spikeToggle}</span>
            </Space>

            <div
              style={{
                paddingTop: 12,
                borderTop: "1px solid var(--line)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <span className="mono" style={{ fontSize: 12, color: "var(--dim)" }}>
                {t.settings.cleanupNow}: <b style={{ color: "var(--txt)" }}>{snapshotStats.totalCount}</b>{" "}
                {t.snapshots.countUnit} ({formatBytes(snapshotStats.totalBytes, 1)})
              </span>
              <Space size={8}>
                <Button size="small" icon={<Trash2 size={12} />} onClick={onCleanup7d} disabled={snapshotStats.totalCount === 0}>
                  {t.snapshots.clean7d}
                </Button>
                <Popconfirm
                  title={isZh ? `清空全部 ${snapshotStats.totalCount} 条快照？` : `Clear all ${snapshotStats.totalCount} snapshots?`}
                  okText={t.snapshots.confirmClearAll}
                  cancelText={t.snapshots.cancel}
                  okButtonProps={{ danger: true }}
                  onConfirm={onClearAll}
                  disabled={snapshotStats.totalCount === 0}
                >
                  <Button size="small" danger icon={<Trash2 size={12} />} disabled={snapshotStats.totalCount === 0}>
                    {t.snapshots.clearAll}
                  </Button>
                </Popconfirm>
              </Space>
            </div>
          </div>
        </Card>

        {/* Appearance & Language */}
        <Card
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          title={<Space size={7}><Palette size={15} color="#a855f7" /> {t.settings.appearanceTitle}</Space>}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Space size={20} wrap>
              <Space size={8}>
                <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.themeLabel}</span>
                <Segmented
                  size="small"
                  value={theme}
                  onChange={(v) => setTheme(v as ThemePreference)}
                  options={(["system", "light", "dark"] as ThemePreference[]).map((mode) => ({
                    value: mode,
                    label: t.theme[mode],
                  }))}
                />
              </Space>

              <Space size={8}>
                <Globe size={13} color="var(--dim)" />
                <span style={{ fontSize: 12.5, color: "var(--dim)" }}>{t.settings.langLabel}</span>
                <Segmented
                  size="small"
                  value={language}
                  onChange={(v) => setLanguage(v as Language)}
                  options={[
                    { value: "zh-CN", label: "简体中文" },
                    { value: "en-US", label: "English" },
                  ]}
                />
              </Space>
            </Space>

            <div className="mono" style={{ fontSize: 11.5, color: "var(--muted)" }}>
              {t.detail.osLabel}: {osLabel} · {t.detail.tempSourceLabel}: {tempSource}
            </div>
          </div>
        </Card>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button type="primary" htmlType="submit" loading={testingConn} icon={<Save size={14} />} data-testid="settings-save-btn">
            {testingConn ? (isZh ? "保存并测试连通..." : "Saving & Testing...") : t.settings.saveTest}
          </Button>
        </div>
      </form>

      {/* App Self-Diagnostics & Click/Error Log Table */}
      <Card
        style={{ background: "var(--surface)", borderColor: "var(--line)" }}
        data-testid="app-logs-panel"
        title={
          <Space size={8} wrap>
            <ScrollText size={15} color="#6366f1" />
            <span>{t.settings.logsTitle}</span>
            <Tag className="mono" style={{ marginInlineEnd: 0 }}>
              {logStats.totalCount} ({formatBytes(logStats.totalBytes, 1)})
            </Tag>
            {logStats.errorCount > 0 && (
              <Tag color="error" className="mono" style={{ marginInlineEnd: 0 }}>
                {logStats.errorCount} {t.settings.logsErrorsUnit}
              </Tag>
            )}
            {logStats.warnCount > 0 && (
              <Tag color="warning" className="mono" style={{ marginInlineEnd: 0 }}>
                {logStats.warnCount} {t.settings.logsWarnsUnit}
              </Tag>
            )}
          </Space>
        }
        extra={
          <Space size={8} wrap>
            <Segmented
              size="small"
              value={logFilter}
              onChange={(v) => {
                const next = v as "all" | "action" | "issues";
                setLogFilter(next);
                void onRefreshLogs(next === "all" ? null : next);
              }}
              options={[
                { value: "all", label: t.settings.logsFilterAll },
                { value: "action", label: t.settings.logsFilterAction },
                { value: "issues", label: t.settings.logsFilterIssues },
              ]}
            />
            <Button
              size="small"
              icon={<RefreshCw size={12} />}
              onClick={() => void onRefreshLogs(logFilter === "all" ? null : logFilter)}
            >
              {t.settings.logsRefresh}
            </Button>
            <Button
              size="small"
              icon={<Trash2 size={12} />}
              onClick={onCleanupLogs7d}
              disabled={logStats.totalCount === 0}
              data-testid="logs-cleanup-7d-btn"
            >
              {t.settings.logsClean7d}
            </Button>
            <Popconfirm
              title={isZh ? `确认清空全部 ${logStats.totalCount} 条日志？` : `Clear all ${logStats.totalCount} logs?`}
              okText={t.settings.logsConfirmClear}
              cancelText={t.snapshots.cancel}
              okButtonProps={{ danger: true }}
              onConfirm={() => onClearAllLogs()}
              disabled={logStats.totalCount === 0}
            >
              <Button
                size="small"
                danger
                icon={<Trash2 size={12} />}
                disabled={logStats.totalCount === 0}
                data-testid="logs-clear-all-btn"
              >
                {t.settings.logsClearAll}
              </Button>
            </Popconfirm>
          </Space>
        }
      >
        <div style={{ fontSize: 12, color: "var(--dim)", marginBottom: 12 }}>{t.settings.logsDesc}</div>
        <div data-testid="app-logs-list">
          <Table<AppLogEntry>
            rowKey="id"
            size="small"
            columns={logColumns}
            dataSource={logs.slice(0, 150)}
            pagination={{ pageSize: 12, hideOnSinglePage: true, size: "small" }}
            scroll={{ x: 600 }}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t.settings.logsEmpty} /> }}
          />
        </div>
      </Card>
    </div>
  );
};
