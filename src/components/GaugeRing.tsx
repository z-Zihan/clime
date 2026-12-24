import React from "react";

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
  const stroke = size >= 100 ? 8 : 6;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(3, Math.min(100, score));
  const offset = c * (1 - clamped / 100);
  const col = severityColor(score);

  return (
    <div style={{ position: "relative", width: size, height: size, display: "grid", placeItems: "center", flexShrink: 0 }}>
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

export const TrendSparkline: React.FC<{ points: number[]; color: string; height?: number }> = ({
  points,
  color,
  height = 68,
}) => {
  const safePts = points.length >= 2 ? points : [10, points[0] ?? 10];
  const w = 440;
  const step = (w - 8) / (safePts.length - 1);
  const coords = safePts.map((v, i) => ({
    x: +(4 + i * step).toFixed(1),
    y: +(height - 8 - (Math.max(0, Math.min(100, v)) / 100) * (height - 16)).toFixed(1),
  }));
  const poly = coords.map((p) => `${p.x},${p.y}`).join(" ");
  const area = `4,${height - 8} ${poly} ${(w - 4).toFixed(1)},${height - 8}`;
  const last = coords[coords.length - 1];
  const gradId = `grad_${height}_${safePts.length}`;

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.26" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#${gradId})`} />
      <polyline
        points={poly}
        fill="none"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="3.8" fill={color} stroke="var(--surface)" strokeWidth="1.6" />
    </svg>
  );
};
