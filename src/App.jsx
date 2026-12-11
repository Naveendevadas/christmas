import { useEffect, useRef } from "react";
import KeepThinking from "./components/KeepThinking.jsx";
import SparkleTrail from "./components/SparkleTrail.jsx";
import { Snowfall } from "./components/Decor.jsx";
import { gsap, useGSAP, startSmoothScroll, ScrollTrigger } from "./lib/motion.js";
import "./sections.css";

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
  useEffect(() => {
    const stop = startSmoothScroll();
    // Fonts change text widths, so re-measure the pinned film once they load
    document.fonts?.ready.then(() => ScrollTrigger.refresh());
    return stop;
  }, []);

  return (
    <main>
      <ScrollProgress />
      <KeepThinking />
      <Snowfall count={60} />
      <SparkleTrail />
    </main>
  );
}
