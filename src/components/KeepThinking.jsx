import { useEffect, useMemo, useRef, useState } from "react";
import { SantaHat } from "./Decor.jsx";
import { SleighGroup } from "./SantaSleigh.jsx";
import { FirTree, treePoints, treeTiers, quadPoints, seeded } from "./Scenery.jsx";
import { createFireworks } from "./Fireworks.js";
import { gsap, useGSAP, reduceMotion, scrollToEl, trail, game, lite } from "../lib/motion.js";
import { familyApi } from "../lib/family.js";
import "./KeepThinking.css";

/*
  One continuous scroll "film". The whole page is a single pinned scene:
  scrolling plays one timeline, the camera follows Santa along one flight path
  through a wide world (workshop -> fields -> village -> moon -> the big tree),
  while the sky turns from sunset to night. No section cuts.

  World coordinates: 7200 x 900. The screen shows 1600 x 900 of it at a time.
*/

const W = 7200;
const VW = 1600;
const CAM_MAX = W - VW;
const ANCHOR_X = 520; // where Santa sits on screen while the camera follows him
const T = 100; // timeline length; times below read like percentages of the film

const MOON = { x: 854, y: 250, r: 110, par: 0.08 };
const HERO_TREE = { x: 118, baseY: 800, h: 470, w: 300, n: 5 };
const BIG_TREE = { x: 6700, baseY: 836, h: 620, w: 540, n: 6 };
const BIG_TOP = BIG_TREE.baseY - BIG_TREE.h;

/* ---------- the flight ----------
   One timeline, three parts (u = eased flight progress, 0..1):
   1. FLIGHT_D  workshop -> fields -> village -> down to the foot of the big tree
   2. spiral    three turns up and around the tree, behind it and in front of it;
                every pass across the front draws one gold garland onto the tree
   3. EXIT_D    off the top past the star and up into the sky
   Everything is a function of u alone, so it looks the same at any scroll speed.
   Santa keeps ONE steady speed for the whole journey: each part gets a share of u equal
   to its share of the real distance flown (the spiral measured in 3D, depth included). */
const easeIO = (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x)); // power1.inOut
const easeInv = (y) => (y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) / 2)); // its inverse
const TH0 = -Math.PI / 4; // spiral starts front-left, near the bottom
const TH1 = 4 * Math.PI + 0.4; // and ends just right of centre at the front, near the top, already facing his way out
const SP_SCALE = 0.72; // Santa is a little smaller around the tree (it is further away)
// the garlands he draws, bottom to top (tier index into the tree, where it hangs)
const GARLANDS = [5, 3, 1].map((i) => {
  const t = treeTiers(BIG_TREE)[i];
  const y0 = t.top + (t.bottom - t.top) * 0.55;
  return { i, y0, hw: t.hw * 0.62, mid: y0 + 14.5 };
});
const PASS_Y = GARLANDS.map((g) => g.mid - 34); // Santa's height on each front pass
const spiralY = (th) => {
  const k = th / (2 * Math.PI);
  const i = Math.max(0, Math.min(1, Math.floor(k)));
  return PASS_Y[i] + (PASS_Y[i + 1] - PASS_Y[i]) * (k - i);
};
const treeHalfW = (y) => (BIG_TREE.w / 2) * Math.max(0, Math.min(1, (y - BIG_TOP) / (BIG_TREE.h * 0.92)));
const spiralAt = (th) => {
  const y = spiralY(th);
  const r = treeHalfW(y) * 0.95 + 80;
  return { x: BIG_TREE.x + r * Math.sin(th), y, z: Math.cos(th), r }; // z > 0: in front of the tree
};
const dirAt = (th) => {
  const a = spiralAt(th - 0.005);
  const b = spiralAt(th + 0.005);
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};
const S0 = spiralAt(TH0);
const S1 = spiralAt(TH1);
const D0 = dirAt(TH0);
const D1 = dirAt(TH1);
const n1 = (v) => v.toFixed(1);
const FLIGHT_D =
  "M 470 676 C 650 678, 760 610, 860 500 C 960 390, 1150 270, 1500 235 " +
  "C 1800 200, 2100 240, 2400 330 C 2600 390, 2800 420, 3000 410 " +
  "C 3300 400, 3500 440, 3800 420 C 4100 400, 4250 320, 4500 270 " +
  // the landing: crest over the last houses, then one long, steady glide (about 22 deg) ...
  "C 4650 240, 4800 240, 4950 265 " +
  "C 5100 290, 5500 480, 5900 655 " +
  // ... a long round-out that flattens to level, so the runners kiss the snow ...
  "C 6048 720, 6178 752, 6290 752 " +
  // ... and a gentle nose-up lifts him onto the spiral, arriving exactly on it
  `C 6345 752, ${n1(S0.x - D0.x * 110)} ${n1(S0.y - D0.y * 110)}, ${n1(S0.x)} ${n1(S0.y)}`;
const EXIT_D =
  `M ${n1(S1.x)} ${n1(S1.y)} C ${n1(S1.x + D1.x * 110)} ${n1(S1.y + D1.y * 110)}, 7060 110, 7230 -10 ` +
  "C 7420 -140, 7680 -200, 7920 -260";
/* Real distance along the spiral, in 3D: a table of (angle, distance so far), so Santa can
   move along it at an even speed instead of an even turning rate. */
const SP_N = 800;
const SP_TABLE = (() => {
  const th = new Float64Array(SP_N + 1);
  const dist = new Float64Array(SP_N + 1);
  let prev = null;
  for (let i = 0; i <= SP_N; i++) {
    th[i] = TH0 + ((TH1 - TH0) * i) / SP_N;
    const q = spiralAt(th[i]);
    const p3 = { x: q.r * Math.sin(th[i]), y: q.y, z: q.r * Math.cos(th[i]) };
    dist[i] = prev ? dist[i - 1] + Math.hypot(p3.x - prev.x, p3.y - prev.y, p3.z - prev.z) : 0;
    prev = p3;
  }
  return { th, dist, len: dist[SP_N] };
})();
const thAtDist = (d) => {
  const { th, dist } = SP_TABLE;
  let lo = 0;
  let hi = SP_N;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] < d) lo = mid;
    else hi = mid;
  }
  const k = dist[hi] > dist[lo] ? (d - dist[lo]) / (dist[hi] - dist[lo]) : 0;
  return th[lo] + (th[hi] - th[lo]) * Math.max(0, Math.min(1, k));
};
const distAtTh = (t) => {
  const i = Math.max(0, Math.min(SP_N - 1, Math.floor(((t - TH0) / (TH1 - TH0)) * SP_N)));
  const k = (t - SP_TABLE.th[i]) / (SP_TABLE.th[i + 1] - SP_TABLE.th[i]);
  return SP_TABLE.dist[i] + (SP_TABLE.dist[i + 1] - SP_TABLE.dist[i]) * Math.max(0, Math.min(1, k));
};
const pathLen = (d) => {
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", d);
  return p.getTotalLength();
};
const LEN_1 = pathLen(FLIGHT_D);
const LEN_2 = pathLen(EXIT_D);
const LEN_ALL = LEN_1 + SP_TABLE.len + LEN_2;
const U1 = LEN_1 / LEN_ALL; // flight progress where the spiral starts
const U2 = (LEN_1 + SP_TABLE.len) / LEN_ALL; // and where it ends
/* Touchdown: the lowest point of the approach. Around it the film runs in slow motion,
   so the landing reads as a moment instead of a blur. Scroll progress p maps to flight
   progress u through a fixed table, so it is still a pure function of scroll position:
   the same p always gives the same pose, at any scroll speed. */
const TOUCH_U = (() => {
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", FLIGHT_D);
  let best = LEN_1;
  let lowY = -Infinity;
  for (let L = LEN_1 - 700; L <= LEN_1; L += 2) {
    const y = p.getPointAtLength(L).y;
    if (y > lowY) {
      lowY = y;
      best = L;
    }
  }
  return best / LEN_ALL;
})();
const WARP_N = 2000;
const WARP = (() => {
  // time spent per unit of flight: 1 normally, up to 2.3x around touchdown
  const dens = (u) => 1 + 1.3 * Math.exp(-(((u - TOUCH_U) / 0.022) ** 2));
  const cum = new Float64Array(WARP_N + 1);
  for (let i = 1; i <= WARP_N; i++) {
    const a = (i - 1) / WARP_N;
    const b = i / WARP_N;
    cum[i] = cum[i - 1] + ((dens(a) + dens(b)) / 2) * (b - a);
  }
  for (let i = 1; i <= WARP_N; i++) cum[i] /= cum[WARP_N];
  return cum;
})();
// flight progress u -> scroll progress p
const pOfU = (u) => {
  const f = Math.max(0, Math.min(1, u)) * WARP_N;
  const i = Math.min(WARP_N - 1, Math.floor(f));
  return WARP[i] + (WARP[i + 1] - WARP[i]) * (f - i);
};
// scroll progress p -> flight progress u
const uOfP = (p) => {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let lo = 0;
  let hi = WARP_N;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (WARP[mid] < p) lo = mid;
    else hi = mid;
  }
  return (lo + (p - WARP[lo]) / (WARP[hi] - WARP[lo])) / WARP_N;
};
const filmT = (u) => easeInv(pOfU(u)) * T; // film time at flight progress u
const SPIRAL_T = [filmT(U1), filmT(U2)]; // the same, in film time
// film time at a point on the spiral (used to sync the garlands, baubles and star)
const spiralTime = (th) => filmT(U1 + (distAtTh(th) / SP_TABLE.len) * (U2 - U1));
const BULBS = ["#ff4d4d", "#4ade80", "#ffd36b", "#5cc8ff"];
const DROP_XS = [2950, 3450, 3950]; // Santa drops a gift when he reaches these x positions
const FALL = 3;
const FIRE_AT = 93;
const LINE_1 = "Merry Christmas";
// soft glow around lights; phones skip it (an SVG blur is redrawn on every frame there)
const GLOW = lite ? undefined : "url(#ft-glow)";
// text blurs in and out on big screens, and only fades on phones
const blur = (px) => (lite ? {} : { filter: `blur(${px}px)` });

/* ---------- family settings: change these freely ---------- */
const HERO_TITLE = "Happy Holidays"; // big opening title (the Santa hat sits on the first letter)
const HERO_LINE = "Season's greetings from our family to yours.";
const SIGN_OFF = "With love, from our family";

/* Wish lanterns are kept in this browser, so they stay after a refresh */
const LANTERN_KEY = "xmas-lanterns-v1";
const NAME_KEY = "xmas-name";
const MAX_LANTERNS = 40;
function readStore(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage full or blocked: the lantern still shows for this visit */
  }
}
function loadLanterns() {
  try {
    const list = JSON.parse(readStore(LANTERN_KEY, "[]"));
    return Array.isArray(list) ? list.filter(isLantern) : [];
  } catch {
    return [];
  }
}
const isLantern = (l) => l && typeof l.name === "string" && typeof l.wish === "string";
const lanternKey = (l) => `${l.name}\n${l.wish}`;

/* Shared lanterns (when hosted on Vercel with storage set up): everyone opening the
   family link (…/?family=CODE) sees everyone's lanterns. Without a code, or if the
   server is not reachable, the page quietly keeps using this browser's lanterns only. */
async function fetchShared() {
  const data = await familyApi("/api/lanterns");
  return Array.isArray(data?.lanterns) ? data.lanterns.filter(isLantern) : null;
}
const postShared = (data) => familyApi("/api/lanterns", data);
// tells the wish form how many lanterns are in the sky, without re-rendering the scene
const COUNT_EVENT = "xmas:lantern-count";

const HOUSES = [2560, 2800, 3040, 3290, 3530, 3780, 4030, 4270].map((x, i) => {
  const [w, h, rh] = [[92, 66, 44], [120, 80, 54], [84, 60, 40], [124, 84, 56]][i % 4];
  const y = 744 - (i % 3) * 4;
  return { x, y, w, h, rh, cx: x + w * 0.22 + 7, cy: y - h - rh * 0.72 - 26 };
});

const BAUBLE_COLORS = [
  ["#ff7a7a", "#c8101a", "#4e0307"],
  ["#fff2c4", "#d6a748", "#6b4a14"],
  ["#d9ffe6", "#3fbf6e", "#0a4d2a"],
  ["#d6f0ff", "#3a9bdc", "#0b3a66"],
];

/* ---------- landscape generators ---------- */
function rolling(y, amp, step, width, seed) {
  const r = seeded(seed);
  let d = `M-300 ${y}`;
  for (let x = -300; x < width + 300; x += step) {
    d += ` Q${x + step / 2} ${y + (r() * 2 - 1) * amp} ${x + step} ${y + (r() * 2 - 1) * amp * 0.4}`;
  }
  return `${d} L${width + 300} 1000 L-300 1000 Z`;
}
function peaks(width, base, seed) {
  const r = seeded(seed);
  let x = -300;
  let d = `M-300 ${base}`;
  const caps = [];
  let up = true;
  while (x < width + 300) {
    x += 120 + r() * 120;
    const y = up ? base - 130 - r() * 110 : base - 30 - r() * 50;
    d += ` L${x} ${y}`;
    if (up) caps.push(`M${x} ${y} L${x - 26} ${y + 28} L${x - 8} ${y + 22} L${x + 8} ${y + 32} L${x + 25} ${y + 25} Z`);
    up = !up;
  }
  return { d: `${d} L${x} 1000 L-300 1000 Z`, caps: caps.join(" ") };
}

/* ---------- scenery pieces ---------- */
function Workshop() {
  return (
    <g>
      <rect x="1270" y="612" width="170" height="132" fill="#5e2018" />
      <polygon points="1252,620 1355,540 1458,620" fill="#32161c" />
      <path d="M1248 622 L1355 536 L1462 622 L1452 630 C1400 590 1310 590 1258 630 Z" fill="#f4f6ff" />
      <rect x="1165" y="392" width="40" height="90" fill="#4a1c18" />
      <rect x="1158" y="384" width="54" height="14" rx="6" fill="#f4f6ff" />
      {[0, 1, 2, 3].map((k) => (
        <circle key={k} className="ft-smoke" cx="1185" cy="372" r={13 + k * 4} style={{ animationDelay: `${k * 1.2}s` }} />
      ))}
      <rect x="900" y="520" width="360" height="224" fill="#7a2a1e" />
      {Array.from({ length: 7 }, (_, i) => (
        <line key={i} x1="900" x2="1260" y1={545 + i * 28} y2={545 + i * 28} stroke="#5e2018" strokeWidth="2" />
      ))}
      <rect x="900" y="520" width="120" height="224" fill="#000" opacity="0.15" />
      <polygon points="866,532 1080,372 1294,532" fill="#3a1a22" />
      <path
        d="M860 536 L1080 364 L1300 536 L1290 548 C1270 530 1250 560 1230 540 C1200 520 1170 552 1140 534 C1100 512 1060 548 1020 532 C990 520 960 556 930 540 C905 528 885 552 870 548 Z"
        fill="#f4f6ff"
      />
      <circle cx="1080" cy="470" r="30" fill="#3a1a22" />
      <path d="M1030 744 V652 L1006 660 V746 Z M1130 744 V652 L1154 660 V746 Z" fill="#5e2018" />
      <rect x="990" y="552" width="180" height="40" rx="6" fill="#2a120e" stroke="#c9963a" strokeWidth="2" />
      <text x="1080" y="577" textAnchor="middle" className="ft-sign ft-sign--sm">
        SANTA'S WORKSHOP
      </text>
    </g>
  );
}
function WorkshopLights() {
  return (
    <g>
      <circle className="ft-win" cx="1080" cy="470" r="22" />
      <path d="M1080 448 V492 M1058 470 H1102" stroke="#3a1a22" strokeWidth="4" />
      <rect className="ft-win" x="925" y="600" width="70" height="56" rx="4" />
      <rect className="ft-win" x="1165" y="600" width="70" height="56" rx="4" />
      <rect className="ft-win" x="1325" y="650" width="60" height="44" rx="4" />
      <path d="M960 600 V656 M925 628 H995 M1200 600 V656 M1165 628 H1235 M1355 650 V694 M1325 672 H1385" stroke="#7a2a1e" strokeWidth="4" />
      <path d="M920 656 H1000 M1160 656 H1240" stroke="#f4f6ff" strokeWidth="7" strokeLinecap="round" />
      <path className="ft-door" d="M1030 744 V650 C1030 620 1130 620 1130 650 V744 Z" />
      <polygon className="ft-doorLight" points="1030,744 1130,744 1210,830 950,830" />
    </g>
  );
}
function NorthPole() {
  return (
    <g>
      <rect x="240" y="520" width="20" height="230" rx="4" fill="url(#ft-candy)" />
      <circle cx="250" cy="512" r="16" fill="url(#ft-gold)" />
      <path d="M262 580 H372 L392 598 L372 616 H262 Z" fill="#2a120e" stroke="#c9963a" strokeWidth="2" />
      <text x="322" y="603" textAnchor="middle" className="ft-sign ft-sign--sm">
        NORTH POLE
      </text>
    </g>
  );
}
function HouseBase({ x, y, w, h, rh, cx }, i) {
  const left = x - w / 2;
  const top = y - h;
  return (
    <g key={i}>
      <rect x={cx - 7} y={top - rh * 0.72 - 26} width="14" height={rh * 0.72 + 26} fill="#4a1c22" />
      <rect x={cx - 9} y={top - rh * 0.72 - 30} width="18" height="6" rx="3" fill="#f4f6ff" />
      {[0, 1].map((k) => (
        <circle key={k} className="ft-smoke" cx={cx} cy={top - rh * 0.72 - 34} r={9 + k * 3} style={{ animationDelay: `${k * 2.5 + i * 0.37}s` }} />
      ))}
      <rect x={left} y={top} width={w} height={h} fill="#6e2a2a" />
      <rect x={left} y={top} width={w * 0.4} height={h} fill="#000" opacity="0.18" />
      <polygon points={`${left - 10},${top + 2} ${x},${top - rh} ${left + w + 10},${top + 2}`} fill="#3a1a22" />
      <path
        d={`M${left - 12} ${top + 2} L${x} ${top - rh - 3} L${left + w + 12} ${top + 2} L${left + w + 4} ${top + 6} C${x + 20} ${top - rh + 22}, ${x - 20} ${top - rh + 22}, ${left - 4} ${top + 6} Z`}
        fill="#f4f6ff"
      />
      <rect x={x - w * 0.09} y={y - h * 0.42} width={w * 0.18} height={h * 0.42} rx="2" fill="#2a120e" />
      <circle cx={x} cy={y - h * 0.62} r="5" fill="none" stroke="#2f7a45" strokeWidth="3" />
    </g>
  );
}
function HouseLights({ x, y, w, h }, i) {
  const left = x - w / 2;
  return (
    <g key={i} className="ft-house" data-house={i}>
      <circle className="ft-halo" cx={x} cy={y - h / 2} r={w * 0.95} fill="url(#ft-halo)" />
      <rect className="ft-hwin" x={left + w * 0.14} y={y - h * 0.7} width={w * 0.22} height={h * 0.28} rx="2" />
      <rect className="ft-hwin" x={left + w * 0.64} y={y - h * 0.7} width={w * 0.22} height={h * 0.28} rx="2" />
    </g>
  );
}
function Gift({ i }) {
  const c = [["#d4202a", "#f3d88e"], ["#2e9e5b", "#ffffff"], ["#2f7fd0", "#f3d88e"]][i % 3];
  return (
    <g className={`ft-gift ft-gift-${i}`} opacity="0">
      <rect x="-11" y="-11" width="22" height="22" rx="2" fill={c[0]} />
      <rect x="-2.5" y="-11" width="5" height="22" fill={c[1]} />
      <rect x="-11" y="-2.5" width="22" height="5" fill={c[1]} />
      <path d="M0 -11 C-8 -20 -14 -12 0 -11 C14 -12 8 -20 0 -11" fill="none" stroke={c[1]} strokeWidth="2.5" />
    </g>
  );
}

/* ---------- live countdown (viewer's clock) ----------
   Kept in its own small component: ticking every second must not re-render the scene. */
function Countdown() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const y = now.getFullYear();
  const xmas = new Date(y, 11, 25);
  const target = now < xmas ? xmas : new Date(y + 1, 0, 1);
  const s = Math.max(0, Math.floor((target - now) / 1000));
  const pad = (n) => String(n).padStart(2, "0");
  return (
    <>
      <p className="ft-cap__meta">{now < xmas ? "Christmas is in" : `${y + 1} is in`}</p>
      <h2 className="ft-cap__count">{`${Math.floor(s / 86400)}d ${pad(Math.floor((s % 86400) / 3600))}h ${pad(Math.floor((s % 3600) / 60))}m ${pad(s % 60)}s`}</h2>
    </>
  );
}

/* ---------- the wish form: its own state, so typing never re-renders the scene ---------- */
function WishForm({ onLight, initialCount }) {
  const [wish, setWish] = useState("");
  const [name, setName] = useState(() => readStore(NAME_KEY, ""));
  const [count, setCount] = useState(initialCount);
  useEffect(() => {
    const on = (e) => setCount(e.detail);
    window.addEventListener(COUNT_EVENT, on);
    return () => window.removeEventListener(COUNT_EVENT, on);
  }, []);

  const submit = (e) => {
    e.preventDefault();
    const who = name.trim().slice(0, 24);
    const text = wish.trim().slice(0, 80);
    if (!who || !text) return;
    setWish("");
    writeStore(NAME_KEY, who);
    const data = { name: who, wish: text };
    const list = [...loadLanterns(), data].slice(-MAX_LANTERNS);
    writeStore(LANTERN_KEY, JSON.stringify(list));
    postShared(data);
    onLight(data, e.currentTarget.getBoundingClientRect());
  };

  return (
    <>
      <form className="ft-wish" onSubmit={submit}>
        <input className="ft-wish__name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Your name" aria-label="Your name" autoComplete="given-name" required />
        <input value={wish} onChange={(e) => setWish(e.target.value)} maxLength={80} placeholder="Your wish for 2027…" aria-label="Your wish for 2027" autoComplete="off" required />
        <button type="submit">Light it ✦</button>
      </form>
      <p className="ft-tip">
        {count ? `${count} lantern${count > 1 ? "s" : ""} glowing in the sky · ` : "Light a lantern with your name and a wish · "}Tap the sky for fireworks
      </p>
    </>
  );
}

export default function KeepThinking({ onPlay }) {
  const root = useRef(null);
  const track = useRef(null); // the tall empty block that gives the page its scroll length
  const canvas = useRef(null);
  const lanterns = useRef(null);
  const fx = useRef(null);
  const live = useRef(false);
  const lanternEls = useRef([]);
  const shown = useRef(new Set()); // lanterns already in the sky, so none appears twice
  const saved = useMemo(loadLanterns, []);

  // Static artwork, built once
  const art = useMemo(() => {
    const r = seeded(4);
    // where on the flight path each gift drop happens (needs the path's geometry)
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", FLIGHT_D);
    const len = p.getTotalLength();
    const lenAtX = (x) => {
      let lo = 0;
      let hi = len;
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2;
        if (p.getPointAtLength(mid).x < x) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const drops = DROP_XS.map((x, i) => {
      const l = lenAtX(x);
      const pt = p.getPointAtLength(l);
      const k = HOUSES.findIndex((h) => h.x > pt.x + 60);
      const house = { ...HOUSES[k < 0 ? HOUSES.length - 1 : k], k: k < 0 ? HOUSES.length - 1 : k };
      return { i, frac: (l / len) * U1, sx: pt.x, sy: pt.y + 34, house };
    });
    const pines = [];
    for (let x = 1700; x < 2400; x += 110 + r() * 90) pines.push({ x, s: 0.5 + r() * 0.4 });
    for (let x = 4450; x < 6150; x += 120 + r() * 140) pines.push({ x, s: 0.45 + r() * 0.45 });
    const front = [];
    for (let x = 300; x < 7500; x += 380 + r() * 420) front.push({ x, s: 0.8 + r() * 0.6 });
    return {
      drops,
      far: peaks(0.3 * CAM_MAX + VW, 640, 2),
      hills: rolling(690, 26, 260, 0.6 * CAM_MAX + VW, 3),
      ground: rolling(744, 5, 320, W, 5),
      frontSnow: rolling(858, 10, 300, 1.25 * CAM_MAX + VW, 6),
      pines,
      front,
      stars: Array.from({ length: 170 }, () => ({ x: r() * 1600, y: r() * 560, r: r() < 0.1 ? 1.8 : 0.5 + r(), d: r() * 5 })),
      heroLights: treePoints(HERO_TREE, 30, 9),
      bulbs: quadPoints(262, 528, 580, 650, 880, 548, 14),
      baubles: treePoints(BIG_TREE, 24, 17, 0.78),
      treeLights: treePoints(BIG_TREE, 46, 5, 0.9),
      garlands: [1, 3, 5].map((i) => {
        const t = treeTiers(BIG_TREE)[i];
        const y0 = t.top + (t.bottom - t.top) * 0.55;
        const hw = t.hw * 0.62;
        return `M${BIG_TREE.x - hw} ${y0 - 26} Q${BIG_TREE.x} ${y0 + 46} ${BIG_TREE.x + hw} ${y0 - 8}`;
      }),
    };
  }, []);

  // Flight progress is eased, so convert each drop's place on the path into film time
  const drops = useMemo(() => art.drops.map((d) => ({ ...d, t: filmT(d.frac) })), [art]);

  const LOG = useMemo(() => [
    { k: "cmd", t: "Santa's flight log", at: 0 },
    { k: "ok", t: "✓ reindeer ........ fed & ready", at: 0 },
    { k: "ok", t: "✓ sleigh .......... packed", at: 0 },
    { k: "ok", t: "✓ cookies ......... taste-tested", at: 0 },
    { k: "wait", t: "★ ready, scroll to fly", at: 0, until: 0.8 },
    { k: "go", t: "★ up, up and away!", at: 0.8 },
    { k: "info", t: "→ flying over the snowy fields", at: 16 },
    ...drops.map((d) => ({ k: "ok", t: `✓ gift ${d.i + 1} of 3 → house #${d.house.k + 1}`, at: d.t + FALL })),
    { k: "ok", t: "✓ every gift delivered", at: 52 },
    { k: "info", t: "→ wrapping the tree in garlands", at: 55.5 },
    { k: "feat", t: "♥ stockings hung", at: 62 },
    { k: "fix", t: "♥ hot cocoa poured", at: 67 },
    { k: "star", t: "★ the star is lit", at: 76 },
    { k: "perf", t: "♥ the whole family together", at: 78 },
    { k: "docs", t: "♥ carols playing", at: 84 },
  ], [drops]);

  useGSAP(
    () => {
      const q = gsap.utils.selector(root);
      const path = q("#ft-flight")[0];
      const len = path.getTotalLength();
      const exit = q("#ft-exit")[0];
      const exitLen = exit.getTotalLength();
      const santa = q(".ft-santa");
      const santaMain = santa[0];
      const santaBack = q(".ft-santaBack")[0];
      const far = q(".ft-far")[0];
      const hills = q(".ft-hills")[0];
      const worlds = q(".ft-world");
      const front = q(".ft-front")[0];
      const moon = q(".ft-moonMove")[0];
      const clip = q("#ft-moonClipC")[0];
      const sleighs = q(".ft-santa .sleigh");
      const logLines = q(".ft-log__line");
      const sil = q(".ft-sil")[0];
      // world chunks that only need drawing while the camera is near them
      const chunks = q("[data-span]").map((el) => {
        const [a, b] = el.dataset.span.split(" ").map(Number);
        return { el, a, b, on: true };
      });
      const houseEls = drops.map((d) => q(`[data-house="${d.house.k}"]`)[0]);
      // lights are grouped for pulsing; put them back in drawing order for staggers
      const byIndex = (sel) => q(sel).sort((a, b) => a.dataset.i - b.dataset.i);
      let silOn = true;
      let parked = null;
      let lastU = null;
      let isBack = false;
      let raysSpin;

      /* Points along both paths, measured once up front. Asking the browser for a point
         on a path (getPointAtLength) is slow, and a scroll frame needs up to a hundred of
         them for the sparkle trail, so frames read this table instead. */
      const LUT_STEP = 2;
      const makeLut = (path, len) => {
        const n = Math.ceil(len / LUT_STEP) + 1;
        const xs = new Float32Array(n);
        const ys = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const pt = path.getPointAtLength(Math.min(len, i * LUT_STEP));
          xs[i] = pt.x;
          ys[i] = pt.y;
        }
        return (L) => {
          const f = Math.max(0, Math.min(n - 1, L / LUT_STEP));
          const i = Math.floor(f);
          const j = Math.min(n - 1, i + 1);
          const k = f - i;
          return { x: xs[i] + (xs[j] - xs[i]) * k, y: ys[i] + (ys[j] - ys[i]) * k };
        };
      };
      const at1 = makeLut(path, len);
      const at2 = makeLut(exit, exitLen);

      /* Sleigh angle along the path, worked out once up front (every 4 units of path).
         The angle is "unwrapped" so the loop turns a smooth full 360 degrees, and softened
         along the path. It depends only on where Santa is, never on scroll speed, so the
         flight looks identical whether you scroll slowly, fast, or backwards. */
      const STEP = 4;
      const makeAngles = (pointAt, len) => {
        const n = Math.ceil(len / STEP) + 1;
        const raw = new Float64Array(n);
        let prev = 0;
        for (let i = 0; i < n; i++) {
          const L = i * STEP;
          const a = pointAt(Math.min(len, L + 8));
          const b = pointAt(Math.max(0, L - 8));
          let ang = (Math.atan2(a.y - b.y, a.x - b.x) * 180) / Math.PI;
          while (ang - prev > 180) ang -= 360;
          while (ang - prev < -180) ang += 360;
          raw[i] = prev = ang;
        }
        const R = 6; // soften over about 50 units of path
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          let sum = 0;
          let c = 0;
          for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) {
            sum += raw[k];
            c++;
          }
          out[i] = sum / c;
        }
        return (L) => {
          const f = Math.max(0, Math.min(n - 1, L / STEP));
          const i = Math.floor(f);
          const j = Math.min(n - 1, i + 1);
          return out[i] + (out[j] - out[i]) * (f - i);
        };
      };
      const angle1 = makeAngles(at1, len);
      const angle2 = makeAngles(at2, exitLen);
      const sizeAt = (p) => (0.92 - 0.2 * Math.min(1, p / 0.08)) * view.size;
      const smooth = (x) => {
        const t = Math.max(0, Math.min(1, x));
        return t * t * (3 - 2 * t);
      };

      /* Santa's pose at flight progress u: position (scene units), angle, facing and depth.
         On the spiral he circles a vertical axis, so his apparent width is cos(angle):
         full width across the front, edge-on at the sides, mirrored behind the tree.
         That is a real turn in depth, not a flip. */
      const pose = (u) => {
        if (u <= U1) {
          const L = (u / U1) * len;
          const pt = at1(L);
          return { x: pt.x, y: pt.y, rot: angle1(L), sx: 1, d: 1, z: 1 };
        }
        if (u >= U2) {
          const L = ((u - U2) / (1 - U2)) * exitLen;
          const pt = at2(L);
          return { x: pt.x, y: pt.y, rot: angle2(L), sx: 1, d: 1, z: 1 };
        }
        const f = (u - U1) / (U2 - U1);
        const th = thAtDist(f * SP_TABLE.len); // even speed along the spiral
        const sp = spiralAt(th);
        const c = Math.cos(th);
        let sx = Math.sign(c || 1) * Math.max(0.1, Math.abs(c));
        let d = SP_SCALE * (0.82 + 0.18 * sp.z); // nearer = bigger
        let rot = -7 * Math.max(-1, Math.min(1, c * 4)); // nose up into the climb
        // ease in and out of the spiral so nothing pops at the joins
        const w = Math.min(smooth(f / 0.07), smooth((1 - f) / 0.07));
        if (w < 1) {
          const from = f < 0.5 ? angle1(len) : angle2(0);
          sx = 1 + (sx - 1) * w;
          d = 1 + (d - 1) * w;
          rot = from + (rot - from) * w;
        }
        return { x: sp.x, y: sp.y, rot, sx, d, z: w > 0.5 ? sp.z : 1 };
      };
      // the back of the sleigh (where sparkles come from), in Santa's own drawing units
      const TAIL = { x: -238, y: 32 };
      const tailOf = (o, s, tx = TAIL.x, ty = TAIL.y) => {
        const r = (o.rot * Math.PI) / 180;
        const lx = tx * s * o.d * o.sx;
        const ly = ty * s * o.d;
        return { x: o.x + lx * Math.cos(r) - ly * Math.sin(r), y: o.y + lx * Math.sin(r) + ly * Math.cos(r) };
      };

      /* ---- draw one frame of the film for flight progress p (0..1) ---- */
      /* The SVG is cropped to fill the screen ("slice"), so a phone in portrait only sees
         a narrow middle strip of the 1600-wide view. Fit the camera and Santa to that strip. */
      const svgEl = q(".ft-svg")[0];
      let view;
      const measure = () => {
        const w = svgEl.clientWidth || window.innerWidth;
        const h = svgEl.clientHeight || window.innerHeight;
        const visW = Math.min(VW, (w / h) * 900);
        const left = (VW - visW) / 2;
        const anchor = Math.max(ANCHOR_X, left + visW * 0.3);
        view = {
          anchor,
          narrow: visW < 1100,
          left,
          visW,
          min: Math.min(0, 470 - anchor),
          // wide screens end as before; narrow ones keep the big tree to the right of the text
          max: visW >= 1100 ? CAM_MAX : BIG_TREE.x - left - visW * 0.5,
          size: Math.min(1, Math.max(0.5, visW / 1100)),
          px: Math.max(w / VW, h / 900), // screen pixels per scene unit
        };
        // where the cropped scene sits on screen, for the sparkle canvas
        view.ox = (w - VW * view.px) / 2;
        view.oy = (h - 900 * view.px) / 2;
      };
      measure();
      const proxy = { p: 0 };

      const render = (scroll) => {
        const p = uOfP(scroll); // flight progress (slow motion around touchdown)
        const o = pose(p);
        const pt = o;
        // camera follows Santa, then holds on the big tree for the spiral and the finale
        const follow = Math.min(view.max, Math.max(view.min, o.x - view.anchor));
        // (a narrow screen sees little of the scene: keep Santa in view through touchdown)
        const h0 = view.narrow ? TOUCH_U : U1 - 0.06;
        const hold = p >= U1 ? 1 : smooth((p - h0) / (U1 - h0));
        let cam = follow + (view.max - follow) * hold;
        if (view.narrow) {
          // never let Santa slide off the left edge on the way in; let go once he is circling
          const keep = o.x - view.left - view.visW * 0.42; // room for the whole sleigh
          const w = p < U1 ? 1 : 1 - smooth((p - U1) / 0.03);
          if (cam > keep) cam -= (cam - keep) * w;
        }
        const s = sizeAt(p);
        const sc = `rotate(${o.rot.toFixed(2)}) scale(${(s * o.d * o.sx).toFixed(3)} ${(s * o.d).toFixed(3)})`;
        const tf = `translate(${(o.x - cam).toFixed(1)} ${o.y.toFixed(1)}) ${sc}`;
        santa.forEach((el) => el.setAttribute("transform", tf));
        // behind the tree he is drawn in the world, before the tree, so the tree hides him
        const back = o.z < 0;
        if (back !== isBack) {
          isBack = back;
          santaMain.style.display = back ? "none" : "";
          santaBack.style.display = back ? "" : "none";
        }
        if (back) santaBack.setAttribute("transform", `translate(${o.x.toFixed(1)} ${o.y.toFixed(1)}) ${sc}`);
        far.setAttribute("transform", `translate(${(-cam * 0.3).toFixed(1)} 0)`);
        hills.setAttribute("transform", `translate(${(-cam * 0.6).toFixed(1)} 0)`);
        worlds.forEach((el) => el.setAttribute("transform", `translate(${(-cam).toFixed(1)} 0)`));
        front.setAttribute("transform", `translate(${(-cam * 1.25).toFixed(1)} 0)`);
        moon.setAttribute("transform", `translate(${(-cam * MOON.par).toFixed(1)} 0)`);
        const moonX = MOON.x - cam * MOON.par;
        clip.setAttribute("cx", moonX.toFixed(1));
        const nearMoon = Math.abs(pt.x - cam - moonX) < MOON.r + 260 && Math.abs(pt.y - MOON.y) < MOON.r + 120;
        if (nearMoon !== silOn) {
          silOn = nearMoon;
          sil.style.display = nearMoon ? "" : "none";
        }
        chunks.forEach((c) => {
          const on = c.b > cam - 160 && c.a < cam + VW + 160;
          if (on !== c.on) {
            c.on = on;
            c.el.style.display = on ? "" : "none";
          }
        });
        const park = p < 0.003;
        if (park !== parked) {
          parked = park;
          sleighs.forEach((sl) => sl.classList.toggle("is-parked", park));
        }
        // sparkles: hand the trail canvas every point the sleigh passed through since the
        // last frame, sampled along the flight, so a fast scroll still draws the true curve.
        // Behind the tree there is no trail; in front, the trail is the garland being drawn.
        trail.cam = cam;
        trail.px = view.px;
        trail.ox = view.ox;
        trail.oy = view.oy;
        const du = lastU === null ? 0 : p - lastU;
        if (Math.abs(du) > 1e-6 && !park) {
          const n = Math.min(120, Math.ceil(Math.abs(du) * 1500));
          for (let k = 1; k <= n; k++) {
            const ok = pose(lastU + (du * k) / n);
            if (ok.z > 0.25) trail.points.push(tailOf(ok, sizeAt(lastU + (du * k) / n)));
          }
          trail.v++;
        }
        // touchdown: the runners kick up a puff of snow (only flying forward)
        if (lastU !== null && lastU < TOUCH_U && p >= TOUCH_U) {
          const t = pose(TOUCH_U);
          const sz = sizeAt(TOUCH_U);
          [-200, -170, -130].forEach((rx) => trail.bursts.push(tailOf(t, sz, rx, 60)));
          trail.v++;
        }
        if (lastU === null) trail.v++;
        lastU = p;
      };

      /* ---- fireworks ---- */
      fx.current = createFireworks(canvas.current);
      let auto;
      let second;
      const setLive = (on) => {
        if (on === live.current) return;
        live.current = on;
        root.current.classList.toggle("is-live", on);
        clearInterval(auto);
        clearTimeout(second);
        if (on && !reduceMotion) {
          fx.current.random();
          second = setTimeout(() => fx.current?.random(), 350);
          auto = setInterval(() => {
            if (!game.open) fx.current?.random();
          }, 1400);
        }
      };

      const onTime = (t) => {
        logLines.forEach((el) => {
          const until = el.dataset.until ? Number(el.dataset.until) : Infinity;
          el.classList.toggle("is-on", t >= Number(el.dataset.at) && t < until);
        });
        drops.forEach((d, i) => houseEls[i]?.classList.toggle("is-lit", t >= d.t + FALL));
        setLive(t >= FIRE_AT);
        raysSpin?.paused(t < SPIRAL_T[1]);
        // lanterns glow in the sky for the whole flight, once Santa leaves the workshop
        root.current.classList.toggle("is-sky", t >= 6);
      };

      const garl = q(".ft-garland");
      garl.forEach((g) => {
        const l = g.getTotalLength();
        gsap.set(g, { strokeDasharray: l, strokeDashoffset: l });
      });

      render(0);
      const onResize = () => {
        measure();
        render(proxy.p);
      };
      window.addEventListener("resize", onResize);

      /* ---- the film: scroll plays this one timeline ----
         The scene is position: fixed and never moves; scrolling the track below plays it.
         (Pinning swapped the scene between normal and fixed positioning, which made it jump
         and stick on phones, most of all in iOS rubber-band scrolling at the top.) */
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        onUpdate: () => onTime(tl.time()),
        scrollTrigger: { trigger: track.current, start: "top top", end: "bottom bottom", scrub: 1.5 },
      });
      tl.to(proxy, { p: 1, duration: T, ease: "power1.inOut", onUpdate: () => render(proxy.p) }, 0)
        // opening titles leave
        .to(".ft-titleWrap", { yPercent: -60, opacity: 0, ...blur(10), duration: 4, ease: "power1.in" }, 0)
        .to(".ft-hint", { opacity: 0, duration: 1 }, 0)
        // one sky: sunset into night
        .to(".ft-sun", { y: 300, duration: 22 }, 0)
        .to(".ft-sunGlow", { opacity: 0, duration: 16 }, 3)
        .to(".ft-nightSky", { opacity: 1, duration: 20 }, 4)
        .to(".ft-nightLand", { opacity: 1, duration: 20 }, 4)
        .to(".ft-stars", { opacity: 1, duration: 16 }, 8)
        .to(".ft-moonG", { opacity: 1, duration: 14 }, 10)
        .to(".ft-aurora", { opacity: 0.4, duration: 12 }, 22)
        .to(".ft-aurora", { opacity: 0.12, duration: 10 }, 76)
        .to(".ft-moonG", { opacity: 0, duration: 6 }, 70)
        .to(".ft-treeGlow", { opacity: 1, duration: 6 }, SPIRAL_T[0] + 4)
        // he bursts off the top and the star ignites behind him
        .fromTo(".ft-bigStar", { scale: 0, rotation: -200, transformOrigin: "50% 50%" }, { scale: 1, rotation: 0, duration: 1.6, ease: "back.out(2)" }, SPIRAL_T[1] + 0.2)
        .fromTo(".ft-rays", { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 1.4, ease: "power2.out" }, SPIRAL_T[1] + 0.9)
        // closing message
        .to(".ft-log", { opacity: 0, y: 20, duration: 2 }, 90)
        .fromTo(".ft-meta", { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 1 }, 91)
        .fromTo(".ft-char", { opacity: 0, yPercent: 80, rotate: 8 }, { opacity: 1, yPercent: 0, rotate: 0, stagger: 0.12, duration: 1, ease: "power3.out" }, 91.5)
        .fromTo(".ft-sub", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 1 }, 94)
        .fromTo(".ft-signoff, .ft-wish, .ft-tip, .ft-play", { opacity: 0, y: 24 }, { opacity: 1, y: 0, stagger: 0.5, duration: 1 }, 95);

      /* the big tree comes alive as Santa spirals up it:
         each pass across the front draws that tier's garland, left to right, under his trail;
         baubles pop on and lights switch on from the bottom up, just behind him */
      GARLANDS.forEach((g, k) => {
        const a = Math.max(TH0, 2 * Math.PI * k - 1.15);
        const b = 2 * Math.PI * k + 1.15;
        // garland elements are drawn top tier first, so the bottom one is last
        tl.to(garl[GARLANDS.length - 1 - k], { strokeDashoffset: 0, duration: spiralTime(b) - spiralTime(a) }, spiralTime(a));
      });
      const bottomUp = (sel) => q(sel).sort((a, b) => b.dataset.y - a.dataset.y);
      const climb = (els, from, to, vars) => {
        // each element appears when Santa climbs past its height
        els.forEach((el) => {
          const y = Number(el.dataset.y);
          const k = (PASS_Y[0] - y) / (PASS_Y[0] - PASS_Y[2]); // 0 at the bottom pass, 1 at the top
          const th = TH0 + Math.max(0, Math.min(1, k)) * (4 * Math.PI - TH0);
          tl.fromTo(el, from, { ...to, ...vars }, Math.min(SPIRAL_T[1] - 1, spiralTime(th) + 0.6));
        });
      };
      climb(bottomUp(".ft-bauble"), { scale: 0, transformOrigin: "50% 0%" }, { scale: 1, transformOrigin: "50% 0%" }, { duration: 1, ease: "back.out(3)" });
      climb(bottomUp(".ft-tlight"), { opacity: 0 }, { opacity: 1 }, { duration: 0.5 });

      // gift drops (in world coordinates, so they stay with the houses)
      drops.forEach((d) => {
        const g = `.ft-gift-${d.i}`;
        tl.fromTo(g, { opacity: 0 }, { opacity: 1, duration: 0.1 }, d.t)
          .fromTo(g, { x: d.sx, y: d.sy, rotation: -20, scale: 1.3 }, { x: d.house.cx, y: d.house.cy, rotation: 340, scale: 0.7, ease: "power1.in", duration: FALL }, d.t)
          .to(g, { opacity: 0, duration: 0.15 }, d.t + FALL - 0.1);
      });

      // captions along the way
      const caps = q(".ft-cap");
      [[5, 16], [24, 40], [46, 57], [77, 90]].forEach(([a, b], i) => {
        tl.fromTo(caps[i], { opacity: 0, y: 40, ...blur(10) }, { opacity: 1, y: 0, ...blur(0), duration: 2, ease: "power2.out" }, a);
        tl.to(caps[i], { opacity: 0, y: -40, ...blur(10), duration: 2, ease: "power2.in" }, b - 2);
      });

      // (kept paused until the star is lit: a spinning invisible group still repaints the scene)
      raysSpin = gsap.to(".ft-rays", { rotation: 360, duration: 60, repeat: -1, ease: "none", transformOrigin: "50% 50%", paused: true });

      if (reduceMotion)
        return () => {
          window.removeEventListener("resize", onResize);
          fx.current?.destroy();
        };
      // (reduced motion: no intro, no parallax, no auto fireworks)

      /* ---- opening: the workshop lights switch on ---- */
      gsap
        .timeline({ delay: 0.2 })
        .from(".ft-char0", { yPercent: 110, rotate: 10, opacity: 0, stagger: 0.05, duration: 1.1, ease: "expo.out" })
        .from(".xm-hat", { y: -260, rotate: -90, opacity: 0, duration: 1.2, ease: "bounce.out" }, 0.5)
        .from(".ft-tagline", { y: 20, opacity: 0, duration: 0.8, ease: "power3.out" }, 0.7)
        .from(byIndex(".ft-bulb"), { opacity: 0.15, stagger: 0.07, duration: 0.2 }, 0.6)
        .from(".ft-heroLight", { opacity: 0, scale: 0, transformOrigin: "50% 50%", stagger: 0.03, duration: 0.3, ease: "back.out(3)" }, 0.8)
        .from(".ft-heroStar", { scale: 0, rotation: -180, transformOrigin: "50% 50%", duration: 1, ease: "back.out(2)" }, 1.6);

      /* ---- mouse parallax ---- */
      const layers = q("[data-depth]").map((el) => ({
        x: gsap.quickTo(el, "x", { duration: 1.2, ease: "power3" }),
        y: gsap.quickTo(el, "y", { duration: 1.2, ease: "power3" }),
        d: Number(el.dataset.depth),
      }));
      const tx = gsap.quickTo(".ft-title", "rotationY", { duration: 1, ease: "power3" });
      const ty = gsap.quickTo(".ft-title", "rotationX", { duration: 1, ease: "power3" });
      const move = (e) => {
        const px = e.clientX / window.innerWidth - 0.5;
        const py = e.clientY / window.innerHeight - 0.5;
        layers.forEach((l) => {
          l.x(-px * l.d);
          l.y(-py * l.d * 0.4);
        });
        tx(px * 14);
        ty(-py * 10);
      };
      window.addEventListener("pointermove", move);

      return () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("resize", onResize);
        clearInterval(auto);
        clearTimeout(second);
        fx.current?.destroy();
      };
    },
    { scope: root }
  );

  const onClick = (e) => {
    if (!live.current || e.target.closest("form, button")) return;
    const r = canvas.current.getBoundingClientRect();
    fx.current?.launch(e.clientX - r.left, e.clientY - r.top);
  };

  /* A glowing lantern with someone's name and wish. It rises to the sky, then
     drifts there slowly for good. textContent keeps the typed text as plain text. */
  const addLantern = (data, from, index) => {
    const host = lanterns.current;
    if (!host) return;
    const el = document.createElement("div");
    el.className = "ft-lantern";
    const body = document.createElement("span");
    body.className = "ft-lantern__body";
    const who = document.createElement("span");
    who.className = "ft-lantern__name";
    who.textContent = data.name;
    const text = document.createElement("span");
    text.className = "ft-lantern__text";
    text.textContent = data.wish;
    el.append(body, who, text);
    host.append(el);

    // a random spot in the upper sky
    // (falls back to the window size if the page has not laid out yet)
    const spot = (fx = Math.random(), fy = Math.random()) => ({
      x: (host.clientWidth || window.innerWidth) * (0.04 + fx * 0.84),
      y: (host.clientHeight || window.innerHeight) * (0.04 + fy * 0.4),
    });
    const drift = () => {
      const s = spot();
      gsap.to(el, { x: s.x, y: s.y, duration: 12 + Math.random() * 10, ease: "sine.inOut", onComplete: drift });
    };
    // restored lanterns are spread out on purpose so they never start stacked
    const first = index === undefined ? spot() : spot((index * 0.618 + 0.1) % 1, (index * 0.37 + 0.2) % 1);
    if (reduceMotion) {
      gsap.set(el, first);
    } else if (from) {
      gsap.set(el, from);
      gsap.from(el, { scale: 0.3, opacity: 0, duration: 0.8, ease: "back.out(2)" });
      gsap.to(el, { x: first.x, y: first.y, duration: 6, ease: "sine.inOut", onComplete: drift });
    } else {
      gsap.set(el, first);
      drift();
    }
    if (!reduceMotion) {
      gsap.to(el, { rotation: 5, yoyo: true, repeat: -1, duration: 2 + Math.random() * 1.5, ease: "sine.inOut", delay: -Math.random() * 3 });
    }

    lanternEls.current.push(el);
    shown.current.add(lanternKey(data));
    if (lanternEls.current.length > MAX_LANTERNS) {
      const old = lanternEls.current.shift();
      gsap.killTweensOf(old);
      old.remove();
    }
    window.dispatchEvent(new CustomEvent(COUNT_EVENT, { detail: lanternEls.current.length }));
  };

  // Bring back the lanterns lit earlier in this browser, then add the family's from the server
  useEffect(() => {
    let alive = true;
    saved.forEach((d, i) => addLantern(d, null, i));
    fetchShared().then((list) => {
      if (!alive || !list) return;
      list
        .filter((d) => !shown.current.has(lanternKey(d)))
        .forEach((d, i) => addLantern(d, null, saved.length + i));
    });
    return () => {
      alive = false;
      shown.current.clear();
      lanternEls.current.forEach((el) => {
        gsap.killTweensOf(el);
        el.remove();
      });
      lanternEls.current = [];
    };
  }, []);

  const lightLantern = (data, f) => {
    const h = lanterns.current.getBoundingClientRect();
    addLantern(data, { x: f.right - h.left - 90, y: f.top - h.top - 60 });
    if (!reduceMotion) setTimeout(() => fx.current?.random(), 500);
  };

  return (
    <>
    <div className="ft-track" ref={track} aria-hidden="true" />
    <section className="ft" ref={root} onClick={onClick}>
      <svg className="ft-svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="ft-dusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a0a24" />
            <stop offset="0.42" stopColor="#7a1530" />
            <stop offset="0.72" stopColor="#d24a3c" />
            <stop offset="0.9" stopColor="#f6a15e" />
          </linearGradient>
          <linearGradient id="ft-night" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#070b1e" />
            <stop offset="0.6" stopColor="#141a42" />
            <stop offset="1" stopColor="#3a1532" />
          </linearGradient>
          <radialGradient id="ft-sunG">
            <stop offset="0" stopColor="#fff1c9" stopOpacity="0.9" />
            <stop offset="0.25" stopColor="#ffc277" stopOpacity="0.45" />
            <stop offset="1" stopColor="#ff7a50" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ft-moonGlow">
            <stop offset="0" stopColor="#fff2cf" stopOpacity="0.5" />
            <stop offset="0.35" stopColor="#ffe2a6" stopOpacity="0.14" />
            <stop offset="1" stopColor="#ffe2a6" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ft-moonFace" cx="0.4" cy="0.38" r="0.7">
            <stop offset="0" stopColor="#fffaf0" />
            <stop offset="0.7" stopColor="#f6e7c6" />
            <stop offset="1" stopColor="#e2cc9e" />
          </radialGradient>
          <linearGradient id="ft-auroraG" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#4ade80" stopOpacity="0" />
            <stop offset="0.3" stopColor="#4ade80" />
            <stop offset="0.7" stopColor="#38bdf8" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ft-mtn" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8a3350" />
            <stop offset="1" stopColor="#4a1838" />
          </linearGradient>
          <linearGradient id="ft-hill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffe0d6" />
            <stop offset="1" stopColor="#d79aa8" />
          </linearGradient>
          <linearGradient id="ft-snow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff6f2" />
            <stop offset="1" stopColor="#ecdde8" />
          </linearGradient>
          <linearGradient id="ft-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fff2c4" />
            <stop offset="0.45" stopColor="#d6a748" />
            <stop offset="1" stopColor="#f3d88e" />
          </linearGradient>
          <linearGradient id="ft-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffd98a" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ft-ray" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#ffe7a8" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ffe7a8" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="ft-halo">
            <stop offset="0" stopColor="#ffcf6e" stopOpacity="0.7" />
            <stop offset="1" stopColor="#ffcf6e" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ft-smokeG">
            <stop offset="0" stopColor="#f2e6f0" stopOpacity="0.7" />
            <stop offset="1" stopColor="#f2e6f0" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ft-treeGlowG">
            <stop offset="0" stopColor="#ffcf6e" stopOpacity="0.4" />
            <stop offset="0.5" stopColor="#ff9a4d" stopOpacity="0.1" />
            <stop offset="1" stopColor="#ff9a4d" stopOpacity="0" />
          </radialGradient>
          {BAUBLE_COLORS.map((c, i) => (
            <radialGradient key={i} id={`ft-b${i}`} cx="0.35" cy="0.3" r="0.8">
              <stop offset="0" stopColor={c[0]} />
              <stop offset="0.5" stopColor={c[1]} />
              <stop offset="1" stopColor={c[2]} />
            </radialGradient>
          ))}
          <pattern id="ft-candy" width="16" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
            <rect width="16" height="32" fill="#fff" />
            <rect width="16" height="14" fill="#d4202a" />
          </pattern>
          <filter id="ft-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="ft-blur60" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="40" />
          </filter>
          <clipPath id="ft-moonClip">
            <circle id="ft-moonClipC" cx={MOON.x} cy={MOON.y} r={MOON.r} />
          </clipPath>
          <path id="ft-flight" d={FLIGHT_D} />
          <path id="ft-exit" d={EXIT_D} />
        </defs>

        {/* ---------- one sky, sunset to night ---------- */}
        <rect x="-200" y="-200" width="2000" height="1300" fill="url(#ft-dusk)" />
        <rect className="ft-nightSky" x="-200" y="-200" width="2000" height="1300" fill="url(#ft-night)" opacity="0" />
        <g className="ft-stars" opacity="0" fill="#fff">
          {[0, 1, 2].map((k) => (
            <g key={k} className="ft-twinkle" style={{ animationDelay: `${-k * 1.1}s`, animationDuration: `${2.4 + k * 0.7}s` }}>
              {art.stars.map((s, i) => (i % 3 === k ? <circle key={i} cx={s.x} cy={s.y} r={s.r} /> : null))}
            </g>
          ))}
        </g>
        {lite ? (
          // the same band without a 40px blur: soft edges from stacked see-through strokes
          <g className="ft-aurora" opacity="0" fill="none" stroke="url(#ft-auroraG)" strokeLinecap="round" strokeOpacity="0.09">
            {[170, 150, 130, 112, 95, 79, 64, 50, 37, 25].map((w) => (
              <path key={w} d="M-100 300 C 200 170, 500 320, 800 245 S 1400 165, 1900 285" strokeWidth={w} />
            ))}
          </g>
        ) : (
          <g className="ft-aurora" filter="url(#ft-blur60)" opacity="0">
            <path className="ft-aurora__band" d="M-100 260 C 200 120, 500 330, 800 200 S 1400 120, 1900 240 L1900 330 C 1400 210, 1100 300, 800 290 S 200 230, -100 360 Z" fill="url(#ft-auroraG)" />
          </g>
        )}
        <g data-depth="10">
          <circle className="ft-sunGlow" cx="760" cy="640" r="560" fill="url(#ft-sunG)" />
          <circle className="ft-sun" cx="760" cy="620" r="86" fill="#ffe3a8" />
        </g>
        <g className="ft-moonG" opacity="0">
          <g className="ft-moonMove">
            <circle cx={MOON.x} cy={MOON.y} r={MOON.r * 3.2} fill="url(#ft-moonGlow)" />
            <circle cx={MOON.x} cy={MOON.y} r={MOON.r} fill="url(#ft-moonFace)" />
            <g fill="#d9c49a" opacity="0.45">
              <circle cx={MOON.x - 40} cy={MOON.y - 30} r="17" />
              <circle cx={MOON.x + 32} cy={MOON.y + 20} r="24" />
              <circle cx={MOON.x - 16} cy={MOON.y + 48} r="10" />
            </g>
          </g>
        </g>

        {/* ---------- land, far to near (each layer slides at its own speed) ---------- */}
        <g data-depth="18">
          <g className="ft-far">
            <path d={art.far.d} fill="url(#ft-mtn)" />
            <path d={art.far.caps} fill="#ffd9d0" />
          </g>
        </g>
        <g data-depth="28">
          <g className="ft-hills">
            <path d={art.hills} fill="url(#ft-hill)" />
          </g>
        </g>
        <g data-depth="40">
          <g className="ft-world">
            <path d={art.ground} fill="url(#ft-snow)" />
            <g data-span="-100 1520">
              <Workshop />
              <NorthPole />
              <FirTree {...HERO_TREE} />
            </g>
            <g data-span="1600 2500">
              {art.pines.filter((p) => p.x < 3000).map((p, i) => (
                <FirTree key={i} x={p.x} baseY={750} h={260 * p.s} w={150 * p.s} n={4} />
              ))}
            </g>
            <g data-span="4350 6250">
              {art.pines.filter((p) => p.x > 3000).map((p, i) => (
                <FirTree key={i} x={p.x} baseY={750} h={260 * p.s} w={150 * p.s} n={4} />
              ))}
            </g>
            <g data-span="2450 4380">{HOUSES.map((h, i) => HouseBase(h, i))}</g>
            <g data-span="6130 7270">
            {/* Santa while he is behind the big tree (the tree is drawn after, so it hides him) */}
            <g className="ft-santaBack" style={{ display: "none" }}>
              <SleighGroup />
            </g>
            <FirTree {...BIG_TREE} />
              <rect x={BIG_TREE.x - 230} y={BIG_TREE.baseY - 56} width="90" height="62" rx="4" fill="#c3121b" />
              <rect x={BIG_TREE.x - 192} y={BIG_TREE.baseY - 56} width="14" height="62" fill="url(#ft-gold)" />
              <rect x={BIG_TREE.x + 120} y={BIG_TREE.baseY - 44} width="76" height="50" rx="4" fill="#2f7fd0" />
              <rect x={BIG_TREE.x + 151} y={BIG_TREE.baseY - 44} width="14" height="50" fill="#f3d88e" />
              <rect x={BIG_TREE.x - 80} y={BIG_TREE.baseY - 34} width="60" height="40" rx="4" fill="#2e9e5b" />
              <rect x={BIG_TREE.x - 56} y={BIG_TREE.baseY - 34} width="12" height="40" fill="#fff" />
            </g>
          </g>
        </g>
        <g data-depth="70">
          <g className="ft-front">
            {art.front.map((p, i) => (
              <FirTree key={i} x={p.x} baseY={930} h={260 * p.s} w={170 * p.s} n={4} />
            ))}
            <path d={art.frontSnow} fill="#fff" />
          </g>
        </g>

        {/* moonlight over all the land: multiplied, so snow turns night-blue */}
        <rect className="ft-nightLand" x="-200" y="-200" width="2000" height="1300" fill="#8f9bd6" opacity="0" />

        {/* ---------- things that glow stay above the night light ---------- */}
        <g data-depth="40">
          <g className="ft-world">
            <g data-span="-100 1520">
              <WorkshopLights />
              <path d="M262 528 Q580 650 880 548" fill="none" stroke="#2a1a10" strokeWidth="2" />
              {/* lights pulse in four groups (one animation per group, not per bulb) */}
              <g filter={GLOW}>
                {[0, 1, 2, 3].map((k) => (
                  <g key={k} className="ft-pulse" style={{ animationDelay: `${-k * 0.4}s` }}>
                    {art.bulbs.map((b, i) => (i % 4 === k ? <ellipse key={i} className="ft-bulb" data-i={i} cx={b.x} cy={b.y + 7} rx="5" ry="7" fill={BULBS[k]} /> : null))}
                    {art.heroLights.map((p, i) => (i % 4 === k ? <circle key={i} className="ft-heroLight" cx={p.x} cy={p.y} r={3 + p.r * 2} fill={BULBS[k]} /> : null))}
                  </g>
                ))}
              </g>
              <polygon className="ft-heroStar" points="118,312 127,336 152,336 132,351 140,376 118,361 96,376 104,351 84,336 109,336" fill="url(#ft-gold)" filter={GLOW} />
            </g>
            <g data-span="2450 4380">
              {HOUSES.map((h, i) => HouseLights(h, i))}
              {drops.map((d) => (
                <Gift key={d.i} i={d.i} />
              ))}
            </g>
            <g data-span="6130 7270">

            {/* the big tree's decorations */}
            <circle className="ft-treeGlow" cx={BIG_TREE.x} cy={BIG_TREE.baseY - BIG_TREE.h * 0.45} r={BIG_TREE.h * 0.7} fill="url(#ft-treeGlowG)" opacity="0" />
            <g transform={`translate(${BIG_TREE.x} ${BIG_TOP - 6})`}>
              <g className="ft-rays" opacity="0">
                {Array.from({ length: 12 }, (_, i) => (
                  <path key={i} d="M0 0 L-6 -130 L6 -130 Z" fill="url(#ft-ray)" transform={`rotate(${i * 30})`} />
                ))}
              </g>
            </g>
            <g fill="none" stroke="url(#ft-gold)" strokeWidth="5" strokeLinecap="round">
              {art.garlands.map((d, i) => (
                <path key={i} className="ft-garland" d={d} />
              ))}
            </g>
            <g filter={GLOW}>
              {[0, 1, 2, 3].map((k) => (
                <g key={k} className="ft-pulse" style={{ animationDelay: `${-k * 0.45}s` }}>
                  {art.treeLights.map((p, i) => (i % 4 === k ? <circle key={i} className="ft-tlight" data-i={i} data-y={p.y} cx={p.x} cy={p.y} r={2.6 + p.r * 2} fill={BULBS[k]} opacity="0" /> : null))}
                </g>
              ))}
            </g>
            {art.baubles.map((b, i) => {
              const rad = 11 + b.r * 7;
              return (
                <g key={i} className="ft-bauble" data-y={b.y}>
                  <line x1={b.x} y1={b.y - rad - 8} x2={b.x} y2={b.y - rad} stroke="#d9b25a" strokeWidth="1.2" />
                  <rect x={b.x - 4} y={b.y - rad - 4} width="8" height="6" rx="1.5" fill="url(#ft-gold)" />
                  <circle cx={b.x} cy={b.y} r={rad} fill={`url(#ft-b${i % 4})`} />
                  <ellipse cx={b.x - rad * 0.35} cy={b.y - rad * 0.35} rx={rad * 0.25} ry={rad * 0.15} fill="#fff" opacity="0.6" />
                </g>
              );
            })}
            <g transform={`translate(${BIG_TREE.x} ${BIG_TOP - 6}) scale(1.6)`}>
              <polygon className="ft-bigStar" points="0,-26 8,-8 27,-8 12,4 18,24 0,12 -18,24 -12,4 -27,-8 -8,-8" fill="url(#ft-gold)" filter={GLOW} />
            </g>
            </g>
          </g>
        </g>

        {/* ---------- Santa (screen space; the camera follows him) ---------- */}
        <g className="ft-santa">
          <SleighGroup />
        </g>
        <g className="ft-sil" clipPath="url(#ft-moonClip)">
          <g className="ft-santa">
            <SleighGroup silhouette />
          </g>
        </g>
      </svg>

      <canvas ref={canvas} className="ft-canvas" aria-hidden="true" />
      <div ref={lanterns} className="ft-lanterns" aria-hidden="true" />

      {/* opening titles */}
      <div className="ft-titleWrap">
        <h1 className="ft-title" aria-label={HERO_TITLE}>
          {HERO_TITLE.split("").map((c, i) => (
            <span key={i} className="ft-char0" aria-hidden="true">
              {i === 0 ? (
                <span className="kt__hatWrap">
                  <SantaHat />
                  {c}
                </span>
              ) : c === " " ? (
                " "
              ) : (
                c
              )}
            </span>
          ))}
        </h1>
        <p className="ft-tagline">{HERO_LINE}</p>
      </div>

      {/* captions along the flight */}
      <div className="ft-caps">
        <div className="ft-cap">
          <p className="ft-cap__meta">Christmas Eve · nearly midnight</p>
          <h2>
            Santa is <em>on his way.</em>
          </h2>
          <p>Keep scrolling. You are flying the sleigh.</p>
        </div>
        <div className="ft-cap">
          <p className="ft-cap__meta">Over the rooftops</p>
          <h2>
            Every chimney. Every home. <em>Every heart.</em>
          </h2>
        </div>
        <div className="ft-cap">
          <p className="ft-cap__meta">All through the night</p>
          <h2>
            Gifts delivered. <em>Joy everywhere.</em>
          </h2>
        </div>
      </div>
      <div className="ft-caps ft-caps--left">
        <div className="ft-cap">
          <Countdown />
          <p>Hang the stockings. Warm the cocoa.</p>
        </div>
      </div>

      {/* terminal log that keeps running through the whole flight */}
      <div className="ft-log" aria-hidden="true">
        {LOG.map((l, i) => (
          <div key={i} className={`ft-log__line ft-log__line--${l.k} ${l.at <= 0 && !(l.until <= 0) ? "is-on" : ""}`} data-at={l.at} data-until={l.until ?? ""} style={l.at <= 0 ? { animationDelay: `${0.9 + i * 0.4}s` } : undefined}>
            {l.t}
          </div>
        ))}
      </div>

      {/* closing message */}
      <div className="ft-msg">
        <p className="ft-meta">25 December · midnight</p>
        <h2 className="ft-msgTitle" aria-label={LINE_1}>
          {LINE_1.split(" ").map((word, w) => (
            <span className="ft-word" key={w} aria-hidden="true">
              {word.split("").map((c, i) => (
                <span className="ft-char" key={i}>
                  {c}
                </span>
              ))}
            </span>
          ))}
        </h2>
        <p className="ft-sub">
          and a very happy <span className="grad">2027</span>
        </p>
        <p className="ft-signoff">
          <span className="ft-heart">♥</span> {SIGN_OFF}
        </p>
        <WishForm onLight={lightLantern} initialCount={saved.length} />
        {onPlay && (
          <button type="button" className="ft-play" onClick={onPlay}>
            <span className="ft-play__icon" aria-hidden="true">▶</span> Play: help Santa deliver the gifts
          </button>
        )}
      </div>

      <button className="ft-hint" onClick={() => scrollToEl(window.innerHeight * 1.5)}>
        <span className="kt__mouse">
          <span />
        </span>
        Scroll to fly with Santa
      </button>
    </section>
    </>
  );
}
