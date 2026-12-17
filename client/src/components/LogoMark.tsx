import { useId } from "react";

/** Two overlapping chat bubbles on a violet → fuchsia tile. */
export function LogoMark({ className = "size-8" }: { className?: string }) {
  const gid = useId();
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill={`url(#${gid})`} />
      <g fill="#fff" fillOpacity=".45">
        <rect x="8" y="8" width="18" height="13" rx="3.5" />
        <path d="M11.5 19.5 10 25l6-5z" />
      </g>
      <g fill="#fff">
        <rect x="14" y="16" width="18" height="13" rx="3.5" />
        <path d="M24.5 27.5 30 33v-6z" />
      </g>
      <g fill="#a21caf">
        <circle cx="18.5" cy="22.5" r="1.4" />
        <circle cx="23" cy="22.5" r="1.4" />
        <circle cx="27.5" cy="22.5" r="1.4" />
      </g>
    </svg>
  );
}
