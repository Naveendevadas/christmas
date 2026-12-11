import { forwardRef } from "react";

/*
  Santa, sleigh and three reindeer, drawn facing right.
  Rendered as an SVG <g> so it can fly along a path inside any SVG scene.
  The drawing is centred on (0,0) so motion paths carry it by its middle.

  silhouette: one flat colour (currentColor), for crossing the moon.
*/

function Reindeer({ x, y, lead = false, delay = 0 }) {
  return (
    <g transform={`translate(${x} ${y})`} className="rd" style={{ "--d": `${delay}s` }}>
      {/* back legs, kick backwards */}
      <g className="rd__legs rd__legs--back">
        <path className="s s--leg" d="M-18 5 L-32 15 L-44 13" />
        <path className="s s--leg" d="M-13 7 L-27 19 L-39 20" />
      </g>
      {/* front legs, reach forwards */}
      <g className="rd__legs rd__legs--front">
        <path className="s s--leg" d="M15 5 L28 16 L41 12" />
        <path className="s s--leg" d="M10 7 L23 20 L36 18" />
      </g>
      <path className="f f--fur" d="M-27 -4 L-34 -9 L-29 1 Z" />
      <path
        className="f f--fur"
        d="M-26 0 C-26 -10 -10 -12 4 -11 C16 -11 24 -8 26 -2 C27 6 18 10 4 10 C-12 11 -26 9 -26 0 Z"
      />
      <path className="f f--belly" d="M-16 6 C-6 10 8 10 18 6 C10 9 -6 10 -16 6 Z" />
      <path className="f f--fur" d="M15 -8 C21 -16 25 -22 29 -29 L38 -27 C34 -18 30 -10 24 -1 Z" />
      <path
        className="f f--fur"
        d="M27 -30 C31 -37 40 -37 46 -33 L54 -30 C57 -28 55 -24 51 -24 L40 -23 C34 -22 28 -25 27 -30 Z"
      />
      <path className="f f--fur" d="M33 -34 L27 -41 L36 -36 Z" />
      <path
        className="s s--antler"
        d="M35 -35 C33 -44 29 -50 22 -55 M30 -45 L23 -47 M27 -50 L26 -58 M38 -36 C40 -46 38 -53 33 -60 M38 -47 L44 -53"
      />
      <circle className="f f--eye" cx="42" cy="-30" r="1.4" />
      {/* harness band */}
      <path className="s s--strap" d="M14 -9 C18 -2 18 4 14 9" />
      <circle className={lead ? "rd__nose rd__nose--lead" : "f f--fur"} cx="54" cy="-27" r={lead ? 3.2 : 2.2} />
    </g>
  );
}

export const SleighGroup = forwardRef(function SleighGroup({ silhouette = false, className = "" }, ref) {
  return (
    <g ref={ref} className={`sleigh ${silhouette ? "sleigh--sil" : ""} ${className}`}>
      <g transform="translate(-240 -52)">
        {/* reins: Santa's hand to each reindeer */}
        <path className="s s--rein" d="M118 40 C170 34 200 58 238 66 L328 54 L418 42" />

        <Reindeer x={418} y={46} lead delay={0} />
        <Reindeer x={328} y={58} delay={-0.18} />
        <Reindeer x={238} y={70} delay={-0.36} />

        {/* sack of gifts */}
        <path className="f f--sack" d="M6 58 C-2 36 12 16 30 19 C48 16 58 36 50 58 Z" />
        <rect className="f f--giftA" x="14" y="10" width="15" height="13" rx="1.5" />
        <rect className="f f--giftB" x="30" y="6" width="13" height="16" rx="1.5" />
        <path className="s s--ribbon" d="M21.5 10 V23 M36.5 6 V22" />

        {/* Santa */}
        <path className="f f--coat" d="M70 60 C66 40 76 28 92 28 C106 28 114 40 112 60 Z" />
        <rect className="f f--fur-white" x="70" y="47" width="42" height="5" rx="2" />
        <path className="f f--beard" d="M88 24 C88 36 96 44 104 40 C108 36 108 28 106 24 Z" />
        <circle className="f f--skin" cx="98" cy="20" r="8" />
        <path className="f f--coat" d="M89 16 C90 4 102 0 108 10 C104 8 96 10 90 18 Z" />
        <path className="f f--coat" d="M108 10 C100 6 88 8 82 18 L88 18 C92 12 100 10 108 10 Z" />
        <circle className="f f--fur-white" cx="81" cy="19" r="3.4" />
        <rect className="f f--fur-white" x="87" y="14" width="22" height="4.5" rx="2" />
        <path className="s s--arm" d="M100 38 C108 42 114 42 120 38" />
        <circle className="f f--mitten" cx="120" cy="38" r="3.6" />

        {/* sleigh body */}
        <path
          className="f f--sleigh"
          d="M0 58 C0 50 8 46 16 48 L30 56 L122 56 C132 56 142 48 152 44 C162 40 168 50 162 60 C152 84 132 100 102 100 L30 100 C12 100 0 88 0 72 Z"
        />
        <path className="s s--trim" d="M6 62 C10 86 24 94 40 94 L100 94 C128 94 146 80 156 60" />
        <path className="s s--runner" d="M30 100 L36 112 M110 100 L104 112 M6 112 L142 112 C160 112 170 100 163 91 C158 85 149 90 154 97" />

      </g>
    </g>
  );
});

/* Stand-alone version for places that are not already an SVG scene */
export default function SantaSleigh({ width = 320, silhouette = false, className = "", style }) {
  return (
    <svg className={className} style={style} width={width} viewBox="-260 -120 520 200" aria-hidden="true">
      <SleighGroup silhouette={silhouette} />
    </svg>
  );
}
