/* Small canvas fireworks engine. launch(x, y) fires a rocket from the bottom to (x, y). */
const PALETTES = [
  ["#4ade80", "#5cc8ff", "#ffffff"],
  ["#ffd36b", "#fff1c9", "#ffb84d"],
  ["#ff4d4d", "#ffd36b", "#ffffff"],
  ["#5cc8ff", "#cdeeff", "#ffffff"],
  ["#4ade80", "#ffd36b", "#ffffff"],
];

import { canvasDpr } from "../lib/motion.js";

export function createFireworks(canvas) {
  const ctx = canvas.getContext("2d");
  const dpr = canvasDpr();
  let w = 0;
  let h = 0;
  let raf = null;
  const rockets = [];
  const sparks = [];

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width === w && r.height === h) return;
    w = r.width;
    h = r.height;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  const explode = (x, y, palette) => {
    const ring = Math.random() < 0.3;
    const n = ring ? 70 : 110;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
      const sp = ring ? 4.2 : 1 + Math.random() * 4.5;
      sparks.push({
        x, y, px: x, py: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0,
        max: 55 + Math.random() * 40,
        c: palette[Math.floor(Math.random() * palette.length)],
        glitter: Math.random() < 0.25,
      });
    }
  };

  const frame = () => {
    // fade the previous frame, which leaves soft trails
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";

    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.px = r.x;
      r.py = r.y;
      r.x += r.vx;
      r.y += r.vy;
      r.vy += 0.04;
      ctx.strokeStyle = "rgba(255,230,180,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r.px, r.py);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
      if (r.vy >= -0.5 || r.y <= r.ty) {
        explode(r.x, r.y, r.palette);
        rockets.splice(i, 1);
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life++;
      if (p.life > p.max) {
        sparks.splice(i, 1);
        continue;
      }
      p.px = p.x;
      p.py = p.y;
      p.vx *= 0.975;
      p.vy = p.vy * 0.975 + 0.045;
      p.x += p.vx;
      p.y += p.vy;
      const a = 1 - p.life / p.max;
      if (p.glitter && Math.random() < 0.5) continue;
      ctx.strokeStyle = p.c;
      ctx.globalAlpha = a;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(p.px, p.py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    if (rockets.length || sparks.length) raf = requestAnimationFrame(frame);
    else {
      ctx.clearRect(0, 0, w, h);
      raf = null;
    }
  };

  const launch = (tx, ty) => {
    const x0 = tx + (Math.random() - 0.5) * 160;
    const y0 = h + 10;
    // speed needed to reach the target height
    const vy = -Math.sqrt(2 * 0.04 * (y0 - ty)) - 0.6;
    const steps = Math.abs(vy / 0.04);
    rockets.push({ x: x0, y: y0, px: x0, py: y0, vx: (tx - x0) / steps, vy, ty, palette: PALETTES[Math.floor(Math.random() * PALETTES.length)] });
    if (!raf) raf = requestAnimationFrame(frame);
  };

  const random = () => launch(w * (0.15 + Math.random() * 0.7), h * (0.12 + Math.random() * 0.3));

  return {
    launch,
    random,
    destroy() {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    },
  };
}
