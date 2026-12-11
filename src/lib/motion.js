import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { useGSAP } from "@gsap/react";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger, MotionPathPlugin, useGSAP);

export const reduceMotion =
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Phones and tablets: blur filters and soft glows are drawn on the CPU there (Safari above
   all) and every frame repaints the whole scene, so they get a lighter version of the
   same look. html.lite lets the CSS do the same. */
export const lite =
  typeof window !== "undefined" && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
if (lite) document.documentElement.classList.add("lite");
// canvases: a sharp enough picture without drawing 9 pixels for every CSS pixel
export const canvasDpr = () => Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);

/* Smooth scrolling, kept in step with GSAP's clock so pinned scenes never jitter. */
let lenis = null;
export function startSmoothScroll() {
  if (lenis || reduceMotion) return () => {};
  lenis = new Lenis({ duration: 1.15, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);
  const tick = (time) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return () => {
    gsap.ticker.remove(tick);
    lenis.destroy();
    lenis = null;
  };
}

/* While the sleigh game is open the film behind it holds still: no scrolling,
   no automatic fireworks. */
export const game = { open: false };
export function setGameOpen(on) {
  game.open = on;
  if (lenis) on ? lenis.stop() : lenis.start();
  document.documentElement.classList.toggle("is-playing", on);
}

export function scrollToEl(target) {
  if (lenis) lenis.scrollTo(target, { duration: 2 });
  else if (typeof target === "number") window.scrollTo({ top: target, behavior: "smooth" });
  else document.querySelector(target)?.scrollIntoView({ behavior: "smooth" });
}

/* ---------- Sparkle trail hand-off ----------
   The film pushes the points the back of the sleigh passed through (scene units),
   plus the current camera and scene-to-screen mapping. The trail canvas turns them
   into dust. v changes whenever Santa moves, so the canvas can sleep otherwise. */
export const trail = { v: 0, points: [], bursts: [], cam: 0, px: 1, ox: 0, oy: 0 };

export { gsap, ScrollTrigger, useGSAP };
