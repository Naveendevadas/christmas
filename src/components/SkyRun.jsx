import { useEffect, useRef, useState } from "react";
import { setGameOpen } from "../lib/motion.js";
import { familyApi, familyCode, saveName, savedName } from "../lib/family.js";
import "./SkyRun.css";

/*
  Santa's Sky Run: a three-lane sleigh runner, seen from behind the sleigh.
  The world is drawn on one canvas with a simple perspective projection:
  x = lane offset, y = height above the snow, z = distance ahead of Santa.

  Controls: left/right change lane, up hops over a rooftop, down dives under
  a string of lights. Swipes do the same on phones.
*/

const LANE = 2.2; // world units between lanes
const FAR = 95; // spawn distance
const CAM = { y: 4.6, z: -6.5 }; // camera height and distance behind Santa
const CRUISE = 0.95; // Santa's normal flying height
const BEST_KEY = "xmas-run-best";
const START_SPEED = 20;
const MAX_SPEED = 52;
const LIVES = 3;

const GIFT_COLORS = [
  ["#e23b3b", "#ffd36b"],
  ["#2f9e5b", "#fff3e6"],
  ["#3a7bd5", "#ffd36b"],
  ["#c04fd0", "#fff3e6"],
];

const readBest = () => {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
};
const saveBest = (v) => {
  try {
    localStorage.setItem(BEST_KEY, String(v));
  } catch {
    /* private mode: best score lasts for this visit */
  }
};

/* ---------------- the game engine (plain canvas, no React per frame) ---------------- */
function createGame(canvas, events) {
  const ctx = canvas.getContext("2d");
  let W = 0;
  let H = 0;
  let S = 0; // projection scale
  let horizon = 0;
  let dpr = 1;
  const stars = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random() * 0.9, r: Math.random() * 1.3 + 0.3, p: Math.random() * 6 }));

  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // phones in portrait get a wider view so the lanes still fill the screen
    S = Math.min(W * (W < H ? 1 : 0.78), H * 1.05);
    // put Santa about three quarters of the way down, whatever the screen shape
    const santaDrop = ((CAM.y - CRUISE) * S) / -CAM.z;
    horizon = Math.max(H * 0.3, Math.min(H * 0.45, H * 0.78 - santaDrop));
  };
  resize();

  // world -> screen. Returns null behind the camera.
  const proj = (x, y, z) => {
    const dz = z - st.camZ;
    if (dz < 0.4) return null;
    const f = S / dz;
    return { x: W / 2 + (x - st.camX) * f, y: horizon + (CAM.y - y) * f, f };
  };

  const st = {
    mode: "ready", // ready | play | over
    t: 0,
    speed: START_SPEED,
    dist: 0,
    score: 0,
    gifts: 0,
    lives: LIVES,
    lane: 0, // -1, 0, 1
    x: 0,
    y: CRUISE,
    vy: 0,
    dive: 0, // seconds of dive left
    hurt: 0, // seconds of flicker left (cannot be hit)
    shake: 0,
    camX: 0,
    camZ: CAM.z,
    nextRow: 30,
    objs: [], // obstacles and pickups
    fx: [], // sparkles and snow puffs
    pops: [], // floating "+10" texts
    tilt: 0,
    delivered: 0, // gifts dropped into lit chimneys
    boost: 0, // seconds of golden-bell boost left
    nextBell: 16, // earliest time the next bell may appear
    drops: [], // gifts falling into chimneys
  };

  const reset = () => {
    Object.assign(st, { t: 0, speed: START_SPEED, dist: 0, score: 0, gifts: 0, lives: LIVES, lane: 0, x: 0, y: CRUISE, vy: 0, dive: 0, hurt: 0, shake: 0, camX: 0, nextRow: 34, objs: [], fx: [], pops: [], tilt: 0, delivered: 0, boost: 0, nextBell: 16, drops: [] });
  };

  /* ---- spawning: one row at a time, always leaving at least one open lane ---- */
  const spawnRow = (z) => {
    const lanes = [-1, 0, 1];
    const open = lanes[(Math.random() * 3) | 0];
    const level = Math.min(1, st.t / 90); // 0 -> 1 over the first minute and a half
    const blocked = lanes.filter((l) => l !== open && Math.random() < 0.55 + level * 0.35);
    for (const l of blocked) {
      const r = Math.random();
      const kind = r < 0.38 ? "tree" : r < 0.72 ? "roof" : "lights";
      // some rooftops have a lit chimney: hop over it to drop a gift in
      st.objs.push({ kind, lane: l, z, hit: false, lit: kind === "roof" && Math.random() < 0.45 });
    }
    // rewards: a trail of stars in the open lane, sometimes a gift, stars over rooftops
    if (st.t > st.nextBell && Math.random() < 0.5) {
      st.objs.push({ kind: "bell", lane: open, z, y: CRUISE + 0.35, got: false });
      st.nextBell = st.t + 20 + Math.random() * 12;
    } else if (Math.random() < 0.7) {
      const n = 4 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) st.objs.push({ kind: "star", lane: open, z: z - 6 + i * 2.2, y: CRUISE + 0.25, got: false });
    } else {
      const c = GIFT_COLORS[(Math.random() * GIFT_COLORS.length) | 0];
      st.objs.push({ kind: "gift", lane: open, z, y: CRUISE + 0.3, c, got: false });
    }
    for (const o of st.objs) {
      if (o.kind === "roof" && o.z === z && !o.lit && Math.random() < 0.35) {
        for (let i = -1; i <= 1; i++) st.objs.push({ kind: "star", lane: o.lane, z: z + i * 1.6, y: 2.75 - Math.abs(i) * 0.35, got: false });
      }
    }
  };

  /* ---- controls ---- */
  const move = (d) => {
    if (st.mode !== "play") return;
    const next = Math.max(-1, Math.min(1, st.lane + d));
    if (next !== st.lane) {
      st.lane = next;
      st.tilt = d;
    }
  };
  const hop = () => {
    if (st.mode !== "play") return;
    if (st.y <= CRUISE + 0.05 && st.dive <= 0) st.vy = 7.4;
  };
  const dive = () => {
    if (st.mode !== "play") return;
    if (st.vy > 0) st.vy = -6; // cut a hop short
    st.dive = 0.75;
  };

  /* ---- update ---- */
  const burst = (x, y, z, color, n = 10, up = 1) => {
    for (let i = 0; i < n; i++) {
      st.fx.push({ x, y, z, vx: (Math.random() - 0.5) * 3, vy: (Math.random() * 2 + 0.5) * up, vz: (Math.random() - 0.5) * 2, life: 0, max: 0.5 + Math.random() * 0.4, c: color });
    }
  };

  const update = (dt) => {
    st.t += dt;
    if (st.mode === "play") {
      st.speed = Math.min(MAX_SPEED, START_SPEED + st.t * 0.32);
      const dz = st.speed * (st.boost > 0 ? 1.45 : 1) * dt;
      st.boost = Math.max(0, st.boost - dt);
      for (const d of st.drops) d.tz -= dz; // the chimney keeps moving
      st.dist += dz;
      st.score += dz * 0.5;
      // rows come closer together as the speed rises
      st.nextRow -= dz;
      if (st.nextRow <= 0) {
        spawnRow(FAR);
        st.nextRow = Math.max(15, 26 - st.t * 0.08) + Math.random() * 6;
      }
      for (const o of st.objs) o.z -= dz;
    }

    // Santa: glide between lanes, hop and dive
    const tx = st.lane * LANE;
    st.x += (tx - st.x) * Math.min(1, dt * 12);
    st.tilt *= Math.pow(0.02, dt);
    if (st.dive > 0) {
      st.dive -= dt;
      st.y += (0.22 - st.y) * Math.min(1, dt * 14);
    } else if (st.vy !== 0 || st.y > CRUISE + 0.001) {
      st.vy -= 18 * dt;
      st.y += st.vy * dt;
      if (st.y <= CRUISE) {
        st.y = CRUISE;
        st.vy = 0;
      }
    } else {
      st.y += (CRUISE - st.y) * Math.min(1, dt * 8);
    }
    st.hurt = Math.max(0, st.hurt - dt);
    st.shake = Math.max(0, st.shake - dt);
    st.camX += (st.x * 0.55 - st.camX) * Math.min(1, dt * 6);

    // collisions with whatever is level with Santa now
    if (st.mode === "play") {
      for (const o of st.objs) {
        if (Math.abs(o.z) > 0.9 || Math.abs(o.lane * LANE - st.x) > 1.0) continue;
        if (o.kind === "star" || o.kind === "gift" || o.kind === "bell") {
          if (!o.got && Math.abs(o.y - st.y) < 1.1) {
            o.got = true;
            if (o.kind === "bell") {
              st.boost = 5;
              burst(o.lane * LANE, o.y, o.z, "255,215,90", 30);
              st.pops.push({ x: o.lane * LANE, y: o.y + 0.7, z: o.z, text: "Reindeer boost!", life: 0 });
              events.sound?.("bell");
              continue;
            }
            const pts = (o.kind === "gift" ? 50 : 10) * (st.boost > 0 ? 2 : 1);
            st.score += pts;
            if (o.kind === "gift") st.gifts++;
            burst(o.lane * LANE, o.y, o.z, o.kind === "gift" ? "255,211,107" : "255,240,190", o.kind === "gift" ? 18 : 8);
            st.pops.push({ x: o.lane * LANE, y: o.y + 0.6, z: o.z, text: `+${pts}`, life: 0 });
            events.sound?.(o.kind);
          }
          continue;
        }
        if (o.hit) continue;
        const clear = (o.kind === "roof" && st.y > 1.75) || (o.kind === "lights" && st.y < 0.5);
        if (clear) {
          // over a lit chimney: drop a gift down it
          if (o.lit && !o.delivered) {
            o.delivered = true;
            st.delivered++;
            const pts = 100 * (st.boost > 0 ? 2 : 1);
            st.score += pts;
            const c = GIFT_COLORS[(Math.random() * GIFT_COLORS.length) | 0];
            st.drops.push({ x0: st.x, y0: st.y - 0.2, z0: 0.3, tx: o.lane * LANE + 0.45, tz: o.z, life: 0, c });
            st.pops.push({ x: o.lane * LANE, y: 2.6, z: o.z + 0.5, text: `+${pts} Delivered!`, life: 0 });
            events.sound?.("deliver");
          }
          continue;
        }
        if (st.boost > 0) {
          // the golden bell makes the sleigh smash straight through
          o.hit = true;
          o.smashed = true;
          st.score += 20;
          burst(o.lane * LANE, 1.2, o.z, o.kind === "tree" ? "120,200,140" : "255,240,220", 26);
          st.shake = 0.15;
          events.sound?.("smash");
          continue;
        }
        if (st.hurt > 0) continue;
        o.hit = true;
        events.sound?.("hit");
        st.lives--;
        st.hurt = 1.6;
        st.shake = 0.35;
        burst(st.x, st.y + 0.4, 0.5, "235,245,255", 22);
        events.hit?.(st.lives);
        if (st.lives <= 0) {
          st.mode = "over";
          events.sound?.("over");
          events.over?.({ score: Math.floor(st.score), gifts: st.gifts, delivered: st.delivered, dist: Math.floor(st.dist), ms: Math.round(st.t * 1000) });
        }
      }
    }
    st.objs = st.objs.filter((o) => o.z > -4 && !(o.got && o.z < 2));

    // little particles
    for (const p of st.fx) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt - (st.mode === "play" ? st.speed * dt * 0.6 : 0);
      p.vy -= 4 * dt;
    }
    st.fx = st.fx.filter((p) => p.life < p.max);
    for (const p of st.pops) {
      p.life += dt;
      p.y += dt * 1.4;
    }
    st.pops = st.pops.filter((p) => p.life < 0.8);
    for (const d of st.drops) {
      d.life += dt;
      if (d.life > 0.45 && !d.done) {
        d.done = true;
        burst(d.tx, 1.8, d.tz, "255,211,107", 16);
      }
    }
    st.drops = st.drops.filter((d) => d.life < 0.5);
    // runner sparkle trail
    if (Math.random() < 0.9) st.fx.push({ x: st.x + (Math.random() - 0.5) * 1.2, y: st.y - 0.1, z: -0.6, vx: (Math.random() - 0.5) * 0.6, vy: Math.random() * 0.4, vz: -2 - Math.random() * 2, life: 0, max: 0.6, c: Math.random() < 0.5 ? "255,211,107" : "255,240,200" });
  };

  /* ---------------- drawing ---------------- */
  const sky = () => {
    const g = ctx.createLinearGradient(0, 0, 0, horizon + 40);
    g.addColorStop(0, "#070a1f");
    g.addColorStop(0.6, "#151a45");
    g.addColorStop(1, "#3a2f62");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon + 40);
    for (const s of stars) {
      const a = 0.45 + 0.4 * Math.sin(st.t * 2 + s.p);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.fillRect(s.x * W, s.y * horizon, s.r, s.r);
    }
    // moon
    const mx = W * 0.78 - st.camX * 6;
    const my = horizon * 0.32;
    const mr = Math.min(W, H) * 0.07;
    const halo = ctx.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 3);
    halo.addColorStop(0, "rgba(220,225,255,0.25)");
    halo.addColorStop(1, "rgba(220,225,255,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - mr * 3, my - mr * 3, mr * 6, mr * 6);
    ctx.fillStyle = "#e9e6f5";
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    // far hills on the horizon
    ctx.fillStyle = "#2a2350";
    ctx.beginPath();
    ctx.moveTo(0, horizon + 2);
    for (let i = 0; i <= 12; i++) {
      const x = (i / 12) * W;
      ctx.lineTo(x, horizon - 18 - Math.sin(i * 1.7 + 1) * 14 - (i % 3) * 6);
    }
    ctx.lineTo(W, horizon + 2);
    ctx.fill();
  };

  const ground = () => {
    const g = ctx.createLinearGradient(0, horizon, 0, H);
    g.addColorStop(0, "#5b5f9a");
    g.addColorStop(0.35, "#9aa3d6");
    g.addColorStop(1, "#dfe6ff");
    ctx.fillStyle = g;
    ctx.fillRect(0, horizon, W, H - horizon);
    // lane guides: glowing ice ribbons running into the distance
    const step = 4;
    const off = st.dist % step;
    for (const edge of [-1.5, -0.5, 0.5, 1.5]) {
      for (let z = -off + 1; z < FAR; z += step) {
        const a = proj(edge * LANE, 0, z);
        const b = proj(edge * LANE, 0, z + step * 0.5);
        if (!a || !b) continue;
        const fade = 1 - z / FAR;
        ctx.strokeStyle = `rgba(255,255,255,${0.5 * fade})`;
        ctx.lineWidth = Math.max(1, a.f * 0.05);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  };

  // houses along both sides of the run, for a sense of speed
  const HOUSE_GAP = 9;
  const sideHouse = (side, z, seed) => {
    const x = side * (LANE * 2.6 + (seed % 3) * 0.6);
    const w = 2.4 + (seed % 2) * 0.8;
    const h = 1.6 + (seed % 3) * 0.4;
    const base = [proj(x - w / 2, 0, z), proj(x + w / 2, 0, z)];
    const top = [proj(x - w / 2, h, z), proj(x + w / 2, h, z)];
    const peak = proj(x, h + 1.1, z);
    if (!base[0] || !base[1] || !top[0] || !peak) return;
    const fade = Math.max(0, 1 - z / FAR);
    ctx.globalAlpha = Math.min(1, fade * 1.6);
    ctx.fillStyle = ["#5a2f3b", "#2f3f5f", "#4a3a2a"][seed % 3];
    ctx.fillRect(top[0].x, top[0].y, top[1].x - top[0].x, base[0].y - top[0].y);
    ctx.fillStyle = "#f4f6ff";
    ctx.beginPath();
    ctx.moveTo(top[0].x - (top[1].x - top[0].x) * 0.08, top[0].y);
    ctx.lineTo(peak.x, peak.y);
    ctx.lineTo(top[1].x + (top[1].x - top[0].x) * 0.08, top[1].y);
    ctx.fill();
    // two warm windows
    const ww = (top[1].x - top[0].x) * 0.2;
    const wy = top[0].y + (base[0].y - top[0].y) * 0.3;
    ctx.fillStyle = "#ffd36b";
    ctx.fillRect(top[0].x + ww * 0.8, wy, ww, ww);
    ctx.fillRect(top[1].x - ww * 1.8, wy, ww, ww);
    ctx.globalAlpha = 1;
  };

  const tree = (o) => {
    const x = o.lane * LANE;
    const b = proj(x, 0, o.z);
    if (!b) return;
    const u = b.f;
    ctx.fillStyle = "#4a2e1c";
    ctx.fillRect(b.x - u * 0.12, b.y - u * 0.5, u * 0.24, u * 0.5);
    for (let i = 0; i < 3; i++) {
      const y0 = b.y - u * (0.35 + i * 0.85);
      const hw = u * (0.95 - i * 0.24);
      ctx.fillStyle = i % 2 ? "#1f6b45" : "#185a3a";
      ctx.beginPath();
      ctx.moveTo(b.x - hw, y0);
      ctx.lineTo(b.x, y0 - u * 1.25);
      ctx.lineTo(b.x + hw, y0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(240,246,255,0.9)";
      ctx.beginPath();
      ctx.ellipse(b.x, y0, hw * 0.92, u * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#ffd36b";
    star5(b.x, b.y - u * 2.95, u * 0.16);
  };

  const roof = (o) => {
    const x = o.lane * LANE;
    const w = 1.9;
    const l = proj(x - w / 2, 0, o.z);
    const r = proj(x + w / 2, 0, o.z);
    const tl = proj(x - w / 2, 0.95, o.z);
    const pk = proj(x, 1.55, o.z);
    if (!l || !r || !tl || !pk) return;
    const u = l.f;
    // house front
    ctx.fillStyle = "#7a3340";
    ctx.fillRect(l.x, tl.y, r.x - l.x, l.y - tl.y);
    ctx.fillStyle = "#ffd36b";
    ctx.fillRect(l.x + (r.x - l.x) * 0.38, tl.y + (l.y - tl.y) * 0.35, (r.x - l.x) * 0.24, (l.y - tl.y) * 0.4);
    // snowy roof
    ctx.fillStyle = "#f4f6ff";
    ctx.beginPath();
    ctx.moveTo(l.x - u * 0.15, tl.y);
    ctx.lineTo(pk.x, pk.y);
    ctx.lineTo(r.x + u * 0.15, tl.y);
    ctx.closePath();
    ctx.fill();
    // chimney with a wisp of smoke (a lit one glows and waits for a gift)
    const c = proj(x + 0.45, 1.7, o.z);
    if (c && o.lit) {
      const glow = o.delivered ? 0.9 : 0.45 + 0.3 * Math.sin(st.t * 6);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, u * 0.9);
      g.addColorStop(0, `rgba(255,200,90,${glow})`);
      g.addColorStop(1, "rgba(255,200,90,0)");
      ctx.fillStyle = g;
      ctx.fillRect(c.x - u * 0.9, c.y - u * 0.9, u * 1.8, u * 1.8);
      ctx.fillStyle = "#8a4a3a";
      ctx.fillRect(c.x - u * 0.13, c.y, u * 0.26, u * 0.45);
      ctx.fillStyle = "#ffcf5a";
      ctx.fillRect(c.x - u * 0.13, c.y - u * 0.04, u * 0.26, u * 0.08);
      if (!o.delivered) {
        // a bobbing arrow: drop a gift here
        const ay = c.y - u * (0.75 + 0.1 * Math.sin(st.t * 5));
        ctx.fillStyle = "#ffd36b";
        ctx.beginPath();
        ctx.moveTo(c.x - u * 0.16, ay);
        ctx.lineTo(c.x + u * 0.16, ay);
        ctx.lineTo(c.x, ay + u * 0.2);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = "#fff3e6";
        star5(c.x, c.y - u * 0.6, u * 0.2);
      }
    } else if (c) {
      ctx.fillStyle = "#8a4a3a";
      ctx.fillRect(c.x - u * 0.13, c.y, u * 0.26, u * 0.45);
      ctx.fillStyle = "rgba(230,230,245,0.35)";
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(c.x + Math.sin(st.t * 2 + i) * u * 0.1, c.y - u * (0.25 + i * 0.3), u * (0.12 + i * 0.05), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const lights = (o) => {
    const x = o.lane * LANE;
    const w = 2.0;
    const pl = proj(x - w / 2, 0, o.z);
    const pr = proj(x + w / 2, 0, o.z);
    const hl = proj(x - w / 2, 1.9, o.z);
    const hr = proj(x + w / 2, 1.9, o.z);
    if (!pl || !pr || !hl || !hr) return;
    const u = pl.f;
    // candy-cane poles
    for (const [b, t] of [[pl, hl], [pr, hr]]) {
      ctx.fillStyle = "#fff3e6";
      ctx.fillRect(b.x - u * 0.06, t.y, u * 0.12, b.y - t.y);
      ctx.fillStyle = "#e23b3b";
      for (let k = 0; k < 5; k++) ctx.fillRect(b.x - u * 0.06, t.y + (b.y - t.y) * (k / 5), u * 0.12, (b.y - t.y) * 0.08);
    }
    // a sagging string of bulbs
    const sag = u * 0.55;
    ctx.strokeStyle = "#2b2b2b";
    ctx.lineWidth = Math.max(1, u * 0.03);
    ctx.beginPath();
    ctx.moveTo(hl.x, hl.y);
    ctx.quadraticCurveTo((hl.x + hr.x) / 2, hl.y + sag * 2, hr.x, hr.y);
    ctx.stroke();
    const cols = ["#ff4d4d", "#4ade80", "#ffd36b", "#5cc8ff"];
    for (let i = 1; i < 8; i++) {
      const k = i / 8;
      const bx = hl.x + (hr.x - hl.x) * k;
      const by = hl.y + sag * 2 * 2 * k * (1 - k) + u * 0.08;
      const on = (Math.floor(st.t * 4) + i) % 3 !== 0;
      ctx.fillStyle = on ? cols[i % 4] : "#555";
      ctx.beginPath();
      ctx.arc(bx, by, u * 0.09, 0, Math.PI * 2);
      ctx.fill();
      if (on) {
        ctx.fillStyle = "rgba(255,240,200,0.18)";
        ctx.beginPath();
        ctx.arc(bx, by, u * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  function star5(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }

  const pickup = (o) => {
    if (o.got) return;
    const bob = Math.sin(st.t * 4 + o.z) * 0.12;
    const p = proj(o.lane * LANE, o.y + bob, o.z);
    if (!p) return;
    const u = p.f;
    if (o.kind === "bell") {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, u * 0.7);
      g.addColorStop(0, "rgba(255,215,90,0.55)");
      g.addColorStop(1, "rgba(255,215,90,0)");
      ctx.fillStyle = g;
      ctx.fillRect(p.x - u * 0.7, p.y - u * 0.7, u * 1.4, u * 1.4);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.sin(st.t * 8) * 0.25);
      ctx.fillStyle = "#f5c242";
      ctx.beginPath();
      ctx.moveTo(-u * 0.3, u * 0.22);
      ctx.quadraticCurveTo(-u * 0.26, -u * 0.32, 0, -u * 0.32);
      ctx.quadraticCurveTo(u * 0.26, -u * 0.32, u * 0.3, u * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#c8901a";
      ctx.beginPath();
      ctx.arc(0, u * 0.26, u * 0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e23b3b";
      ctx.fillRect(-u * 0.12, -u * 0.42, u * 0.24, u * 0.1);
      ctx.restore();
      return;
    }
    if (o.kind === "star") {
      ctx.fillStyle = "rgba(255,220,120,0.25)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, u * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd36b";
      star5(p.x, p.y, u * 0.26);
      return;
    }
    const s = u * 0.55;
    ctx.fillStyle = o.c[0];
    ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    ctx.fillStyle = o.c[1];
    ctx.fillRect(p.x - s * 0.08, p.y - s / 2, s * 0.16, s);
    ctx.fillRect(p.x - s / 2, p.y - s * 0.08, s, s * 0.16);
    ctx.beginPath();
    ctx.ellipse(p.x - s * 0.15, p.y - s * 0.6, s * 0.16, s * 0.1, -0.5, 0, Math.PI * 2);
    ctx.ellipse(p.x + s * 0.15, p.y - s * 0.6, s * 0.16, s * 0.1, 0.5, 0, Math.PI * 2);
    ctx.fill();
  };

  const fallingGift = (d) => {
    // from the sleigh down into the chimney, falling faster as it goes
    const k = Math.min(1, d.life / 0.45);
    const p = proj(d.x0 + (d.tx - d.x0) * k, d.y0 + (1.75 - d.y0) * k * k, d.z0 + (d.tz - d.z0) * k);
    if (!p) return;
    const sz = p.f * 0.3;
    ctx.fillStyle = d.c[0];
    ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
    ctx.fillStyle = d.c[1];
    ctx.fillRect(p.x - sz * 0.08, p.y - sz / 2, sz * 0.16, sz);
  };

  // golden-bell boost: light streaks rushing past and a glow around the sleigh
  const boostFx = () => {
    if (st.boost <= 0) return;
    const a = Math.min(1, st.boost / 0.6);
    const cx = W / 2 - st.camX * (S / 60);
    ctx.strokeStyle = `rgba(255,220,130,${0.35 * a})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + st.t * 0.5;
      const r0 = ((st.t * 900 + i * 137) % (W * 0.6)) + W * 0.08;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, horizon + Math.sin(ang) * r0 * 0.6);
      ctx.lineTo(cx + Math.cos(ang) * (r0 + 60), horizon + Math.sin(ang) * (r0 + 60) * 0.6);
      ctx.stroke();
    }
    const p = proj(st.x, st.y + 0.6, 0);
    if (p) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.f * 1.6);
      g.addColorStop(0, `rgba(255,210,90,${0.45 * a})`);
      g.addColorStop(1, "rgba(255,210,90,0)");
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.f * 1.6, p.y - p.f * 1.6, p.f * 3.2, p.f * 3.2);
    }
  };

  // a reindeer seen from behind: body, legs mid-gallop, antlers
  const reindeer = (x, y, z, phase) => {
    const p = proj(x, y + Math.sin(st.t * 10 + phase) * 0.08, z);
    if (!p) return;
    const u = p.f;
    ctx.fillStyle = "#7a4a2a";
    const leg = Math.sin(st.t * 12 + phase) * u * 0.08;
    ctx.fillRect(p.x - u * 0.2, p.y, u * 0.08, u * 0.3 + leg);
    ctx.fillRect(p.x + u * 0.12, p.y, u * 0.08, u * 0.3 - leg);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, u * 0.28, u * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f4e6d0";
    ctx.beginPath();
    ctx.arc(p.x, p.y + u * 0.08, u * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#6a3e22";
    ctx.beginPath();
    ctx.arc(p.x, p.y - u * 0.3, u * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#d9b98a";
    ctx.lineWidth = Math.max(1, u * 0.035);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + s * u * 0.06, p.y - u * 0.4);
      ctx.lineTo(p.x + s * u * 0.2, p.y - u * 0.7);
      ctx.lineTo(p.x + s * u * 0.32, p.y - u * 0.78);
      ctx.moveTo(p.x + s * u * 0.15, p.y - u * 0.6);
      ctx.lineTo(p.x + s * u * 0.05, p.y - u * 0.75);
      ctx.stroke();
    }
    return p;
  };

  // Santa and his sleigh, from behind
  const santa = () => {
    if (st.hurt > 0 && Math.floor(st.hurt * 12) % 2 === 0) return;
    const a = reindeer(st.x - 0.5, st.y + 0.1, 5.2, 0);
    const b = reindeer(st.x + 0.5, st.y + 0.1, 5.2, 1.7);
    const p = proj(st.x, st.y, 0);
    if (!p) return;
    const u = p.f * 0.7; // the sleigh is drawn a little smaller than the world around it
    // shadow on the snow
    const sh = proj(st.x, 0, 0);
    if (sh) {
      ctx.fillStyle = `rgba(40,40,90,${0.25 * Math.max(0.2, 1 - st.y / 3)})`;
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, u * 0.95, u * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // reins up to the reindeer
    if (a && b) {
      ctx.strokeStyle = "rgba(255,211,107,0.8)";
      ctx.lineWidth = Math.max(1, u * 0.02);
      ctx.beginPath();
      ctx.moveTo(p.x - u * 0.1, p.y - u * 0.95);
      ctx.lineTo(a.x, a.y - a.f * 0.1);
      ctx.moveTo(p.x + u * 0.3, p.y - u * 0.95);
      ctx.lineTo(b.x, b.y - b.f * 0.1);
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(st.tilt * -0.18);
    // runners
    ctx.strokeStyle = "#ffd36b";
    ctx.lineWidth = Math.max(2, u * 0.07);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * u * 0.6, -u * 0.25);
      ctx.lineTo(s * u * 0.62, u * 0.05);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-u * 0.8, u * 0.06);
    ctx.lineTo(u * 0.8, u * 0.06);
    ctx.stroke();
    // sleigh body (back view)
    ctx.fillStyle = "#b3141d";
    ctx.beginPath();
    ctx.moveTo(-u * 0.85, -u * 0.75);
    ctx.quadraticCurveTo(-u * 0.9, -u * 0.15, -u * 0.6, -u * 0.12);
    ctx.lineTo(u * 0.6, -u * 0.12);
    ctx.quadraticCurveTo(u * 0.9, -u * 0.15, u * 0.85, -u * 0.75);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ffd36b";
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.stroke();
    ctx.fillStyle = "#ffd36b";
    ctx.beginPath();
    ctx.arc(0, -u * 0.43, u * 0.12, 0, Math.PI * 2);
    ctx.fill();
    // sack of gifts on the left
    ctx.fillStyle = "#8a5a32";
    ctx.beginPath();
    ctx.ellipse(-u * 0.48, -u * 0.95, u * 0.3, u * 0.28, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3fbf6e";
    ctx.fillRect(-u * 0.6, -u * 1.3, u * 0.18, u * 0.18);
    ctx.fillStyle = "#3a9bdc";
    ctx.fillRect(-u * 0.42, -u * 1.25, u * 0.15, u * 0.15);
    // Santa's back: coat, fur trim, hat
    ctx.fillStyle = "#d42a2a";
    ctx.beginPath();
    ctx.ellipse(u * 0.12, -u * 1.0, u * 0.36, u * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff3e6";
    ctx.fillRect(u * 0.12 - u * 0.36, -u * 0.8, u * 0.72, u * 0.1);
    ctx.beginPath();
    ctx.ellipse(u * 0.12, -u * 1.36, u * 0.2, u * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d42a2a";
    ctx.beginPath();
    ctx.moveTo(u * 0.12 - u * 0.19, -u * 1.38);
    ctx.quadraticCurveTo(u * 0.15, -u * 1.85, u * 0.42, -u * 1.62);
    ctx.lineTo(u * 0.12 + u * 0.19, -u * 1.38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#fff3e6";
    ctx.beginPath();
    ctx.arc(u * 0.44, -u * 1.6, u * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const particles = () => {
    for (const q of st.fx) {
      const p = proj(q.x, q.y, q.z);
      if (!p) continue;
      const a = 1 - q.life / q.max;
      ctx.fillStyle = `rgba(${q.c},${a})`;
      const r = Math.max(1, p.f * 0.05);
      ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
    }
    ctx.textAlign = "center";
    for (const t of st.pops) {
      const p = proj(t.x, t.y, Math.max(0.5, t.z));
      if (!p) continue;
      ctx.fillStyle = `rgba(255,236,170,${1 - t.life / 0.8})`;
      ctx.font = `700 ${Math.max(14, p.f * 0.35)}px Geist, Inter, system-ui, sans-serif`;
      ctx.fillText(t.text, p.x, p.y);
    }
  };

  const heart = (x, y, r, full) => {
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.9);
    ctx.bezierCurveTo(x - r * 1.6, y - r * 0.1, x - r * 0.7, y - r * 1.3, x, y - r * 0.45);
    ctx.bezierCurveTo(x + r * 0.7, y - r * 1.3, x + r * 1.6, y - r * 0.1, x, y + r * 0.9);
    ctx.fillStyle = full ? "#ff5a5a" : "rgba(255,255,255,0.18)";
    ctx.fill();
  };

  const hud = () => {
    if (st.mode === "ready") return;
    ctx.textAlign = "left";
    ctx.fillStyle = "#fff3e6";
    ctx.font = "800 28px Geist, Inter, system-ui, sans-serif";
    ctx.fillText(String(Math.floor(st.score)), 20, 44);
    ctx.font = "500 13px 'Geist Mono', ui-monospace, monospace";
    ctx.fillStyle = "rgba(255,243,230,0.7)";
    ctx.fillText(`🎁 ${st.gifts}   🏠 ${st.delivered}   ${Math.floor(st.dist)} m`, 20, 66);
    if (st.boost > 0) {
      ctx.fillStyle = "rgba(255,255,255,0.15)";
      ctx.fillRect(20, 78, 120, 6);
      ctx.fillStyle = "#ffd36b";
      ctx.fillRect(20, 78, 120 * (st.boost / 5), 6);
      ctx.fillText("BOOST x2", 148, 85);
    }
    for (let i = 0; i < LIVES; i++) heart(W - 140 - i * 30, 34, 11, i < st.lives);
  };

  const draw = () => {
    ctx.save();
    if (st.shake > 0) ctx.translate((Math.random() - 0.5) * 14 * st.shake, (Math.random() - 0.5) * 14 * st.shake);
    sky();
    ground();
    // everything in the world, far to near
    const list = [];
    const first = Math.floor(st.dist / HOUSE_GAP);
    for (let i = 0; i < FAR / HOUSE_GAP + 1; i++) {
      const z = (first + i) * HOUSE_GAP - st.dist;
      if (z < -2) continue;
      const seed = (first + i) * 7;
      list.push({ z, draw: () => sideHouse(-1, z, seed) }, { z: z + 4, draw: () => sideHouse(1, z + 4, seed + 3) });
    }
    for (const o of st.objs) {
      if (o.smashed) continue;
      const fn = o.kind === "tree" ? tree : o.kind === "roof" ? roof : o.kind === "lights" ? lights : pickup;
      list.push({ z: o.z, draw: () => fn(o) });
    }
    list.push({ z: 0.01, draw: santa });
    for (const d of st.drops) list.push({ z: d.tz + 0.2, draw: () => fallingGift(d) });
    list.sort((a, b) => b.z - a.z);
    boostFx();
    for (const it of list) it.draw();
    particles();
    // distance haze over the horizon
    const fog = ctx.createLinearGradient(0, horizon - 30, 0, horizon + 60);
    fog.addColorStop(0, "rgba(58,47,98,0)");
    fog.addColorStop(0.5, "rgba(58,47,98,0.55)");
    fog.addColorStop(1, "rgba(58,47,98,0)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, horizon - 30, W, 90);
    ctx.restore();
    hud();
  };

  /* ---- loop ---- */
  let raf = 0;
  let last = 0;
  let paused = false;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    if (paused) return;
    update(dt);
    draw();
  };
  raf = requestAnimationFrame(frame);
  // development builds only: lets automated tests place things in front of Santa
  if (import.meta.env.DEV) window.__skyrun = st;

  return {
    start() {
      reset();
      st.mode = "play";
    },
    move,
    hop,
    dive,
    resize,
    setPaused(p) {
      paused = p;
      last = 0;
    },
    get mode() {
      return st.mode;
    },
    destroy() {
      cancelAnimationFrame(raf);
    },
  };
}

/* ---------------- sound effects, made in code (no audio files) ---------------- */
const MUTE_KEY = "xmas-run-mute";
function createSfx() {
  let ac = null;
  let noise = null;
  const ensure = () => {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      noise = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === "suspended") ac.resume();
    return ac;
  };
  const tone = (freq, at, dur, type = "triangle", vol = 0.12, slide = 0) => {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(ac.destination);
    o.start(at);
    o.stop(at + dur + 0.02);
  };
  const hiss = (at, dur, freq, vol) => {
    const src = ac.createBufferSource();
    src.buffer = noise;
    const f = ac.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(ac.destination);
    src.start(at);
    src.stop(at + dur);
  };
  const N = { C5: 523, E5: 659, G5: 784, C6: 1047, E6: 1319, G6: 1568, C7: 2093 };
  const sounds = {
    start: (t) => [N.C5, N.E5, N.G5, N.C6].forEach((f, i) => tone(f, t + i * 0.07, 0.18)),
    star: (t) => tone(N.E6 + Math.random() * 120, t, 0.12, "sine", 0.08),
    gift: (t) => [N.C6, N.E6, N.G6].forEach((f, i) => tone(f, t + i * 0.05, 0.16, "triangle", 0.1)),
    deliver: (t) => {
      [N.G5, N.C6, N.E6, N.G6, N.C7].forEach((f, i) => tone(f, t + i * 0.06, 0.3, "triangle", 0.11));
      hiss(t + 0.3, 0.25, 6000, 0.05);
    },
    bell: (t) => {
      // sleigh bells: quick bright jingles
      for (let i = 0; i < 9; i++) {
        tone(2600 + Math.random() * 900, t + i * 0.045, 0.09, "square", 0.025);
        hiss(t + i * 0.045, 0.06, 7000, 0.06);
      }
      tone(N.G5, t, 0.4, "triangle", 0.08, 2);
    },
    smash: (t) => {
      hiss(t, 0.25, 900, 0.25);
      tone(220, t, 0.18, "triangle", 0.1, 0.5);
    },
    hit: (t) => {
      tone(160, t, 0.3, "sine", 0.3, 0.4);
      hiss(t, 0.2, 400, 0.3);
    },
    over: (t) => [N.G5, N.E5, N.C5].forEach((f, i) => tone(f, t + i * 0.16, 0.35, "triangle", 0.12)),
  };
  let muted = (() => {
    try {
      return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      return false;
    }
  })();
  return {
    get muted() {
      return muted;
    },
    setMuted(m) {
      muted = m;
      try {
        localStorage.setItem(MUTE_KEY, m ? "1" : "0");
      } catch {
        /* fine */
      }
    },
    unlock: () => ensure(), // must run inside a tap or key press
    play(name) {
      if (muted || !sounds[name]) return;
      const a = ensure();
      if (a) sounds[name](a.currentTime + 0.01);
    },
    close: () => ac?.close().catch(() => {}),
  };
}

/* ---------------- family leaderboard ---------------- */
function Board({ top, me, limit = 10 }) {
  if (!top?.length) return <p className="sr-board__empty">No family scores yet. Be the first!</p>;
  const meKey = me?.toLowerCase();
  return (
    <ol className="sr-board">
      {top.slice(0, limit).map((r, i) => (
        <li key={r.name + i} className={r.name.toLowerCase() === meKey ? "is-me" : ""}>
          <span className="sr-board__rank">{i === 0 ? "👑" : i + 1}</span>
          <span className="sr-board__name">{r.name}</span>
          <span className="sr-board__score">{r.score}</span>
        </li>
      ))}
    </ol>
  );
}

// after a run: type a name, save it to the family board, then see where you landed
function SaveScore({ result, onSaved }) {
  const [name, setName] = useState(savedName);
  const [state, setState] = useState("idle"); // idle | saving | saved | error
  const [msg, setMsg] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    const who = name.trim().slice(0, 24);
    if (!who || state === "saving") return;
    saveName(who);
    setState("saving");
    const r = await familyApi("/api/scores", { name: who, ...result });
    if (r?.ok) {
      setState("saved");
      setMsg(r.rank === 1 ? "You're top of the family! 👑" : `You're #${r.rank} in the family${r.best > result.score ? ` (your best is ${r.best})` : ""}.`);
      onSaved(r.top, who);
    } else {
      setState("error");
      setMsg(r?.error ? `Couldn't save: ${r.error}.` : "Couldn't reach the family board. Try again in a moment.");
    }
  };
  if (state === "saved") return <p className="sr-saved">{msg}</p>;
  return (
    <form className="sr-save" onSubmit={submit}>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Your name" aria-label="Your name for the family board" autoComplete="given-name" required />
      <button type="submit" disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save to family board"}</button>
      {state === "error" && <p className="sr-err">{msg}</p>}
    </form>
  );
}

/* ---------------- the React shell: start, game over, controls ---------------- */
export default function SkyRun({ onClose }) {
  const canvas = useRef(null);
  const game = useRef(null);
  const [screen, setScreen] = useState("ready"); // ready | play | over
  const [result, setResult] = useState(null);
  const [best, setBest] = useState(readBest);
  const sfx = useRef(null);
  if (!sfx.current) sfx.current = createSfx();
  const [muted, setMuted] = useState(sfx.current.muted);
  const family = useRef(Boolean(familyCode())).current;
  const [board, setBoard] = useState(null); // family top 10, or null if unavailable
  const [me, setMe] = useState(savedName);
  useEffect(() => {
    if (!family) return;
    familyApi("/api/scores").then((r) => {
      if (Array.isArray(r?.top)) setBoard(r.top);
    });
  }, [family]);

  useEffect(() => {
    setGameOpen(true);
    const g = createGame(canvas.current, {
      sound: (name) => sfx.current?.play(name),
      over: (r) => {
        setResult(r);
        setBest((b) => {
          const nb = Math.max(b, r.score);
          if (nb !== b) saveBest(nb);
          return nb;
        });
        setTimeout(() => setScreen("over"), 700);
      },
    });
    game.current = g;
    const onResize = () => g.resize();
    const onVis = () => g.setPaused(document.hidden);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVis);
      g.destroy();
      sfx.current?.close();
      setGameOpen(false);
    };
  }, []);

  const start = () => {
    sfx.current.unlock();
    sfx.current.play("start");
    game.current?.start();
    setScreen("play");
  };

  // keyboard
  useEffect(() => {
    const onKey = (e) => {
      const g = game.current;
      if (!g) return;
      if (e.key === "Escape") return onClose();
      if (e.target instanceof HTMLInputElement) return; // typing a name
      if (screen !== "play") {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          start();
        }
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") g.move(-1);
      else if (k === "arrowright" || k === "d") g.move(1);
      else if (k === "arrowup" || k === "w" || k === " ") g.hop();
      else if (k === "arrowdown" || k === "s") g.dive();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, onClose]);

  // swipes
  const touch = useRef(null);
  const onDown = (e) => {
    touch.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e) => {
    const t = touch.current;
    touch.current = null;
    const g = game.current;
    if (!t || !g || screen !== "play") return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) {
      // a tap: left or right third changes lane, the middle hops
      const w = window.innerWidth;
      if (e.clientX < w / 3) g.move(-1);
      else if (e.clientX > (w * 2) / 3) g.move(1);
      else g.hop();
      return;
    }
    if (Math.abs(dx) > Math.abs(dy)) g.move(dx > 0 ? 1 : -1);
    else if (dy < 0) g.hop();
    else g.dive();
  };

  return (
    <div className="sr" role="dialog" aria-label="Santa's Sky Run game">
      <canvas ref={canvas} className="sr-canvas" onPointerDown={onDown} onPointerUp={onUp} />
      <button type="button" className="sr-close" onClick={onClose} aria-label="Close the game">
        ✕
      </button>
      <button
        type="button"
        className="sr-mute"
        onClick={() => {
          sfx.current.setMuted(!muted);
          setMuted(!muted);
        }}
        aria-label={muted ? "Turn sound on" : "Turn sound off"}
        aria-pressed={muted}
      >
        {muted ? "🔇" : "🔊"}
      </button>

      {screen === "ready" && (
        <div className="sr-panel">
          <p className="sr-kicker">A Christmas Eve mini game</p>
          <h2 className="sr-title">Santa&apos;s Sky Run</h2>
          <p className="sr-text">Steer the sleigh over the rooftops. Grab the stars and gifts, and don&apos;t crash on Christmas Eve.</p>
          <ul className="sr-keys">
            <li><b>← →</b> or swipe sideways: change lane</li>
            <li><b>↑</b> or swipe up: hop over a rooftop</li>
            <li><b>↓</b> or swipe down: dive under the lights</li>
          </ul>
          <p className="sr-text sr-text--small">Hop over a <b>glowing chimney</b> to drop a gift in (+100). Grab a <b>golden bell</b> for a reindeer boost: faster, double points, and you smash through anything.</p>
          <button type="button" className="sr-go" onClick={start}>Start flying</button>
          {best > 0 && <p className="sr-best">Your best: {best}</p>}
          {board && (
            <div className="sr-boardWrap">
              <p className="sr-kicker">Family leaderboard</p>
              <Board top={board} me={me} limit={5} />
            </div>
          )}
        </div>
      )}

      {screen === "over" && result && (
        <div className="sr-panel">
          <p className="sr-kicker">Sleigh down!</p>
          <h2 className="sr-title">{result.score}</h2>
          <p className="sr-text">
            {result.gifts} gift{result.gifts === 1 ? "" : "s"} collected · {result.delivered} delivered down chimneys · {result.dist} m flown
            {result.score >= best ? " · new best!" : ` · best ${best}`}
          </p>
          {family && board && (
            <SaveScore
              key={result.ms}
              result={result}
              onSaved={(top, who) => {
                setBoard(top);
                setMe(who);
              }}
            />
          )}
          {board && <Board top={board} me={me} />}
          {!family && <p className="sr-best">Open the family link to join the family leaderboard.</p>}
          <button type="button" className="sr-go" onClick={start}>Fly again</button>
          <button type="button" className="sr-link" onClick={onClose}>Back to the Christmas card</button>
        </div>
      )}
    </div>
  );
}
