import * as React from "react";

// Password Icon: Circle with a keyhole cut out inside it
export function CustomPasswordIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="currentColor"
    >
      {/* Keyhole shape inside a circle */}
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 13.5c-1.1 0-2-.9-2-2 0-.74.4-1.39 1-1.73V8h2v3.77c.6.34 1 1 1 1.73 0 1.1-.9 2-2 2z" />
    </svg>
  );
}

// Note Icon: A wave line going up and down
export function CustomNoteIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 13.5c2-2.5 4.5-5.5 7.5-5.5s5 6.5 7.5 4 2.5-3.5 3-4" />
    </svg>
  );
}

// Credit Card Icon: Rounded card with a thick strip at the top and a small line
export function CustomCardIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M3 10h18" strokeWidth="2.2" />
      <path d="M7 14h2" />
    </svg>
  );
}

// Contact Icon: Spiral bound notebook with a profile avatar
export function CustomContactIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="6" y="4" width="13" height="16" rx="2" />
      {/* Spirals */}
      <path d="M3 7h3" />
      <path d="M3 12h3" />
      <path d="M3 17h3" />
      {/* User avatar */}
      <circle cx="12.5" cy="10" r="2" />
      <path d="M9 15.5c0-1.2 1-2.2 2.5-2.2s2.5 1 2.5 2.2" />
    </svg>
  );
}

// Documents/Identity Icon: Vertical card with clip loop and avatar photo
export function CustomIdentityIcon({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Lanyard loop */}
      <path d="M10 4.5c0-1 1-1.5 2-1.5s2 .5 2 1.5v1.5h-4z" />
      {/* Card body */}
      <rect x="6" y="6" width="12" height="14" rx="1.5" />
      {/* Profile avatar photo */}
      <circle cx="12" cy="11" r="1.5" />
      <path d="M9.5 15.5c0-1 1-1.8 2.5-1.8s2.5.8 2.5 1.8" />
      {/* Info lines */}
      <path d="M9 18h6" strokeWidth="1.5" />
    </svg>
  );
}
