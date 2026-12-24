import React from "react";

interface IconProps {
  size?: number;
  style?: React.CSSProperties;
}

/** Precision Thermal Dial vector mark (Clime Concept 1) */
export const SentinelLogo: React.FC<IconProps> = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 128 128" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="climeBg" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#232b3b" />
        <stop offset="52%" stopColor="#131823" />
        <stop offset="100%" stopColor="#0b0e15" />
      </linearGradient>
      <linearGradient id="climeRim" x1="64" y1="0" x2="64" y2="128" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="rgba(255,255,255,0.30)" />
        <stop offset="100%" stopColor="rgba(255,255,255,0.06)" />
      </linearGradient>
      <linearGradient id="climeArc" x1="28" y1="96" x2="100" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="48%" stopColor="#f59e0b" />
        <stop offset="82%" stopColor="#f97316" />
        <stop offset="100%" stopColor="#ef4444" />
      </linearGradient>
    </defs>
    <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#climeBg)" stroke="url(#climeRim)" strokeWidth="2.4" />
    <circle cx="64" cy="64" r="41" stroke="rgba(255,255,255,0.14)" strokeWidth="4.8" strokeDasharray="1.8 6.4" strokeLinecap="round" />
    <path d="M 33.5 91 A 41 41 0 1 1 99 42" stroke="url(#climeArc)" strokeWidth="9.6" strokeLinecap="round" />
    <circle cx="64" cy="64" r="17" fill="#0d111a" stroke="rgba(255,255,255,0.16)" strokeWidth="1.6" />
    <path d="M64 64 L84.5 47.5" stroke="#f97316" strokeWidth="4.4" strokeLinecap="round" />
    <circle cx="64" cy="64" r="5" fill="#f8fafc" />
  </svg>
);

export const AppKindIcon: React.FC<{ kind: string; size?: number }> = ({ kind, size = 22 }) => {
  switch (kind) {
    case "terminal":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#1b2230" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <path d="M6.8 9.2L10.3 12L6.8 14.8" stroke="#fbbf24" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="12.2" y1="14.8" x2="17.2" y2="14.8" stroke="#e2e8f0" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case "browser":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#172131" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <circle cx="12" cy="12" r="6.8" stroke="#38bdf8" strokeWidth="1.7" />
          <circle cx="12" cy="12" r="2.6" fill="#60a5fa" />
          <path d="M12 9.4H18" stroke="#f97316" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M9.6 13.4L6.6 8.2" stroke="#22c55e" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case "container":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#1e1b33" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <path d="M12 5.4L18 8.8L12 12.2L6 8.8L12 5.4Z" stroke="#a78bfa" strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M6 12.1L12 15.5L18 12.1" stroke="#818cf8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 15.3L12 18.6L18 15.3" stroke="#6366f1" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "editor":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#132238" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <path d="M9.2 8.2L5.6 12L9.2 15.8" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14.8 8.2L18.4 12L14.8 15.8" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="13.2" y1="7" x2="10.8" y2="17" stroke="#bae6fd" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "chat":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#12271f" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <path d="M6.5 11.4C6.5 8.8 8.9 6.8 12 6.8C15.1 6.8 17.5 8.8 17.5 11.4C17.5 14 15.1 16 12 16C11.1 16 10.2 15.8 9.4 15.5L6.8 16.7L7.5 14.3C6.9 13.5 6.5 12.5 6.5 11.4Z" stroke="#34d399" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect width="24" height="24" rx="6" fill="#1d2230" />
          <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" stroke="rgba(148,163,184,0.22)" />
          <rect x="7" y="7" width="10" height="10" rx="2.2" stroke="#94a3b8" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="1.8" fill="#94a3b8" />
        </svg>
      );
  }
};

export const IconThermo: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z" />
  </svg>
);

export const IconMemory: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="6" width="16" height="12" rx="2" />
    <path d="M8 10h8M8 14h5" />
  </svg>
);

export const IconCpu: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
  </svg>
);

export const IconDisk: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
    <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
  </svg>
);

export const IconBolt: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

export const IconClock: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15.5 14" />
  </svg>
);

export const IconActivity: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

export const IconLayers: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 17 12 22 22 17" />
    <polyline points="2 12 12 17 22 12" />
  </svg>
);

export const IconSpark: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
  </svg>
);

export const IconSliders: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <line x1="4" y1="7" x2="20" y2="7" />
    <circle cx="9" cy="7" r="2" fill="currentColor" />
    <line x1="4" y1="17" x2="20" y2="17" />
    <circle cx="15" cy="17" r="2" fill="currentColor" />
  </svg>
);

export const IconEye: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconShield: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </svg>
);

export const IconPause: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <polygon points="6 4 20 12 6 20 6 4" />
  </svg>
);

export const IconRefresh: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="23 4 23 10 17 10" />
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
  </svg>
);

export const IconTrash: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

export const IconSun: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
  </svg>
);

export const IconMoon: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

export const IconChevronRight: React.FC<IconProps> = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

export const IconXCircle: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <line x1="15" y1="9" x2="9" y2="15" />
    <line x1="9" y1="9" x2="15" y2="15" />
  </svg>
);

export const IconUpRight: React.FC<IconProps> = ({ size = 12 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="7" y1="17" x2="17" y2="7" />
    <polyline points="8 7 17 7 17 16" />
  </svg>
);
