import React, { useEffect, useMemo, useRef, useState } from "react";
import { Bubble, Sender, ThoughtChain } from "@ant-design/x";
import type { BubbleItemType, ThoughtChainItemType } from "@ant-design/x";
import { Alert, Button, Card, ConfigProvider, Popconfirm, Space, Spin, Tag, theme as antdTheme } from "antd";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Flame,
  Info,
  Loader2,
  MemoryStick,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Thermometer,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { api, formatBytes } from "../api/bridge";
import type { AiDiagnosisResponse, AppSettings, MacroTelemetry, ResolvedTheme } from "../types/telemetry";
import { useI18n } from "../i18n";

interface AiDiagnosticsViewProps {
  settings: AppSettings;
  resolvedTheme: ResolvedTheme;
  telemetry: MacroTelemetry;
  diagnosis: AiDiagnosisResponse | null;
  loading: boolean;
  focusAppId: string | null;
  onRunDiagnosis: (focusAppId?: string | null) => void | Promise<void>;
  onGoSettings: () => void;
  onExecuteAction: (actionType: string, familyId: string | null, pid: number | null) => void;
  onRecordUiAction?: (action: string, detail?: string) => void;
}

interface ChatMessage {
  id: string;
  role: "user" | "ai" | "error";
  text: string;
  model?: string;
}

const MarkdownContent: React.FC<{ text: string }> = ({ text }) => (
  <div className="clime-md">
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        table: ({ children }) => (
          <div className="clime-md-table-wrap">
            <table>{children}</table>
          </div>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  </div>
);

export const AiDiagnosticsView: React.FC<AiDiagnosticsViewProps> = ({
  settings,
  resolvedTheme,
  telemetry,
  diagnosis,
  loading,
  focusAppId,
  onRunDiagnosis,
  onGoSettings,
  onExecuteAction,
  onRecordUiAction,
}) => {
  const { t, lang } = useI18n();
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const listRef = useRef<React.ComponentRef<typeof Bubble.List> | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);

  const isZh = lang === "zh-CN";
  const isDark = resolvedTheme === "dark";
  const topApp = telemetry.apps[0];
  const focusedApp = focusAppId ? telemetry.apps.find((a) => a.id === focusAppId) : null;
  const topName = focusedApp?.name ?? topApp?.name ?? (isZh ? "占用最高的进程" : "the top process");

  useEffect(() => {
    if (chat.length === 0 && !asking) return;
    const raf = window.requestAnimationFrame(() => {
      if (streamRef.current) {
        streamRef.current.scrollTo({
          top: streamRef.current.scrollHeight,
          behavior: "smooth",
        });
      } else {
        listRef.current?.scrollTo({ key: undefined as unknown as string, block: "end" });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [chat.length, asking]);

  const sendFollowup = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || asking) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: q,
    };
    setChat((prev) => [...prev, userMsg]);
    setQuestion("");
    setAsking(true);
    onRecordUiAction?.("submit_ai_followup", q.slice(0, 80));
    try {
      const res = await api.askAiFollowup({
        question: q,
        focusAppId: focusAppId ?? topApp?.id ?? null,
        priorSummary: diagnosis?.summary ?? null,
      });
      if (res.ok && res.reply.trim()) {
        setChat((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "ai",
            text: res.reply,
            model: res.modelUsed,
          },
        ]);
      } else {
        setChat((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "error",
            text:
              res.errorDetail ||
              (isZh
                ? "调用大模型失败，请检查「模型与设置」中的接口 URL、模型名和 API Key。"
                : "Model request failed. Verify Base URL, model name, and API Key in Settings."),
          },
        ]);
      }
    } catch (err) {
      setChat((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "error",
          text: err instanceof Error ? err.message : String(err),
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const quickQuestions = useMemo(
    () => [
      {
        key: "what-is-top",
        icon: <Info size={13} color="#6366f1" />,
        label: isZh
          ? `「${topName}」是干嘛的？能直接关掉吗？`
          : `What is "${topName}" and is it safe to close?`,
      },
      {
        key: "cool-order",
        icon: <Flame size={13} color="#f97316" />,
        label: isZh
          ? "机身现在发烫，按什么顺序降温最快？"
          : "My machine is running hot — fastest order to cool it down?",
      },
      {
        key: "safe-close",
        icon: <Cpu size={13} color="#22c55e" />,
        label: isZh
          ? "当前哪些后台程序可以直接退出且不丢数据？"
          : "Which background apps can I close safely right now?",
      },
      {
        key: "mem-relief",
        icon: <MemoryStick size={13} color="#a855f7" />,
        label: isZh
          ? "内存和 Swap 偏高怎么安全快速释放？"
          : "How can I safely relieve memory and Swap pressure?",
      },
    ],
    [isZh, topName]
  );

  const thoughtItems: ThoughtChainItemType[] = useMemo(() => {
    const modelRunning = loading || asking;
    const hasErr = Boolean(diagnosis?.errorDetail) && !loading;
    const isLiveLlm = Boolean(diagnosis && !diagnosis.usedOfflineFallback);
    return [
      {
        key: "collect",
        icon: <CheckCircle2 size={13} color="#22c55e" />,
        title: isZh ? "整理本机实时进程树、路径属性与自动快照差分" : "Collected live process tree, paths & snapshot diff",
        status: "success",
      },
      {
        key: "reason",
        icon: modelRunning ? (
          <Loader2 size={13} className="clime-spin" color="#6366f1" />
        ) : hasErr ? (
          <AlertTriangle size={13} color="#ef4444" />
        ) : (
          <Sparkles size={13} color="#6366f1" />
        ),
        title: isLiveLlm
          ? isZh
            ? `模型推理完成 · ${diagnosis?.modelUsed}`
            : `Model analysis complete · ${diagnosis?.modelUsed}`
          : modelRunning
            ? isZh
              ? `正在请求 ${settings.model} 分析进程用途与处理风险…`
              : `Querying ${settings.model}…`
            : isZh
              ? `未连接到 ${settings.model}`
              : `Model unavailable (${settings.model})`,
        description: hasErr ? diagnosis?.errorDetail : undefined,
        status: modelRunning ? "loading" : isLiveLlm ? "success" : "error",
      },
    ];
  }, [diagnosis, loading, asking, settings.model, isZh]);

  const bubbleItems: BubbleItemType[] = useMemo(() => {
    const items: BubbleItemType[] = chat.map((m) => ({
      key: m.id,
      role: m.role === "user" ? "user" : m.role === "error" ? "error" : "ai",
      placement: m.role === "user" ? "end" : "start",
      shape: "round",
      variant: m.role === "user" ? "filled" : "outlined",
      content: m.text,
      header:
        m.role === "ai" && m.model ? (
          <Space size={6} style={{ marginBottom: 4 }}>
            <Sparkles size={12} color="#6366f1" />
            <span className="mono" style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent-ai)" }}>
              {m.model}
            </span>
          </Space>
        ) : undefined,
    }));

    if (asking) {
      items.push({
        key: "ai-thinking",
        role: "ai",
        placement: "start",
        shape: "round",
        variant: "outlined",
        loading: true,
        content: "",
      });
    }
    return items;
  }, [chat, asking]);

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          borderRadius: 12,
          colorPrimary: "#6366f1",
          fontFamily: "var(--font-sans)",
        },
      }}
    >
      <div className="ai-studio-column" data-testid="ai-diagnostics-view">
        {/* Slim Header & Control Bar */}
        <Card
          size="small"
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          styles={{ body: { padding: "12px 16px" } }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <Space size={10} wrap>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 9,
                  background: "var(--ai-btn-bg)",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                  flexShrink: 0,
                }}
              >
                <Sparkles size={16} />
              </div>
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 720, color: "var(--txt)", lineHeight: 1.3 }}>
                  {t.ai.title}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--dim)", marginTop: 2 }}>
                  {isZh
                    ? "用大白话说明高占用进程是什么、能不能安全关闭以及降温步骤"
                    : "Plain-language explanation of what processes do, whether they are safe to close, and safe next steps"}
                </div>
              </div>
              {focusedApp && (
                <Tag
                  color="geekblue"
                  closable
                  onClose={() => void onRunDiagnosis(null)}
                  style={{ marginInlineEnd: 0 }}
                >
                  {isZh ? `聚焦：${focusedApp.name}` : `Focus: ${focusedApp.name}`}
                  <X size={10} style={{ marginLeft: 3 }} />
                </Tag>
              )}
            </Space>

            <Space size={8} wrap>
              <Button
                size="small"
                icon={<SlidersHorizontal size={13} />}
                onClick={() => {
                  onRecordUiAction?.("open_ai_settings", settings.model);
                  onGoSettings();
                }}
                data-testid="ai-model-badge"
              >
                <span className="mono">{settings.model}</span>
              </Button>
              <Button
                type="primary"
                size="small"
                loading={loading}
                icon={diagnosis ? <RefreshCw size={13} /> : <Sparkles size={13} />}
                onClick={() => {
                  onRecordUiAction?.("click_run_ai_diagnosis", settings.model);
                  void onRunDiagnosis(focusAppId);
                }}
                data-testid="ai-run-diagnosis-btn"
              >
                {loading
                  ? t.ai.running
                  : diagnosis
                    ? t.ai.rerun
                    : isZh
                      ? "开始本次诊断"
                      : "Run Diagnosis"}
              </Button>
            </Space>
          </div>
        </Card>

        {/* Single Primary Area: Idle (ready) / Loading / Result */}
        {loading && !diagnosis ? (
          <Card
            style={{ background: "var(--surface)", borderColor: "var(--line)" }}
            styles={{ body: { padding: "36px 20px", textAlign: "center" } }}
          >
            <Space direction="vertical" size={12} align="center">
              <Spin size="default" />
              <div style={{ fontSize: 14, fontWeight: 640, color: "var(--txt)" }}>
                {isZh
                  ? `正在调用 ${settings.model} 深度排查本机负载…`
                  : `Analyzing system telemetry with ${settings.model}…`}
              </div>
              <div style={{ fontSize: 12, color: "var(--dim)" }}>
                {isZh
                  ? "正在结合实时进程路径、系统保护等级与快照差分，生成通俗说明与安全处理建议"
                  : "Correlating live process paths, OS protection flags, and snapshot diffs"}
              </div>
            </Space>
          </Card>
        ) : !diagnosis ? (
          <Card
            style={{ background: "var(--surface)", borderColor: "var(--line)" }}
            styles={{ body: { padding: "24px 20px" } }}
            data-testid="ai-idle-ready-card"
          >
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--txt)" }}>
                {isZh ? "实时遥测上下文已就绪，等待你发起诊断" : "Live telemetry is ready whenever you want a diagnosis"}
              </div>

              <Space size={[8, 8]} wrap style={{ justifyContent: "center" }}>
                <Tag icon={<Flame size={11} />} color={telemetry.macroScore >= 75 ? "error" : telemetry.macroScore >= 50 ? "warning" : "success"}>
                  {isZh ? `综合压力 ${telemetry.macroScore}/100` : `Pressure ${telemetry.macroScore}/100`}
                </Tag>
                {telemetry.tempC !== null && (
                  <Tag icon={<Thermometer size={11} />} color="orange">
                    {telemetry.tempC.toFixed(1)}°C
                  </Tag>
                )}
                <Tag icon={<MemoryStick size={11} />} color="purple">
                  {isZh
                    ? `内存压力 ${telemetry.memoryPressurePct}% · Swap ${formatBytes(telemetry.swapUsedBytes, 1)}`
                    : `Memory ${telemetry.memoryPressurePct}% · Swap ${formatBytes(telemetry.swapUsedBytes, 1)}`}
                </Tag>
                {topApp && (
                  <Tag color="blue">
                    {isZh
                      ? `当前最高占用：${topApp.name} (CPU ${Math.round(topApp.cpuPct)}%, ${formatBytes(topApp.memoryBytes, 1)})`
                      : `Top consumer: ${topApp.name}`}
                  </Tag>
                )}
              </Space>

              <Button
                type="primary"
                size="large"
                icon={<Sparkles size={15} />}
                onClick={() => {
                  onRecordUiAction?.("click_run_ai_diagnosis", settings.model);
                  void onRunDiagnosis(focusAppId);
                }}
                data-testid="ai-start-cta-btn"
              >
                {isZh ? "开始本次 AI 诊断" : "Start AI Diagnosis"}
              </Button>

              <div style={{ fontSize: 12, color: "var(--muted)", maxWidth: 520, lineHeight: 1.6 }}>
                {isZh
                  ? "为避免浪费额度，切换页面不会自动发请求。点击按钮后仅发送脱敏后的进程占用与快照摘要（自动隐去路径用户名和密钥）。"
                  : "Clime never auto-sends API requests when you open this tab. Click to send redacted telemetry to your configured model."}
              </div>
            </div>
          </Card>
        ) : (
          <Card
            style={{
              background: "var(--surface)",
              borderColor: diagnosis.usedOfflineFallback ? "var(--line)" : "var(--ai-border)",
            }}
            styles={{ body: { display: "flex", flexDirection: "column", gap: 14 } }}
          >
            {/* Compact 1-line collapsible reasoning summary */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingBottom: 10,
                borderBottom: "1px solid var(--line)",
              }}
            >
              <Space size={8} wrap>
                {diagnosis.usedOfflineFallback ? (
                  <AlertTriangle size={14} color="#f59e0b" />
                ) : (
                  <CheckCircle2 size={14} color="#22c55e" />
                )}
                <span style={{ fontSize: 12.5, fontWeight: 660, color: "var(--txt)" }}>
                  {diagnosis.usedOfflineFallback
                    ? isZh
                      ? "离线基础分析"
                      : "Offline Baseline"
                    : isZh
                      ? "AI 诊断报告"
                      : "AI Diagnosis Report"}
                </span>
                <Tag
                  color={diagnosis.usedOfflineFallback ? "orange" : "geekblue"}
                  className="mono"
                  style={{ marginInlineEnd: 0, fontSize: 11 }}
                >
                  {diagnosis.modelUsed}
                </Tag>
              </Space>

              <Button
                size="small"
                type="text"
                icon={stepsExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                onClick={() => setStepsExpanded((v) => !v)}
              >
                {stepsExpanded
                  ? isZh
                    ? "收起排查过程"
                    : "Hide Steps"
                  : isZh
                    ? "查看排查过程"
                    : "Show Steps"}
              </Button>
            </div>

            {stepsExpanded && (
              <div
                style={{
                  background: "var(--surface-inset)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "8px 12px",
                }}
              >
                <ThoughtChain items={thoughtItems} defaultExpandedKeys={["collect", "reason"]} line="dashed" />
              </div>
            )}

            {diagnosis.usedOfflineFallback && (
              <Alert
                type={diagnosis.errorDetail ? "error" : "warning"}
                showIcon
                icon={<AlertTriangle size={16} />}
                message={
                  diagnosis.errorDetail
                    ? isZh
                      ? "模型调用失败，当前展示离线基础分析"
                      : "Model request failed — showing offline baseline"
                    : isZh
                      ? "尚未配置在线模型 API Key"
                      : "No online API Key configured"
                }
                description={diagnosis.errorDetail || t.ai.offlineNote}
                action={
                  <Button
                    size="small"
                    type="primary"
                    ghost
                    onClick={() => {
                      onRecordUiAction?.("click_switch_model_from_banner", settings.model);
                      onGoSettings();
                    }}
                  >
                    {t.ai.switchModel}
                  </Button>
                }
                data-testid="ai-fallback-banner"
              />
            )}

            {/* Root-Cause Summary + Process Explanations */}
            <MarkdownContent text={diagnosis.summary} />

            {diagnosis.breakdown.length > 0 && (
              <div
                style={{
                  background: "var(--surface-inset)",
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "12px 14px",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 680, color: "var(--dim)", marginBottom: 8 }}>
                  {isZh ? "主要进程说明与实测依据" : "Key Processes & Evidence"}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {diagnosis.breakdown.map((line, i) => (
                    <div key={i} style={{ fontSize: 12.5, color: "var(--txt)", lineHeight: 1.6 }}>
                      <MarkdownContent text={`- ${line}`} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Actionable Safe Suggestions */}
            {diagnosis.actions.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 680, color: "var(--dim)" }}>
                  {t.ai.actionsTitle}
                </div>
                {diagnosis.actions.map((act, idx) => {
                  const isPause = act.actionType === "pause";
                  const isResume = act.actionType === "resume";
                  const isTerminate = act.actionType === "terminate";
                  const isInspect = act.actionType === "inspect";
                  const isTip = !isPause && !isResume && !isTerminate && !isInspect;

                  return (
                    <div
                      key={idx}
                      style={{
                        background: "var(--surface-inset)",
                        border: "1px solid var(--line)",
                        borderRadius: 10,
                        padding: "10px 13px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <Space size={7} wrap style={{ marginBottom: 3 }}>
                          <Tag
                            color={
                              act.priority === "P0"
                                ? "volcano"
                                : act.priority === "P1"
                                  ? "purple"
                                  : isTip
                                    ? "cyan"
                                    : "blue"
                            }
                            style={{ marginInlineEnd: 0, fontWeight: 700, fontSize: 11 }}
                          >
                            {isTip ? (isZh ? "建议" : "TIP") : act.priority}
                          </Tag>
                          <span style={{ fontSize: 13, fontWeight: 650, color: "var(--txt)" }}>
                            {act.title}
                          </span>
                        </Space>
                        {act.description && (
                          <div style={{ fontSize: 12, color: "var(--dim)", lineHeight: 1.55 }}>
                            {act.description}
                          </div>
                        )}
                      </div>

                      {isPause && (act.targetFamilyId || act.targetPid) && (
                        <Popconfirm
                          title={isZh ? `温和暂停「${act.title}」？` : `Gently pause "${act.title}"?`}
                          description={
                            isZh
                              ? "将挂起进程调度并保留当前进度，随时可一键恢复。"
                              : "Suspends CPU scheduling without losing progress; resumable anytime."
                          }
                          okText={t.detail.gentlePause}
                          cancelText={t.snapshots.cancel}
                          onConfirm={() => {
                            onRecordUiAction?.("click_ai_action_pause", act.title);
                            onExecuteAction("pause", act.targetFamilyId, act.targetPid);
                          }}
                        >
                          <Button size="small" type="primary" danger icon={<PauseCircle size={13} />}>
                            {t.detail.gentlePause}
                          </Button>
                        </Popconfirm>
                      )}

                      {isResume && act.targetFamilyId && (
                        <Button
                          size="small"
                          icon={<PlayCircle size={13} />}
                          onClick={() => {
                            onRecordUiAction?.("click_ai_action_resume", act.title);
                            onExecuteAction("resume", act.targetFamilyId, null);
                          }}
                        >
                          {t.detail.resume}
                        </Button>
                      )}

                      {isTerminate && act.targetPid && (
                        <Popconfirm
                          title={isZh ? `仅结束子进程 PID ${act.targetPid}？` : `Terminate PID ${act.targetPid}?`}
                          description={
                            isZh
                              ? "将向该子进程发送退出信号，未保存的临时工作可能会丢失。"
                              : "Sends termination signal to this PID; unsaved work in it may be lost."
                          }
                          okText={t.detail.killSingle}
                          cancelText={t.snapshots.cancel}
                          okButtonProps={{ danger: true }}
                          onConfirm={() => {
                            onRecordUiAction?.("click_ai_action_terminate", String(act.targetPid));
                            onExecuteAction("terminate", act.targetFamilyId, act.targetPid);
                          }}
                        >
                          <Button size="small" danger icon={<XCircle size={13} />}>
                            {t.detail.killSingle}
                          </Button>
                        </Popconfirm>
                      )}

                      {isInspect && (
                        <Button
                          size="small"
                          icon={<ArrowUpRight size={13} />}
                          onClick={() => {
                            onRecordUiAction?.("click_ai_action_inspect", act.targetFamilyId ?? act.title);
                            onExecuteAction("inspect", act.targetFamilyId, null);
                          }}
                        >
                          {isZh ? "查看进程详情" : "Inspect App"}
                        </Button>
                      )}

                      {isTip && (
                        <Tag icon={<ShieldAlert size={11} />} style={{ marginInlineEnd: 0 }}>
                          {isZh ? "手动操作指引" : "Manual Guide"}
                        </Tag>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        {/* Integrated Follow-up Chat Section (Single Clean Box, Zero Overlap) */}
        <div className="clime-chat-shell" data-testid="ai-followup-chat">
          <div className="clime-chat-header">
            <Space size={8}>
              <Sparkles size={14} color="#6366f1" />
              <span style={{ fontSize: 13, fontWeight: 660, color: "var(--txt)" }}>
                {isZh ? "直接提问 / 追问对话" : "Ask / Follow-up"}
              </span>
              {chat.length > 0 && (
                <Tag style={{ marginInlineEnd: 0, fontSize: 11 }} className="mono">
                  {chat.length} {isZh ? "条" : "msgs"}
                </Tag>
              )}
            </Space>
            {chat.length > 0 && (
              <Button
                size="small"
                type="text"
                icon={<Trash2 size={12} />}
                onClick={() => {
                  onRecordUiAction?.("clear_ai_followup_chat");
                  setChat([]);
                }}
              >
                {isZh ? "清空对话" : "Clear"}
              </Button>
            )}
          </div>

          {/* Compact practical quick-ask pills */}
          <div className="ai-quick-pills">
            {quickQuestions.map((item) => (
              <button
                key={item.key}
                type="button"
                className="ai-quick-pill"
                disabled={asking}
                onClick={() => void sendFollowup(item.label)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {(chat.length > 0 || asking) && (
            <div className="clime-chat-stream" ref={streamRef}>
              <Bubble.List
                ref={listRef}
                autoScroll={false}
                items={bubbleItems}
                styles={{
                  scroll: { overflowY: "visible", maxHeight: "none" },
                  bubble: { paddingBlock: 6 },
                }}
                role={{
                  user: {
                    placement: "end",
                    shape: "round",
                    variant: "filled",
                    styles: {
                      body: { maxWidth: "78%" },
                      content: {
                        background: "var(--ai-bg)",
                        border: "1px solid var(--ai-border)",
                        color: "var(--txt)",
                        borderRadius: 14,
                        padding: "9px 14px",
                        overflowWrap: "break-word",
                        wordBreak: "normal",
                      },
                    },
                  },
                  ai: {
                    placement: "start",
                    shape: "round",
                    variant: "outlined",
                    contentRender: (content: string) => <MarkdownContent text={content} />,
                    styles: {
                      body: { width: "100%", maxWidth: "94%" },
                      content: {
                        background: "var(--surface-inset)",
                        border: "1px solid var(--line)",
                        color: "var(--txt)",
                        borderRadius: 14,
                        padding: "12px 16px",
                        width: "100%",
                      },
                    },
                  },
                  error: {
                    placement: "start",
                    shape: "round",
                    variant: "outlined",
                    styles: {
                      body: { width: "100%", maxWidth: "94%" },
                      content: {
                        background: "var(--danger-bg)",
                        border: "1px solid var(--danger-border)",
                        color: "var(--danger-txt)",
                        borderRadius: 12,
                        padding: "10px 14px",
                      },
                    },
                  },
                }}
              />
            </div>
          )}

          <div className="clime-chat-composer">
            <Sender
              value={question}
              loading={asking}
              autoSize={{ minRows: 1, maxRows: 4 }}
              placeholder={t.ai.askPlaceholder}
              onChange={(val) => setQuestion(val)}
              onSubmit={(msg) => void sendFollowup(msg)}
            />
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
};
