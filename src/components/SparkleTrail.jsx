import { useEffect, useRef } from "react";
import { trail, reduceMotion, canvasDpr } from "../lib/motion.js";

/*
  The magic behind Santa's sleigh, drawn on one full-screen canvas:
  - a glowing comet ribbon that streams out behind the sleigh,
  - twinkling stars and golden dust that stay in the sky as the camera moves on.

  The film hands over the exact points the back of the sleigh passed through, sampled
  along the flight path (trail.points), so the trail always traces the real curve,
  however fast or slow you scroll. Everything is kept in scene units and drawn through
  the current camera, so dust stays where it was dropped while the world scrolls past.
*/
const GOLD = ["255,226,150", "255,244,214", "255,196,104"];
const ACCENT = ["255,128,128", "170,255,210", "160,215,255"];
const RIBBON_LIFE = 46; // frames a ribbon point lasts
const MAX_PARTS = 900;
const MAX_RIBBON = 240;

export default function SparkleTrail() {
  const ref = useRef(null);

  useEffect(() => {
    if (reduceMotion) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    let w = 0;
    let h = 0;
    let raf;
    const dpr = canvasDpr();
    const parts = []; // dust, in scene units
    const ribbon = []; // recent sleigh points [{x, y, age}], scene units
    let seen = -1;
    let drawn = false;
    let frame = 0;

    // sized from the element itself: on phones innerHeight changes as the address bar
    // slides, and a buffer that no longer matches the element stretches the drawing
    const resize = () => {
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      if (cw === w && ch === h) return;
      w = cw;
      h = ch;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const pick = (list) => list[(Math.random() * list.length) | 0];
    const emit = (x, y) => {
      const r = Math.random();
      const kind = r < 0.16 ? "star" : r < 0.3 ? "ember" : "dust";
      parts.push({
        kind,
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 0.5,
        vy: kind === "ember" ? -0.2 - Math.random() * 0.4 : (Math.random() - 0.4) * 1.1,
        life: 0,
        max: kind === "star" ? 70 + Math.random() * 60 : 60 + Math.random() * 50,
        size: kind === "star" ? 2.2 + Math.random() * 2.4 : 0.7 + Math.random() * 1.8,
        phase: Math.random() * 6.28,
        c: kind === "ember" || Math.random() < 0.12 ? pick(ACCENT) : pick(GOLD),
      });
    };

    const star = (x, y, s, a, c) => {
      // four-point twinkle: two thin tapered rays and a bright core
      ctx.fillStyle = `rgba(${c},${a})`;
      ctx.beginPath();
      ctx.moveTo(x - s * 3, y);
      ctx.quadraticCurveTo(x, y, x, y - s * 3);
      ctx.quadraticCurveTo(x, y, x + s * 3, y);
      ctx.quadraticCurveTo(x, y, x, y + s * 3);
      ctx.quadraticCurveTo(x, y, x - s * 3, y);
      ctx.fill();
      ctx.fillStyle = `rgba(${c},${a * 0.25})`;
      ctx.beginPath();
      ctx.arc(x, y, s * 2.2, 0, Math.PI * 2);
      ctx.fill();
    };

    const loop = () => {
      raf = requestAnimationFrame(loop);
      frame++;
      const moved = trail.v !== seen;
      // nothing moving and nothing left to fade: sleep
      if (!moved && !parts.length && !ribbon.length) {
        if (drawn) {
          ctx.clearRect(0, 0, w, h);
          drawn = false;
        }
        return;
      }
      seen = trail.v;
      drawn = true;

      // scene units -> screen pixels, through the current camera
      const { cam, px, ox, oy } = trail;
      const sx = (x) => (x - cam) * px + ox;
      const sy = (y) => y * px + oy;

      // 1. new points along the flight path since the last frame
      const pts = trail.points.splice(0);
      // a very fast scroll can hand over many points: keep the dust count steady
      const every = Math.max(1, Math.ceil(pts.length / 40));
      for (let i = 0; i < pts.length; i++) {
        ribbon.push({ x: pts[i].x, y: pts[i].y, age: 0 });
        if (i % every === 0) {
          emit(pts[i].x, pts[i].y);
          if (Math.random() < 0.6) emit(pts[i].x, pts[i].y);
        }
      }
      if (ribbon.length > MAX_RIBBON) ribbon.splice(0, ribbon.length - MAX_RIBBON);
      // touchdown: a spray of snow thrown up and back from the runners
      for (const b of trail.bursts.splice(0)) {
        for (let k = 0; k < 28; k++) {
          parts.push({
            kind: "snow",
            x: b.x + (Math.random() - 0.5) * 16,
            y: b.y - Math.random() * 4,
            vx: -0.4 - Math.random() * 1.6,
            vy: -0.8 - Math.random() * 1.8,
            life: 0,
            max: 55 + Math.random() * 35,
            size: 1.3 + Math.random() * 2.2,
            phase: 0,
            c: Math.random() < 0.3 ? "200,230,255" : "245,250,255",
          });
        }
      }

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const lw = Math.min(1, px);

      // 2. comet ribbon: wide soft glow, then a bright thin core, tapering with age
      for (const q of ribbon) q.age++;
      while (ribbon.length && ribbon[0].age > RIBBON_LIFE) ribbon.shift();
      for (let i = 1; i < ribbon.length; i++) {
        const a = ribbon[i - 1];
        const b = ribbon[i];
        // a big gap means the sleigh was hidden (behind the tree): break the ribbon there
        if (Math.abs(b.x - a.x) + Math.abs(b.y - a.y) > 80) continue;
        const k = 1 - b.age / RIBBON_LIFE; // 1 at the sleigh, 0 at the tail
        const wave = Math.sin(frame * 0.15 + i * 0.6) * 1.5 * (1 - k);
        ctx.beginPath();
        ctx.moveTo(sx(a.x), sy(a.y) + wave);
        ctx.lineTo(sx(b.x), sy(b.y) + wave);
        ctx.strokeStyle = `rgba(255,190,90,${0.2 * k})`;
        ctx.lineWidth = (6 + 22 * k) * lw;
        ctx.stroke();
        ctx.strokeStyle = `rgba(255,240,200,${0.8 * k * k})`;
        ctx.lineWidth = (1 + 4 * k) * lw;
        ctx.stroke();
      }

      // 3. dust, embers and twinkling stars
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life++;
        const x = sx(p.x);
        const y = sy(p.y);
        if (p.life > p.max || x < -60 || x > w + 60) {
          parts.splice(i, 1);
          continue;
        }
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.98;
        p.vy = p.kind === "ember" ? p.vy * 0.99 : p.vy + (p.kind === "snow" ? 0.05 : 0.01);
        const fade = 1 - p.life / p.max;
        const twinkle = 0.55 + 0.45 * Math.sin(p.life * 0.35 + p.phase);
        if (p.kind === "star") {
          star(x, y, p.size * (0.5 + 0.5 * fade), fade * twinkle, p.c);
          continue;
        }
        const s = p.size * (0.4 + fade);
        ctx.fillStyle = `rgba(${p.c},${fade * 0.2})`;
        ctx.beginPath();
        ctx.arc(x, y, s * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(${p.c},${fade * (p.kind === "ember" ? twinkle : 1)})`;
        ctx.beginPath();
        ctx.arc(x, y, s, 0, Math.PI * 2);
        ctx.fill();
      }
      if (parts.length > MAX_PARTS) parts.splice(0, parts.length - MAX_PARTS);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} className="trail" aria-hidden="true" />;
}
