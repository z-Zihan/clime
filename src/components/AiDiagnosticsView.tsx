import React, { useState } from "react";
import { api } from "../api/bridge";
import type { AiDiagnosisResponse, AppSettings, DetailTab } from "../types/telemetry";
import { useI18n } from "../i18n";
import { IconPause, IconSliders, IconSpark, IconXCircle } from "./Icons";

interface AiDiagnosticsViewProps {
  settings: AppSettings;
  diagnosis: AiDiagnosisResponse | null;
  loading: boolean;
  focusAppId: string | null;
  onRunDiagnosis: () => void;
  onGoSettings: () => void;
  onExecuteAction: (actionType: string, familyId: string | null, pid: number | null) => void;
  onRecordUiAction?: (action: string, detail?: string) => void;
}

export const AiDiagnosticsView: React.FC<AiDiagnosticsViewProps> = ({
  settings,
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
  const [chat, setChat] = useState<
    Array<{ role: "user" | "ai" | "error"; text: string; model?: string }>
  >([]);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    setChat((prev) => [...prev, { role: "user", text: q }]);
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
          { role: "ai", text: res.reply, model: res.modelUsed },
        ]);
      } else {
        setChat((prev) => [
          ...prev,
          {
            role: "error",
            text:
              res.errorDetail ||
              (lang === "zh-CN"
                ? "调用大模型失败，请检查「模型与设置」中的接口 URL、模型名和 API Key。"
                : "Model request failed. Verify Base URL, model name, and API Key in Settings."),
          },
        ]);
      }
    } catch (err) {
      setChat((prev) => [
        ...prev,
        {
          role: "error",
          text: err instanceof Error ? err.message : String(err),
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 730 }}>{t.ai.title}</div>
            <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 2 }}>{t.ai.subtitle}</div>
          </div>
          <div style={{ display: "flex", gap: 7 }}>
            <button
              className="btn sm"
              onClick={() => {
                onRecordUiAction?.("open_ai_settings", settings.model);
                onGoSettings();
              }}
              data-testid="ai-model-badge"
            >
              <IconSliders size={12} /> {t.ai.currentModel}: {settings.model}
            </button>
            <button
              className="btn ai sm"
              onClick={() => {
                onRecordUiAction?.("click_rerun_ai_diagnosis", settings.model);
                onRunDiagnosis();
              }}
              disabled={loading}
            >
              <IconSpark size={12} /> {loading ? t.ai.running : t.ai.rerun}
            </button>
          </div>
        </div>

        {diagnosis?.usedOfflineFallback && (
          <div
            style={{
              padding: "10px 13px",
              borderRadius: 10,
              background: diagnosis.errorDetail ? "var(--danger-bg)" : "var(--surface-inset)",
              border: `1px solid ${diagnosis.errorDetail ? "var(--danger-border)" : "var(--line)"}`,
              fontSize: 12,
              color: diagnosis.errorDetail ? "var(--danger-txt)" : "var(--dim)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
            data-testid="ai-fallback-banner"
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span>{t.ai.offlineNote}</span>
              {diagnosis.errorDetail && (
                <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                  {diagnosis.errorDetail}
                </span>
              )}
            </div>
            <button
              className="btn sm"
              onClick={() => {
                onRecordUiAction?.("click_switch_model_from_banner", settings.model);
                onGoSettings();
              }}
            >
              {t.ai.switchModel}
            </button>
          </div>
        )}

        {diagnosis ? (
          <>
            <div
              style={{
                background: "var(--ai-bg)",
                border: "1px solid var(--ai-border)",
                borderRadius: 12,
                padding: "13px 15px",
                fontSize: 13,
                lineHeight: 1.65,
                whiteSpace: "pre-wrap",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: "var(--accent-ai)",
                  marginBottom: 5,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>{t.ai.rootCause}</span>
                <span className="mono" style={{ fontWeight: 500, color: "var(--muted)" }}>
                  {diagnosis.modelUsed}
                </span>
              </div>
              <div>{diagnosis.summary}</div>
            </div>

            {diagnosis.breakdown.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5, color: "var(--dim)" }}>
                {diagnosis.breakdown.map((line, i) => (
                  <div key={i}>• {line}</div>
                ))}
              </div>
            )}

            {diagnosis.actions.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 11.5, fontWeight: 640, color: "var(--muted)" }}>
                  {t.ai.actionsTitle}
                </div>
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
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 650, color: "var(--txt)" }}>
                        <span className={`tag ${act.priority === "P0" ? "tag-hot" : "tag-mem"}`} style={{ marginRight: 7 }}>
                          {act.priority}
                        </span>
                        {act.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--dim)", marginTop: 3 }}>
                        {act.description}
                      </div>
                    </div>
                    <button
                      className={`btn sm ${act.priority === "P0" ? "hot" : ""}`}
                      onClick={() => {
                        onRecordUiAction?.(`click_ai_action_${act.actionType}`, act.title);
                        onExecuteAction(act.actionType, act.targetFamilyId, act.targetPid);
                      }}
                    >
                      {act.actionType === "pause" ? <IconPause size={11} /> : <IconXCircle size={11} />}
                      {act.actionType === "pause" ? t.detail.gentlePause : t.detail.killSingle}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: 24, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
            {loading ? t.ai.running : "—"}
          </div>
        )}

        {/* Real LLM Follow-up Conversation */}
        {chat.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {chat.map((m, i) => (
              <div
                key={i}
                style={{
                  padding: "9px 12px",
                  borderRadius: 10,
                  fontSize: 12.5,
                  lineHeight: 1.6,
                  whiteSpace: "pre-wrap",
                  background:
                    m.role === "user"
                      ? "var(--ai-bg)"
                      : m.role === "error"
                        ? "var(--danger-bg)"
                        : "var(--surface-inset)",
                  border:
                    m.role === "error" ? "1px solid var(--danger-border)" : "1px solid var(--line)",
                  color: m.role === "error" ? "var(--danger-txt)" : "var(--txt)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 2 }}>
                  <strong>{m.role === "user" ? "Q:" : m.role === "error" ? "Error:" : "AI:"}</strong>
                  {m.model && (
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--muted)" }}>
                      {m.model}
                    </span>
                  )}
                </div>
                <div>{m.text}</div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAsk} style={{ display: "flex", gap: 8 }}>
          <input
            className="field-in"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={asking}
            placeholder={t.ai.askPlaceholder}
            data-testid="ai-followup-input"
          />
          <button className="btn ai" type="submit" disabled={asking || !question.trim()} data-testid="ai-followup-send">
            {asking ? "..." : t.ai.send}
          </button>
        </form>
      </div>
    </div>
  );
};

// Keep unused type referenced cleanly for consumers
export type AiNavTab = DetailTab;
