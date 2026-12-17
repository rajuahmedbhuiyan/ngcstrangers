/** A little alien that floats, blinks and waves. Used for "Developed by" in the footer. */
export function Alien({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 72" role="img" aria-label="an alien" className={`overflow-visible ${className ?? ""}`}>
      <defs>
        <linearGradient id="alien-skin" x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#a7f3d0" />
          <stop offset="1" stopColor="#34d399" />
        </linearGradient>
        <linearGradient id="alien-suit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>

      <ellipse cx="32" cy="70" rx="13" ry="2" className="alien-shadow fill-fg" opacity="0.18" />

      <g className="alien-float">
        {/* arms: the right one waves */}
        <path d="M23 52q-7 1-8 8" fill="none" stroke="#34d399" strokeWidth="4" strokeLinecap="round" />
        <path
          d="M41 52q8 0 11-9"
          fill="none"
          stroke="#34d399"
          strokeWidth="4"
          strokeLinecap="round"
          className="alien-wave"
        />
        {/* body */}
        <path d="M22 65v-9a10 10 0 0 1 20 0v9a2 2 0 0 1-2 2H24a2 2 0 0 1-2-2z" fill="url(#alien-suit)" />

        <g className="alien-head">
          {/* antennae */}
          <path
            d="M23 14q-2-6-7-8M41 14q2-6 7-8"
            fill="none"
            stroke="#34d399"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="15.5" cy="5.5" r="3.5" fill="#e879f9" className="alien-glow" />
          <circle
            cx="48.5"
            cy="5.5"
            r="3.5"
            fill="#e879f9"
            className="alien-glow"
            style={{ animationDelay: "-0.8s" }}
          />
          {/* head */}
          <path d="M32 9c13 0 21 8 21 18 0 11-12 23-21 23S11 38 11 27C11 17 19 9 32 9z" fill="url(#alien-skin)" />
          {/* eyes */}
          <g className="alien-eyes">
            <ellipse cx="22.5" cy="28" rx="5.5" ry="8" transform="rotate(-24 22.5 28)" fill="#14141f" />
            <ellipse cx="41.5" cy="28" rx="5.5" ry="8" transform="rotate(24 41.5 28)" fill="#14141f" />
            <circle cx="21" cy="24.5" r="1.8" fill="#fff" />
            <circle cx="40" cy="24.5" r="1.8" fill="#fff" />
          </g>
          <path d="M28.5 41q3.5 3 7 0" fill="none" stroke="#065f46" strokeWidth="2" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}
