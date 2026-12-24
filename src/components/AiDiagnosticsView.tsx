import React, { useState } from "react";
import type { AiDiagnosisResponse, AppSettings } from "../types/telemetry";
import { useI18n } from "../i18n";
import { IconPause, IconShield, IconSliders, IconSpark, IconXCircle } from "./Icons";

interface AiDiagnosticsViewProps {
  settings: AppSettings;
  diagnosis: AiDiagnosisResponse | null;
  loading: boolean;
  onRunDiagnosis: () => void;
  onGoSettings: () => void;
  onExecuteAction: (actionType: string, familyId: string | null, pid: number | null) => void;
}

export const AiDiagnosticsView: React.FC<AiDiagnosticsViewProps> = ({
  settings,
  diagnosis,
  loading,
  onRunDiagnosis,
  onGoSettings,
  onExecuteAction,
}) => {
  const { t, lang } = useI18n();
  const [showPayload, setShowPayload] = useState(false);
  const [question, setQuestion] = useState("");
  const [chat, setChat] = useState<Array<{ role: "user" | "ai"; text: string }>>([]);

  const handleAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setChat((prev) => [
      ...prev,
      { role: "user", text: q },
      {
        role: "ai",
        text:
          lang === "zh-CN"
            ? "「温和暂停 (SIGSTOP)」只会挂起进程调度，完整保留内存与打开的文件现场；当你忙完点击「恢复运行 (SIGCONT)」即可从原断点无缝继续。"
            : "Gentle pause (SIGSTOP) suspends scheduling while preserving memory and open descriptors; resume (SIGCONT) restores execution seamlessly.",
      },
    ]);
    setQuestion("");
  };

  return (
    <div className="ai-split">
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 730 }}>{t.ai.title}</div>
            <div style={{ fontSize: 12, color: "var(--dim)", marginTop: 2 }}>{t.ai.subtitle}</div>
          </div>
          <div style={{ display: "flex", gap: 7 }}>
            <button className="btn sm" onClick={onGoSettings}>
              <IconSliders size={12} /> {t.ai.currentModel}: {settings.model}
            </button>
            <button className="btn ai sm" onClick={onRunDiagnosis} disabled={loading}>
              <IconSpark size={12} /> {loading ? t.ai.running : t.ai.rerun}
            </button>
          </div>
        </div>

        {diagnosis?.usedOfflineFallback && (
          <div
            style={{
              padding: "9px 12px",
              borderRadius: 10,
              background: "var(--surface-inset)",
              border: "1px solid var(--line)",
              fontSize: 11.5,
              color: "var(--dim)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
            }}
          >
            <span>{t.ai.offlineNote}</span>
            <button className="btn sm" onClick={onGoSettings}>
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
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: "#6366f1", marginBottom: 5 }}>
                {t.ai.rootCause}
              </div>
              <div>{diagnosis.summary}</div>
            </div>

            {diagnosis.breakdown.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--dim)" }}>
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
                      onClick={() =>
                        onExecuteAction(act.actionType, act.targetFamilyId, act.targetPid)
                      }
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

        {/* Follow-up Chat */}
        {chat.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {chat.map((m, i) => (
              <div
                key={i}
                style={{
                  padding: "8px 11px",
                  borderRadius: 9,
                  fontSize: 12,
                  lineHeight: 1.55,
                  background: m.role === "user" ? "var(--ai-bg)" : "var(--surface-inset)",
                  color: "var(--txt)",
                }}
              >
                <strong>{m.role === "user" ? "Q: " : "AI: "}</strong>
                {m.text}
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAsk} style={{ display: "flex", gap: 8 }}>
          <input
            className="field-in"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t.ai.askPlaceholder}
          />
          <button className="btn ai" type="submit">
            {t.ai.send}
          </button>
        </form>
      </div>

      {/* Right Column: Privacy Redaction & Payload Transparency */}
      <div className="surface-card" style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 12 }}>
        <strong style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
          <IconShield size={13} /> {t.ai.privacyTitle}
        </strong>
        <div style={{ display: "flex", flexDirection: "column", gap: 7, color: "var(--dim)", lineHeight: 1.55 }}>
          {t.ai.privacyPoints.map((pt, i) => (
            <div key={i}>• {pt}</div>
          ))}
        </div>

        {diagnosis && (
          <>
            <button className="btn sm" onClick={() => setShowPayload((v) => !v)}>
              {showPayload ? t.ai.hidePayload : t.ai.previewPayload} ({t.ai.estTokens} {diagnosis.estimatedTokens} tokens)
            </button>
            {showPayload && (
              <pre
                className="mono"
                style={{
                  background: "var(--surface-inset)",
                  border: "1px solid var(--line)",
                  borderRadius: 9,
                  padding: 10,
                  fontSize: 10.5,
                  maxHeight: 200,
                  overflow: "auto",
                  whiteSpace: "pre-wrap",
                }}
              >
                {diagnosis.redactedPayloadPreview}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
};
