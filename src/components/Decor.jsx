import { useMemo } from "react";

/* ---------- Falling snow ---------- */
export function Snowfall({ count = 70 }) {
  // Random values are created once, so flakes don't jump on re-render.
  // A few large, blurred "near" flakes give a camera depth-of-field feel.
  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const near = i % 9 === 0;
        return {
          left: Math.random() * 100,
          size: near ? 7 + Math.random() * 5 : 1.5 + Math.random() * 3,
          blur: near ? 3 : 0,
          duration: near ? 7 + Math.random() * 4 : 12 + Math.random() * 14,
          delay: -Math.random() * 25,
          drift: (Math.random() - 0.5) * 90,
          opacity: near ? 0.35 : 0.3 + Math.random() * 0.5,
        };
      }),
    [count]
  );

  return (
    <div className="xm-snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <span
          key={i}
          style={{
            left: `${f.left}%`,
            width: f.size,
            height: f.size,
            opacity: f.opacity,
            filter: f.blur ? `blur(${f.blur}px)` : undefined,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
            "--drift": `${f.drift}px`,
          }}
        />
      ))}
    </div>
  );
}


/* ---------- Santa hat that sits on the first letter ---------- */
export function SantaHat() {
  return (
    <svg className="xm-hat" viewBox="0 0 200 170" aria-hidden="true">
      <defs>
        <linearGradient id="hatG" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2333c" />
          <stop offset="1" stopColor="#a30d14" />
        </linearGradient>
        <radialGradient id="furG" cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d9dde5" />
        </radialGradient>
      </defs>
      <path d="M 60 128 C 66 60, 115 14, 152 24 C 182 34, 190 82, 186 128 Z" fill="url(#hatG)" />
      <path d="M 100 38 C 62 46, 36 74, 28 108 L 52 114 C 62 86, 86 66, 118 56 Z" fill="url(#hatG)" />
      <circle cx="30" cy="114" r="20" fill="url(#furG)" />
      <rect x="44" y="116" width="156" height="40" rx="20" fill="url(#furG)" />
    </svg>
  );
}

