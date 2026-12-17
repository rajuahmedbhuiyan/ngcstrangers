import { useId } from "react";

/** Strangers that pop up around you, one after another. */
const STRANGERS = [
  { x: 38, y: 48, s: 1, delay: 0 },
  { x: 202, y: 40, s: 1.1, delay: 0.8 },
  { x: 212, y: 128, s: 0.9, delay: 1.6 },
  { x: 30, y: 134, s: 1.05, delay: 2.4 },
];

/** Animated picture for "Looking for a stranger": your chat bubble sends out waves and other bubbles answer. */
export function SearchingArt() {
  const id = useId();
  return (
    <svg viewBox="0 0 240 180" className="w-64 max-w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>

      {/* waves going out */}
      {[0, 1, 2].map((i) => (
        <circle
          key={i}
          cx="120"
          cy="90"
          r="84"
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="1.5"
          opacity="0.15"
          className="art-wave"
          style={{ animationDelay: `${i * -1.07}s` }}
        />
      ))}

      {/* strangers */}
      {STRANGERS.map((p) => (
        <g key={p.x} transform={`translate(${p.x} ${p.y}) scale(${p.s})`}>
          <path
            d={`M0 0 L${((120 - p.x) * 0.5) / p.s} ${((90 - p.y) * 0.5) / p.s}`}
            className="art-link stroke-violet-400"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="1 7"
            opacity="0"
            style={{ animationDelay: `${p.delay}s` }}
          />
          <g className="art-stranger" opacity="0.55" style={{ animationDelay: `${p.delay}s` }}>
            <path
              d="M-12 -15h24a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7h-2v7l-8-7h-14a7 7 0 0 1-7-7v-10a7 7 0 0 1 7-7z"
              className="fill-surface-2 stroke-line-strong"
            />
            <text y="2.5" textAnchor="middle" className="fill-accent-fg text-[15px] font-bold">
              ?
            </text>
          </g>
        </g>
      ))}

      {/* you */}
      <g className="art-you">
        <path
          d="M98 64h44a14 14 0 0 1 14 14v20a14 14 0 0 1-14 14h-27l-15 13v-13h-2a14 14 0 0 1-14-14v-20a14 14 0 0 1 14-14z"
          fill={`url(#${id})`}
        />
        {[106, 120, 134].map((cx, i) => (
          <circle
            key={cx}
            cx={cx}
            cy="88"
            r="4.2"
            fill="#fff"
            className="[animation:typing-dot_1.2s_ease-in-out_infinite]"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </g>
    </svg>
  );
}
