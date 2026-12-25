import React, { useEffect, useMemo, useRef, useState } from "react";
import { Bubble, Prompts, Sender, ThoughtChain } from "@ant-design/x";
import type { BubbleItemType, ThoughtChainItemType } from "@ant-design/x";
import { Alert, Button, Card, ConfigProvider, Space, Tag, theme as antdTheme } from "antd";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Flame,
  Loader2,
  PauseCircle,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  XCircle,
  Zap,
} from "lucide-react";
import { api } from "../api/bridge";
import type { AiDiagnosisResponse, AppSettings, ResolvedTheme } from "../types/telemetry";
import { useI18n } from "../i18n";

interface AiDiagnosticsViewProps {
  settings: AppSettings;
  resolvedTheme: ResolvedTheme;
  diagnosis: AiDiagnosisResponse | null;
  loading: boolean;
  focusAppId: string | null;
  onRunDiagnosis: () => void;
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
  const listRef = useRef<React.ComponentRef<typeof Bubble.List> | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);

  const isZh = lang === "zh-CN";
  const isDark = resolvedTheme === "dark";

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
        focusAppId,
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

  const starterPrompts = useMemo(
    () => [
      {
        key: "hot-lag",
        icon: <Flame size={15} color="#f97316" />,
        label: isZh ? "为什么现在机身发热或卡顿？" : "Why is my Mac running hot or slow right now?",
      },
      {
        key: "safe-pause",
        icon: <Cpu size={15} color="#6366f1" />,
        label: isZh ? "Top 1 进程能安全暂停吗？" : "Is the #1 top consumer safe to pause?",
      },
      {
        key: "snap-diff",
        icon: <TrendingUp size={15} color="#0ea5e9" />,
        label: isZh ? "解读最近自动快照的负载变化" : "Explain the recent auto-snapshot load shift",
      },
      {
        key: "cool-down",
        icon: <Zap size={15} color="#22c55e" />,
        label: isZh ? "给出立刻降温的优化顺序" : "Give me a fast cool-down action order",
      },
    ],
    [isZh]
  );

  const thoughtItems: ThoughtChainItemType[] = useMemo(() => {
    const modelRunning = loading || asking;
    const hasErr = Boolean(diagnosis?.errorDetail) && !loading;
    const isLiveLlm = Boolean(diagnosis && !diagnosis.usedOfflineFallback);
    return [
      {
        key: "collect",
        icon: <CheckCircle2 size={14} color="#22c55e" />,
        title: isZh ? "采集实时遥测与快照差值" : "Collected live telemetry & snapshot diff",
        description: isZh ? "已完成进程家族归并、热力/内存/磁盘综合打分" : "Aggregated process families and system pressure score",
        status: "success",
      },
      {
        key: "reason",
        icon: modelRunning ? (
          <Loader2 size={14} className="clime-spin" color="#6366f1" />
        ) : hasErr ? (
          <AlertTriangle size={14} color="#ef4444" />
        ) : (
          <Sparkles size={14} color="#6366f1" />
        ),
        title: isLiveLlm
          ? isZh
            ? `真实模型深度推理 · ${diagnosis?.modelUsed}`
            : `Live LLM diagnosis · ${diagnosis?.modelUsed}`
          : modelRunning
            ? isZh
              ? `正在请求模型 (${settings.model})...`
              : `Querying model (${settings.model})...`
            : isZh
              ? `未连上模型 (${settings.model})`
              : `Model unavailable (${settings.model})`,
        description: hasErr
          ? diagnosis?.errorDetail
          : isLiveLlm
            ? isZh
              ? "已基于实时进程树与快照上下文生成诊断"
              : "Generated analysis from live process tree and snapshot context"
            : settings.baseUrl,
        status: modelRunning ? "loading" : isLiveLlm ? "success" : "error",
        collapsible: Boolean(diagnosis?.breakdown?.length),
        content: diagnosis?.breakdown?.length ? (
          <ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: 12, lineHeight: 1.65 }}>
            {diagnosis.breakdown.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        ) : undefined,
      },
    ];
  }, [diagnosis, loading, asking, settings.model, settings.baseUrl, isZh]);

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
            <span
              className="mono"
              style={{ fontSize: 11.5, fontWeight: 600, color: "var(--accent-ai)" }}
            >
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
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }} data-testid="ai-diagnostics-view">
        {/* Top Studio Header */}
        <Card
          size="small"
          style={{
            background: "var(--surface)",
            borderColor: "var(--line)",
          }}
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
            <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 11,
                  background: "var(--ai-btn-bg)",
                  display: "grid",
                  placeItems: "center",
                  color: "#fff",
                  flexShrink: 0,
                }}
              >
                <Sparkles size={18} />
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 740, color: "var(--txt)" }}>
                  {t.ai.title}
                </div>
                <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 2 }}>
                  {t.ai.subtitle}
                </div>
              </div>
            </div>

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
                icon={<RefreshCw size={13} />}
                onClick={() => {
                  onRecordUiAction?.("click_rerun_ai_diagnosis", settings.model);
                  onRunDiagnosis();
                }}
              >
                {loading ? t.ai.running : t.ai.rerun}
              </Button>
            </Space>
          </div>
        </Card>

        {/* Crisp Error Banner if real LLM failed */}
        {diagnosis?.usedOfflineFallback && (
          <Alert
            type={diagnosis.errorDetail ? "error" : "warning"}
            showIcon
            icon={<AlertTriangle size={16} />}
            message={
              diagnosis.errorDetail
                ? isZh
                  ? "模型调用失败，已暂时展示离线基础分析"
                  : "Model request failed — showing offline baseline"
                : isZh
                  ? "尚未配置在线模型，当前为离线基础分析"
                  : "No online model configured — showing offline baseline"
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

        {/* Diagnostic Reasoning Chain (@ant-design/x ThoughtChain, collapsed by default to keep focus sharp) */}
        <Card
          size="small"
          style={{ background: "var(--surface)", borderColor: "var(--line)" }}
          styles={{ body: { padding: "8px 14px" } }}
        >
          <ThoughtChain items={thoughtItems} defaultExpandedKeys={[]} line="dashed" />
        </Card>

        {/* Structured Diagnosis Result (Markdown Rendered) */}
        {diagnosis ? (
          <Card
            size="small"
            style={{
              background: "var(--surface)",
              borderColor: "var(--ai-border)",
              boxShadow: isDark
                ? "0 8px 28px rgba(0, 0, 0, 0.28)"
                : "0 8px 24px rgba(79, 70, 229, 0.06)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 10,
                paddingBottom: 8,
                borderBottom: "1px solid var(--line)",
              }}
            >
              <Space size={8}>
                <Sparkles size={14} color="#6366f1" />
                <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--txt)" }}>
                  {t.ai.rootCause}
                </span>
              </Space>
              <Tag color={diagnosis.usedOfflineFallback ? "orange" : "geekblue"} style={{ marginInlineEnd: 0 }}>
                <span className="mono">{diagnosis.modelUsed}</span>
              </Tag>
            </div>

            <MarkdownContent text={diagnosis.summary} />

            {diagnosis.breakdown.length > 0 && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: "1px dashed var(--line)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                {diagnosis.breakdown.map((line, i) => (
                  <div key={i} style={{ fontSize: 12.5, color: "var(--dim)", lineHeight: 1.6 }}>
                    <MarkdownContent text={`- ${line}`} />
                  </div>
                ))}
              </div>
            )}

            {diagnosis.actions.length > 0 && (
              <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
                <div style={{ fontSize: 12, fontWeight: 680, color: "var(--dim)", marginBottom: 9 }}>
                  {t.ai.actionsTitle}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {diagnosis.actions.map((act, idx) => (
                    <div
                      key={idx}
                      style={{
                        background: "var(--surface-inset)",
                        border: "1px solid var(--line)",
                        borderRadius: 11,
                        padding: "11px 13px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <Space size={8} wrap style={{ marginBottom: 3 }}>
                          <Tag
                            color={act.priority === "P0" ? "volcano" : act.priority === "P1" ? "purple" : "blue"}
                            style={{ marginInlineEnd: 0, fontWeight: 700 }}
                          >
                            {act.priority}
                          </Tag>
                          <span style={{ fontSize: 13, fontWeight: 650, color: "var(--txt)" }}>
                            {act.title}
                          </span>
                        </Space>
                        <div style={{ fontSize: 12, color: "var(--dim)", lineHeight: 1.55 }}>
                          {act.description}
                        </div>
                      </div>
                      <Button
                        size="small"
                        type={act.priority === "P0" ? "primary" : "default"}
                        danger={act.priority === "P0"}
                        icon={
                          act.actionType === "pause" ? (
                            <PauseCircle size={13} />
                          ) : act.actionType === "terminate" ? (
                            <XCircle size={13} />
                          ) : (
                            <ArrowUpRight size={13} />
                          )
                        }
                        onClick={() => {
                          onRecordUiAction?.(`click_ai_action_${act.actionType}`, act.title);
                          onExecuteAction(act.actionType, act.targetFamilyId, act.targetPid);
                        }}
                      >
                        {act.actionType === "pause" ? t.detail.gentlePause : t.detail.killSingle}
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        ) : (
          <Card size="small" style={{ background: "var(--surface)", borderColor: "var(--line)" }}>
            <div style={{ padding: 20, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
              {loading ? t.ai.running : "—"}
            </div>
          </Card>
        )}

        {/* Quick Diagnostic Prompts (@ant-design/x Prompts) */}
        <Prompts
          title={isZh ? "快捷追问" : "Quick Follow-up Prompts"}
          items={starterPrompts}
          wrap
          styles={{
            title: { fontSize: 12, fontWeight: 660, color: "var(--dim)" },
            item: {
              background: "var(--surface)",
              borderColor: "var(--line)",
              borderRadius: 10,
              color: "var(--txt)",
            },
          }}
          onItemClick={({ data }) => {
            if (typeof data.label === "string" && !asking) {
              void sendFollowup(data.label);
            }
          }}
        />

        {/* Real LLM Follow-up Conversation (@ant-design/x Bubble.List + Sender, isolated non-overlapping layout) */}
        <div className="clime-chat-shell" data-testid="ai-followup-chat">
          <div className="clime-chat-header">
            <Space size={8}>
              <Sparkles size={14} color="#6366f1" />
              <span style={{ fontSize: 13, fontWeight: 660, color: "var(--txt)" }}>
                {isZh ? "追问对话" : "Follow-up Chat"}
              </span>
              {chat.length > 0 && (
                <Tag style={{ marginInlineEnd: 0, fontSize: 11 }} className="mono">
                  {chat.length} {isZh ? "条消息" : "msgs"}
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

          {chat.length > 0 || asking ? (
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
          ) : (
            <div style={{ padding: "12px 14px 4px", fontSize: 12, color: "var(--muted)" }}>
              {isZh
                ? "可针对当前诊断结论或任意进程（如 accountsd、python3）继续追问，AI 会结合实时系统快照回答。"
                : "Ask follow-up questions about this diagnosis or any process — replies use your live system telemetry."}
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
