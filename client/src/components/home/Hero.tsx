const INK = "#17122b";
const RED = "#ef3b36";
const GREEN = "#16a35a";
const METAL = "#f5f3ff";

/** The flag's outline: two soft waves, so it already looks windblown before it moves. */
const band = (y: number, h: number) => `M62 ${y}q6-3 12 0t12 0v${h}q-6 3-12 0t-12 0z`;

/** The water blaster's nozzle, where every squirt starts. */
const NOZZLE = { x: 49, y: 52 };

/** The three squirts: where each one hits the screen, and how big the splash is. */
const SQUIRTS = [
  { x: 64, y: 30, size: 1.25 },
  { x: 14, y: 34, size: 1.25 },
  { x: 38, y: 38, size: 2 },
].map((q, i) => ({
  ...q,
  style: {
    animationDelay: `${i * 0.43}s`,
    "--from-x": `${((NOZZLE.x - q.x) / q.size).toFixed(1)}px`,
    "--from-y": `${((NOZZLE.y - q.y) / q.size).toFixed(1)}px`,
  } as React.CSSProperties,
}));

/** A round splash around 0,0: long and short arms, joined by smooth curves. */
const SPLASH = (() => {
  const arms = [16, 8.5, 13, 8, 15, 9, 12, 8, 16, 8.5, 13.5, 8, 15, 9];
  const at = arms.map((len, i) => {
    const a = (i / arms.length) * 2 * Math.PI;
    return [len * Math.cos(a), len * Math.sin(a)];
  });
  const half = (i: number) => {
    const [p, q] = [at[i % at.length], at[(i + 1) % at.length]];
    return `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  };
  return `M${half(at.length - 1)}${at.map(([x, y], i) => `Q${x.toFixed(1)} ${y.toFixed(1)} ${half(i)}`).join("")}z`;
})();

/**
 * The logo on the home page: a cartoon robot with a keffiyeh around its neck. It squirts the screen three times with a
 * toy water blaster, pulls out the flag of Palestine and holds that pose, fist up, before starting over.
 * The timing is in globals.css. Without animations it simply stands in the final pose.
 */
export function Hero({ className }: { className?: string }) {
  return (
    <svg viewBox="-5 -3 94 84" aria-hidden className={`overflow-visible ${className ?? ""}`}>
      <defs>
        <linearGradient id="hero-hoodie" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#c026d3" />
        </linearGradient>
        <linearGradient id="hero-metal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={METAL} />
          <stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
        <pattern id="hero-net" width="4.6" height="4.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="4.6" height="4.6" fill="#fff" />
          <path d="M0 0h4.6M0 0v4.6" stroke={INK} strokeWidth="1.7" />
        </pattern>
      </defs>

      <ellipse cx="30" cy="79" rx="16" ry="2" className="hero-shadow fill-fg" opacity="0.2" />

      <g className="hero" stroke={INK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        {/* flag, and the arm that holds it */}
        <g className="hero-flag">
          <path d="M61 8v62" strokeWidth="4.4" />
          <path d="M61 8v62" stroke="#fbbf24" strokeWidth="1.8" />
          <g className="hero-wind">
            {/* a light rim, or the black stripe gets lost on the dark theme */}
            <path d={band(9, 18)} stroke="#fff" strokeOpacity="0.6" strokeWidth="5" />
            <path d={band(9, 18)} strokeWidth="2.8" />
            <g stroke="none">
              <path d={band(9, 6)} fill="#111" />
              <path d={band(15, 6)} fill="#fff" />
              <path d={band(21, 6)} fill={GREEN} />
              <path d="M62 9l11 9-11 9z" fill={RED} />
            </g>
          </g>
          <path d="M40 60q12 5 19-4" fill="none" strokeWidth="8.4" />
          <path d="M40 60q12 5 19-4" fill="none" stroke="#a855f7" strokeWidth="4.8" />
          <rect x="56" y="48.5" width="9.5" height="9" rx="4" fill={METAL} />
          <path d="M60.5 51.5h4.5M60.5 54.5h4.5" strokeWidth="1.2" />
        </g>

        {/* loose end of the keffiyeh, blowing behind */}
        <path d="M17 49Q8 44-1 50l2 9q8-5 16-1z" fill="url(#hero-net)" className="hero-tail" />

        {/* shoes, jeans, hoodie */}
        <path d="M21 66h8v8h-8zM31 66h8v8h-8z" fill="#3b4a8c" />
        <path d="M18.5 78a4 4 0 0 1 4-4.5H29V78zM41.5 78a4 4 0 0 0-4-4.5H31V78z" fill="#fff" />
        <path d="M18 66v-8a12 12 0 0 1 24 0v8a3 3 0 0 1-3 3H21a3 3 0 0 1-3-3z" fill="url(#hero-hoodie)" />

        <g className="hero-head">
          {/* antenna, ears, head */}
          <path d="M30 10V3" strokeWidth="4.6" />
          <path d="M30 10V3" stroke="#a78bfa" strokeWidth="1.8" />
          <circle cx="30" cy="1.5" r="3" fill="#34d399" className="alien-glow" />
          <rect x="7.5" y="22" width="8" height="13" rx="3.5" fill="#8b5cf6" />
          <rect x="44.5" y="22" width="8" height="13" rx="3.5" fill="#8b5cf6" />
          <rect x="11" y="9" width="38" height="38" rx="14" fill="url(#hero-metal)" />
          <path d="M18 15q4-3 10-3" fill="none" stroke="#fff" strokeWidth="2.4" />
          {/* visor and eyes */}
          <rect x="15.5" y="18.5" width="29" height="17" rx="8" fill={INK} stroke="none" />
          <g className="hero-eyes" stroke="none">
            <ellipse cx="24" cy="27.5" rx="4" ry="5.2" fill="#5eead4" />
            <ellipse cx="36" cy="27.5" rx="4" ry="5.2" fill="#5eead4" />
            <circle cx="25.5" cy="26.8" r="1.4" fill="#fff" />
            <circle cx="37.5" cy="26.8" r="1.4" fill="#fff" />
          </g>
          {/* determined brows */}
          <path d="M18.5 19.6l9.3 4M41.5 19.6l-9.3 4" strokeWidth="3.8" />
          <path d="M26 40.5q4.5 2.8 8-.6" fill="none" className="hero-smile" />
          <ellipse cx="30" cy="40.8" rx="3.6" ry="2.7" fill="#7f1d1d" strokeWidth="1.6" className="hero-shout" />
        </g>

        {/* keffiyeh: wrapped around the neck, with the point down the chest */}
        <path d="M15 51h30L31.5 66q-1.5 1.6-3 0z" fill="url(#hero-net)" />
        <path d="M13.5 47.5Q30 55 46.5 47.5q2 4-.5 8.5-16 7.5-32 0-2.5-4.5-.5-8.5z" fill="url(#hero-net)" />

        {/* the fist that ends up in the air */}
        <g className="hero-fist">
          <path d="M20 60Q8 61 4 50" fill="none" strokeWidth="8.4" />
          <path d="M20 60Q8 61 4 50" fill="none" stroke="#a855f7" strokeWidth="4.8" />
          <rect x="-3" y="36.5" width="12" height="11.5" rx="4" fill={METAL} />
          <path d="M1 37.3v3.8M4.3 37.3v3.8M-2 43.7h6" strokeWidth="1.3" />
        </g>

        {/* the water blaster, seen from the front: a toy, in toy colours */}
        <g className="hero-blaster">
          <path d="M40 60q5 4 8 1" fill="none" strokeWidth="8.4" />
          <path d="M40 60q5 4 8 1" fill="none" stroke="#a855f7" strokeWidth="4.8" />
          <rect x="42" y="36" width="14" height="10" rx="4.5" fill="#7dd3fc" />
          <path d="M44 41.5h10" stroke="#fff" strokeWidth="1.4" />
          <rect x="39.5" y="44" width="19" height="15" rx="5.5" fill="#fde047" />
          <rect x="44.5" y="57.5" width="9" height="9" rx="3.5" fill={METAL} />
          <path d="M45.5 60.7h5M45.5 63.6h5" strokeWidth="1.2" />
          <circle cx={NOZZLE.x} cy={NOZZLE.y} r="5.2" fill="#fb923c" />
          <circle cx={NOZZLE.x} cy={NOZZLE.y} r="2" fill="#0ea5e9" strokeWidth="1.4" />
        </g>

        {/* water, straight at whoever is looking */}
        {SQUIRTS.map(({ x, y, size, style }) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${size})`} strokeWidth="1.3">
            <circle r="7" fill="#38bdf8" className="hero-jet" style={style} />
            <g className="hero-splash" style={style}>
              <path d={SPLASH} fill="#38bdf8" />
              <path d="M-5 10.5v6M4 10v9" stroke="#38bdf8" strokeWidth="3" />
              <circle cx="15" cy="-12" r="2" fill="#7dd3fc" />
              <circle cx="-15.5" cy="-10" r="1.6" fill="#7dd3fc" />
              <circle cx="-13" cy="13" r="2" fill="#7dd3fc" />
              <path d="M-6.5-2.5q1-4.5 6-5" fill="none" stroke="#fff" strokeWidth="2.2" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}
