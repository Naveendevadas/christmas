import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import KeepThinking from "./components/KeepThinking.jsx";
import SparkleTrail from "./components/SparkleTrail.jsx";
import { Snowfall } from "./components/Decor.jsx";
import { gsap, useGSAP, startSmoothScroll, ScrollTrigger, lite } from "./lib/motion.js";
import "./sections.css";

// the sleigh game loads only when someone presses Play
const SkyRun = lazy(() => import("./components/SkyRun.jsx"));
// the film never needs to redraw when the game opens or closes
const Film = memo(KeepThinking);

/* Candy-cane progress bar along the top: how far through the film you are */
function ScrollProgress() {
  const bar = useRef(null);
  useGSAP(() => {
    gsap.to(bar.current, {
      scaleX: 1,
      ease: "none",
      scrollTrigger: { trigger: document.documentElement, start: 0, end: "max", scrub: 0.3 },
    });
  });
  return <div className="progress" ref={bar} aria-hidden="true" />;
}

export default function App() {
  const [playing, setPlaying] = useState(false);
  const play = useCallback(() => setPlaying(true), []);
  const close = useCallback(() => setPlaying(false), []);
  useEffect(() => {
    const stop = startSmoothScroll();
    // Fonts change text widths, so re-measure the pinned film once they load
    document.fonts?.ready.then(() => ScrollTrigger.refresh());
    return stop;
  }, []);

  return (
    <main>
      <ScrollProgress />
      <Film onPlay={play} />
      <Snowfall count={lite ? 32 : 60} />
      <SparkleTrail />
      {playing && (
        <Suspense fallback={null}>
          <SkyRun onClose={close} />
        </Suspense>
      )}
    </main>
  );
}
