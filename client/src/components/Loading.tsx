import { useId } from "react";

/** Animated picture: two chat bubbles taking turns, one writing its lines, the other typing. */
function LoadingArt() {
  const id = useId();
  return (
    <svg viewBox="0 0 120 88" className="w-28 overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>

      {/* them */}
      <g className="load-bubble">
        <path
          d="M18 6h48a11 11 0 0 1 11 11v18a11 11 0 0 1-11 11h-33l-12 10v-10h-3a11 11 0 0 1-11-11v-18a11 11 0 0 1 11-11z"
          className="fill-surface-2 stroke-line-strong"
        />
        {["M21 20h40", "M21 32h24"].map((d, i) => (
          <path
            key={d}
            d={d}
            pathLength={1}
            strokeDasharray="1"
            strokeWidth="5"
            strokeLinecap="round"
            className="load-line fill-none stroke-violet-400/70"
            style={{ animationDelay: `${i * 220}ms` }}
          />
        ))}
      </g>

      {/* you */}
      <g className="load-bubble" style={{ animationDelay: "-1.2s" }}>
        <path
          d="M60 38h42a11 11 0 0 1 11 11v16a11 11 0 0 1-11 11h-2v9l-11-9h-29a11 11 0 0 1-11-11v-16a11 11 0 0 1 11-11z"
          fill={`url(#${id})`}
        />
        {[70, 81, 92].map((cx, i) => (
          <circle
            key={cx}
            cx={cx}
            cy="57"
            r="3.4"
            fill="#fff"
            className="[animation:typing-dot_1.2s_ease-in-out_infinite]"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </g>
    </svg>
  );
}

/** Shown while a chat or the saved chats load. Waits a moment before appearing, so quick loads don't flash it. */
export function Loading() {
  return (
    <div
      role="status"
      className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center [animation:fade-in_250ms_ease-out_150ms_backwards]"
    >
      <LoadingArt />
      <p className="text-sm font-medium text-muted">Loading…</p>
    </div>
  );
}
