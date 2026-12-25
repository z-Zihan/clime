import React, { useState } from "react";

export function severityColor(score: number): string {
  if (score >= 75) return "var(--crit)";
  if (score >= 52) return "var(--hot)";
  if (score >= 30) return "var(--warn)";
  return "var(--ok)";
}

export const GaugeRing: React.FC<{ score: number; size?: number; label?: string }> = ({
  score,
  size = 114,
  label,
}) => {
  const stroke = size >= 100 ? 9 : 6;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(3, Math.min(100, score));
  const offset = c * (1 - clamped / 100);
  const col = severityColor(score);

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        display: "grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={col}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c.toFixed(1)}
          strokeDashoffset={offset.toFixed(1)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset 0.45s ease, stroke 0.3s ease" }}
        />
      </svg>
      <div style={{ position: "absolute", textAlign: "center" }}>
        <div
          className="mono"
          style={{
            fontSize: size >= 100 ? 28 : 20,
            fontWeight: 820,
            lineHeight: 1,
            color: col,
          }}
        >
          {score}
        </div>
        {label && (
          <div style={{ fontSize: size >= 100 ? 10 : 9.5, color: "var(--muted)", marginTop: 3 }}>
            {label}
          </div>
        )}
      </div>
    </div>
  );
};

export const TrendSparkline: React.FC<{
  points: number[];
  color: string;
  height?: number;
  caption?: string;
}> = ({ points, color, height = 76, caption }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const safePts = points.length > 0 ? points : [10];
  const w = 480;
  const padX = 10;
  const padY = 10;
  const plotW = w - padX * 2;
  const plotH = height - padY * 2;

  const coords = safePts.map((v, i) => {
    const x =
      safePts.length === 1
        ? padX + plotW
        : padX + (i / (safePts.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, v));
    const y = padY + plotH - (clamped / 100) * plotH;
    return { x: +x.toFixed(1), y: +y.toFixed(1), val: Math.round(v) };
  });

  const poly = coords.map((p) => `${p.x},${p.y}`).join(" ");
  const first = coords[0];
  const last = coords[coords.length - 1];
  const area =
    safePts.length >= 2
      ? `${first.x},${height - padY} ${poly} ${last.x},${height - padY}`
      : "";
  const gradId = `grad_${height}_${safePts.length}_${color.replace(/[^a-z0-9]/gi, "")}`;
  const activePt = hoverIdx !== null ? coords[hoverIdx] : last;
  const maxVal = Math.max(...safePts);
  const avgVal = Math.round(safePts.reduce((a, b) => a + b, 0) / safePts.length);

  return (
    <div
      style={{ position: "relative", width: "100%" }}
      onMouseLeave={() => setHoverIdx(null)}
      onMouseMove={(e) => {
        if (safePts.length < 2) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        setHoverIdx(Math.round(ratio * (safePts.length - 1)));
      }}
    >
      <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[25, 50, 75].map((pct) => {
          const gy = padY + plotH - (pct / 100) * plotH;
          return (
            <line
              key={pct}
              x1={padX}
              y1={gy}
              x2={w - padX}
              y2={gy}
              stroke="var(--line)"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          );
        })}
        {safePts.length >= 2 && (
          <>
            <polygon points={area} fill={`url(#${gradId})`} />
            <polyline
              points={poly}
              fill="none"
              stroke={color}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {hoverIdx !== null && (
          <line
            x1={activePt.x}
            y1={padY}
            x2={activePt.x}
            y2={height - padY}
            stroke={color}
            strokeOpacity="0.45"
            strokeDasharray="2 3"
          />
        )}
        <circle cx={activePt.x} cy={activePt.y} r="4.2" fill={color} stroke="var(--surface)" strokeWidth="1.8" />
      </svg>

      <div
        className="mono"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 10.5,
          color: "var(--muted)",
          marginTop: 4,
        }}
      >
        <span>{caption ?? `Samples: ${safePts.length}`}</span>
        <span>
          {hoverIdx !== null ? `#${hoverIdx + 1}: ${activePt.val}` : `Now ${last.val} · Avg ${avgVal} · Peak ${maxVal}`}
        </span>
      </div>
    </div>
  );
};
