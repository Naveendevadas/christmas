/* Shared illustrated pieces for the hero and finale scenes. */

export function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Tier geometry of a fir tree: apex at (x, baseY - h), widest tier w across. */
export function treeTiers({ x, baseY, h, w, n = 5 }) {
  const trunk = h * 0.08;
  const apex = baseY - h;
  const body = h - trunk;
  return Array.from({ length: n }, (_, i) => {
    const bottom = apex + (body * (i + 1)) / n;
    const top = i === 0 ? apex : apex + (body * i) / n - (body / n) * 0.75;
    const hw = (w / 2) * (0.3 + (0.7 * (i + 1)) / n);
    return { top, bottom, hw, x };
  });
}

/* Random points inside the tree, for ornaments and lights. */
export function treePoints(geo, count, seed, inset = 0.82) {
  const tiers = treeTiers(geo);
  const r = seeded(seed);
  return Array.from({ length: count }, (_, k) => {
    // spread evenly from top to bottom so ornaments do not bunch up
    const i = Math.min(tiers.length - 1, Math.floor(((k + r() * 0.9) / count) * tiers.length));
    const t = tiers[i];
    const y = t.top + (t.bottom - t.top) * (0.45 + r() * 0.5);
    const half = t.hw * ((y - t.top) / (t.bottom - t.top)) * inset;
    return { x: t.x + (r() * 2 - 1) * half, y, r: r() };
  });
}

export function FirTree({ x, baseY, h, w, n = 5, dark = ["#0b3a22", "#0e4a2b", "#125a34", "#176b3e", "#1c7a46"], snow = true }) {
  const tiers = treeTiers({ x, baseY, h, w, n });
  const trunkW = w * 0.08;
  return (
    <g>
      <rect x={x - trunkW / 2} y={baseY - h * 0.12} width={trunkW} height={h * 0.12} fill="#3b2213" />
      {tiers.map((t, i) => {
        const k = 3 + i;
        let d = `M${x} ${t.top} L${x + t.hw} ${t.bottom}`;
        let snowD = `M${x + t.hw} ${t.bottom}`;
        for (let s = 0; s < k; s++) {
          const xa = x + t.hw - ((s + 1) * 2 * t.hw) / k;
          const xm = x + t.hw - ((s + 0.5) * 2 * t.hw) / k;
          d += ` Q${xm} ${t.bottom + 12} ${xa} ${t.bottom}`;
          snowD += ` Q${xm} ${t.bottom + 12} ${xa} ${t.bottom} Q${xm} ${t.bottom + 2} ${x + t.hw - (s * 2 * t.hw) / k} ${t.bottom - 6}`;
          snowD += ` M${xa} ${t.bottom}`;
        }
        d += " Z";
        return (
          <g key={i}>
            <path d={d} fill={dark[Math.min(i, dark.length - 1)]} />
            {/* shadow side */}
            <path d={`M${x} ${t.top} L${x - t.hw} ${t.bottom} L${x - t.hw * 0.1} ${t.bottom + 6} Z`} fill="#000" opacity="0.18" />
            {snow && <path d={snowD} fill="#eef3ff" opacity="0.9" />}
          </g>
        );
      })}
    </g>
  );
}

/* Points along a quadratic curve, for string lights. */
export function quadPoints(x0, y0, cx, cy, x1, y1, n) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    return { x: a * x0 + b * cx + c * x1, y: a * y0 + b * cy + c * y1 };
  });
}
