import type { ReactNode } from "react";

const DARK = "var(--art-dark)";
const PLUM = "var(--art-plum)";
const LAVENDER = "var(--art-lavender)";
const LILAC = "var(--art-lilac)";
const ORANGE = "var(--art-orange)";
const CREAM = "var(--art-cream)";
const RULE = "var(--art-rule)";
const THIRD_TAKO = "var(--art-third-tako)";
const EYE = "#fff";

type Drawing = { box: readonly [x: number, y: number, width: number, height: number]; drawing: ReactNode };

function Tako({ x, y, scale, fill, eyes = "open" }: { x: number; y: number; scale: number; fill: string; eyes?: "open" | "happy" | "down" }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <g fill={fill}>
        <path d="M 34 22 q -8.5 12 -17 0 q -8.5 12 -17 0 q -8.5 12 -17 0 q -8.5 12 -17 0 C -41 -8 -25 -31 0 -31 C 25 -31 41 -8 34 22 Z" />
        <ellipse cx="-25" cy="-25" rx="13.5" ry="8.5" transform="rotate(32 -25 -25)" />
        <ellipse cx="25" cy="-25" rx="13.5" ry="8.5" transform="rotate(-32 25 -25)" />
      </g>
      {eyes === "happy" ? (
        <g fill="none" stroke={EYE} strokeWidth="3.6" strokeLinecap="round">
          <path d="M -16.5 -1 q 5 -8 10 0" />
          <path d="M 6.5 -1 q 5 -8 10 0" />
        </g>
      ) : eyes === "down" ? (
        <g fill={EYE}>
          <rect x="-15" y="-5" width="7" height="12" rx="3.5" />
          <rect x="8" y="-5" width="7" height="12" rx="3.5" />
        </g>
      ) : (
        <g fill={EYE}>
          <rect x="-15" y="-12" width="7" height="16" rx="3.5" />
          <rect x="8" y="-12" width="7" height="16" rx="3.5" />
        </g>
      )}
    </g>
  );
}

const coinStack = (
  <g fill={ORANGE}>
    <rect x="118" y="100" width="58" height="16" rx="8" />
    <rect x="122" y="80" width="58" height="16" rx="8" />
    <rect x="116" y="60" width="58" height="16" rx="8" />
  </g>
);

const laptop = (
  <>
    <rect x="44" y="24" width="112" height="82" rx="10" fill={DARK} />
    <rect x="53" y="33" width="94" height="64" rx="5" fill={CREAM} />
    <rect x="28" y="110" width="144" height="12" rx="6" fill={LILAC} />
    <rect x="86" y="113" width="28" height="5" rx="2.5" fill={ORANGE} />
  </>
);

export const SCENES = {
  notebook: {
    box: [16, 2, 168, 150],
    drawing: (
      <>
        <Tako x={100} y={50} scale={1.25} fill={LAVENDER} eyes="down" />
        <g transform="translate(20 66)">
          <rect x="0" y="6" width="160" height="66" rx="9" fill={DARK} />
          <rect x="6" y="0" width="72" height="64" rx="6" fill={CREAM} />
          <rect x="82" y="0" width="72" height="64" rx="6" fill={CREAM} />
          <rect x="77" y="2" width="6" height="66" rx="3" fill={PLUM} />
          <path d="M 122 58 h 12 v 24 l -6 -6 l -6 6 Z" fill={ORANGE} />
          <g fill={RULE}>
            <rect x="16" y="14" width="50" height="5" rx="2.5" />
            <rect x="16" y="28" width="36" height="5" rx="2.5" />
            <rect x="94" y="14" width="48" height="5" rx="2.5" />
            <rect x="94" y="28" width="30" height="5" rx="2.5" />
          </g>
        </g>
        <circle cx="60" cy="68" r="8.5" fill={LAVENDER} />
        <circle cx="140" cy="68" r="8.5" fill={LAVENDER} />
      </>
    ),
  },
  key: {
    box: [2, 38, 176.5, 91],
    drawing: (
      <>
        <g transform="translate(32 68) scale(1.18)">
          <circle cx="0" cy="0" r="17" fill="none" stroke={ORANGE} strokeWidth="10" />
          <g fill={ORANGE}>
            <rect x="20" y="-5" width="96" height="10" rx="5" />
            <rect x="88" y="2" width="9" height="16" rx="3" />
            <rect x="104" y="2" width="9" height="12" rx="3" />
          </g>
        </g>
        <Tako x={52} y={106} scale={0.64} fill={PLUM} eyes="happy" />
        <Tako x={102} y={102} scale={0.74} fill={LAVENDER} />
        <Tako x={152} y={108} scale={0.6} fill={THIRD_TAKO} eyes="happy" />
      </>
    ),
  },
  cap: {
    box: [29, 24, 149.25, 98],
    drawing: (
      <>
        <Tako x={86} y={78} scale={1.42} fill={LAVENDER} />
        <g transform="translate(86 72) scale(1.42)" fill="none" stroke={DARK} strokeWidth="3.4">
          <circle cx="-12.5" cy="0" r="9.5" />
          <circle cx="12.5" cy="0" r="9.5" />
          <path d="M -3 -1 q 3 -3 6 0" />
        </g>
        <g transform="translate(118 112) rotate(-42) scale(0.9)">
          <rect x="0" y="-4.5" width="50" height="9" rx="4.5" fill={DARK} />
          <rect x="48" y="-5.5" width="12" height="11" rx="2" fill={LILAC} />
          <path d="M 60 -6 q 17 1 24 6 q -7 5 -24 6 Z" fill={ORANGE} />
        </g>
        <circle cx="122" cy="108" r="10" fill={LAVENDER} />
      </>
    ),
  },
  mailbox: {
    box: [2.25, 50.25, 196, 73.75],
    drawing: (
      <>
        <svg width="200" height="112">
          <Tako x={34} y={98} scale={0.74} fill={PLUM} />
          <Tako x={78} y={86} scale={0.9} fill={LAVENDER} eyes="happy" />
          <Tako x={124} y={92} scale={0.82} fill={THIRD_TAKO} />
          <Tako x={168} y={100} scale={0.7} fill={LAVENDER} />
        </svg>
        <rect x="8" y="112" width="184" height="8" rx="4" fill={LILAC} />
      </>
    ),
  },
  plug: {
    box: [2, 36.25, 196, 71.75],
    drawing: (
      <>
        <Tako x={42} y={74} scale={0.96} fill={LAVENDER} />
        <Tako x={158} y={74} scale={0.96} fill={PLUM} eyes="happy" />
        <g transform="translate(100 84)">
          <g fill="none" stroke={DARK} strokeWidth="5" strokeLinecap="round">
            <path d="M -50 8 q 14 18 30 2" />
            <path d="M 50 8 q -14 18 -30 2" />
          </g>
          <rect x="-24" y="-10" width="18" height="22" rx="5" fill={ORANGE} />
          <rect x="-6" y="-6" width="8" height="4" rx="2" fill={DARK} />
          <rect x="-6" y="4" width="8" height="4" rx="2" fill={DARK} />
          <rect x="8" y="-11" width="18" height="24" rx="5" fill={LILAC} />
        </g>
        <circle cx="60" cy="90" r="8" fill={LAVENDER} />
        <circle cx="140" cy="90" r="8" fill={PLUM} />
      </>
    ),
  },
  binoculars: {
    box: [43, 26, 114, 97.75],
    drawing: (
      <>
        <Tako x={100} y={80} scale={1.42} fill={LAVENDER} />
        <g fill={DARK}>
          <rect x="70" y="60" width="26" height="30" rx="9" />
          <rect x="104" y="60" width="26" height="30" rx="9" />
          <rect x="92" y="68" width="16" height="9" rx="3" />
        </g>
        <circle cx="83" cy="78" r="8" fill={ORANGE} />
        <circle cx="117" cy="78" r="8" fill={ORANGE} />
        <circle cx="64" cy="92" r="9" fill={LAVENDER} />
        <circle cx="136" cy="92" r="9" fill={LAVENDER} />
      </>
    ),
  },
  coins: {
    box: [25.25, 37.75, 158.75, 84],
    drawing: (
      <>
        <Tako x={74} y={84} scale={1.2} fill={LAVENDER} eyes="happy" />
        {coinStack}
      </>
    ),
  },
  receipt: {
    box: [19.25, 18.75, 154, 108.75],
    drawing: (
      <>
        <Tako x={68} y={86} scale={1.2} fill={PLUM} />
        <path d="M 112 24 h 56 v 98 l -9.33 -8 l -9.33 8 l -9.33 -8 l -9.33 8 l -9.33 -8 l -9.33 8 Z" fill={CREAM} stroke={LILAC} strokeWidth="2.5" strokeLinejoin="round" />
        <g fill={RULE}>
          <rect x="122" y="38" width="36" height="5" rx="2.5" />
          <rect x="122" y="52" width="26" height="5" rx="2.5" />
          <rect x="122" y="66" width="36" height="5" rx="2.5" />
        </g>
        <rect x="122" y="88" width="36" height="7" rx="3.5" fill={ORANGE} />
        <circle cx="108" cy="96" r="9.5" fill={PLUM} />
      </>
    ),
  },
  mug: {
    box: [48, 12, 132.5, 124],
    drawing: (
      <>
        <path d="M 142 78 h 14 a 16 16 0 0 1 0 32 h -14" fill="none" stroke={DARK} strokeWidth="9" />
        <Tako x={98} y={54} scale={1.08} fill={LAVENDER} />
        <path d="M 52 66 h 92 v 44 a 22 22 0 0 1 -22 22 h -48 a 22 22 0 0 1 -22 -22 Z" fill={DARK} />
        <rect x="52" y="66" width="92" height="12" rx="6" fill={DARK} />
        <rect x="68" y="92" width="60" height="9" rx="4.5" fill={ORANGE} />
        <circle cx="64" cy="66" r="8" fill={LAVENDER} />
        <circle cx="132" cy="66" r="8" fill={LAVENDER} />
      </>
    ),
  },
  computer: {
    box: [24, 20, 152, 106],
    drawing: (
      <>
        {laptop}
        <Tako x={100} y={68} scale={0.72} fill={LAVENDER} />
      </>
    ),
  },
  server: {
    box: [38, 7.5, 124, 126.5],
    drawing: (
      <>
        <Tako x={100} y={44} scale={0.92} fill={LAVENDER} />
        <rect x="42" y="64" width="116" height="30" rx="9" fill={DARK} />
        <rect x="42" y="100" width="116" height="30" rx="9" fill={DARK} />
        <circle cx="60" cy="79" r="5" fill={ORANGE} />
        <circle cx="60" cy="115" r="5" fill={ORANGE} />
        <rect x="96" y="76" width="48" height="6" rx="3" fill={LILAC} />
        <rect x="96" y="112" width="48" height="6" rx="3" fill={LILAC} />
      </>
    ),
  },
  clock: {
    box: [15.5, 30, 168.5, 96],
    drawing: (
      <>
        <Tako x={60} y={90} scale={1.08} fill={LAVENDER} />
        <circle cx="136" cy="78" r="44" fill={DARK} />
        <circle cx="136" cy="78" r="34" fill={CREAM} />
        <path d="M 136 56 V 78 L 152 88" fill="none" stroke={ORANGE} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  button: {
    box: [42, 10.25, 116, 125.75],
    drawing: (
      <>
        <Tako x={100} y={46} scale={0.9} fill={LAVENDER} />
        <rect x="46" y="82" width="108" height="50" rx="14" fill={DARK} />
        <rect x="52" y="70" width="96" height="50" rx="12" fill={LILAC} />
        <rect x="84" y="92" width="32" height="8" rx="4" fill={ORANGE} />
      </>
    ),
  },
  signpost: {
    box: [21.5, 16, 154.75, 124],
    drawing: (
      <>
        <rect x="94" y="20" width="12" height="116" rx="6" fill={DARK} />
        <path d="M 62 30 h 76 l 16 14 l -16 14 h -76 Z" fill={ORANGE} />
        <path d="M 138 68 h -76 l -16 14 l 16 14 h 76 Z" fill={LILAC} />
        <Tako x={48} y={118} scale={0.6} fill={LAVENDER} />
        <Tako x={152} y={120} scale={0.54} fill={PLUM} eyes="happy" />
      </>
    ),
  },
  map: {
    box: [22.5, 22.5, 155, 107],
    drawing: (
      <>
        <path d="M 28 40 l 48 -12 l 48 12 l 48 -12 v 84 l -48 12 l -48 -12 l -48 12 Z" fill={CREAM} stroke={LILAC} strokeWidth="3" strokeLinejoin="round" />
        <path d="M 76 28 v 84 M 124 40 v 84" stroke={LILAC} strokeWidth="3" />
        <path d="M 46 96 q 26 -30 52 -8 t 46 -22" fill="none" stroke={DARK} strokeWidth="4" strokeLinecap="round" strokeDasharray="2 10" />
        <path d="M 148 34 a 15 15 0 0 1 15 15 q 0 12 -15 26 q -15 -14 -15 -26 a 15 15 0 0 1 15 -15 Z" fill={ORANGE} />
        <circle cx="148" cy="49" r="5.5" fill={CREAM} />
        <Tako x={46} y={104} scale={0.52} fill={LAVENDER} />
      </>
    ),
  },
} as const satisfies Record<string, Drawing>;

export const OBJECTS = {
  parcel: {
    box: [24, 48, 152, 88],
    drawing: (
      <>
        <g fill={ORANGE}>
          <path d="M 44 70 l -16 -18 h 40 l 12 18 Z" />
          <path d="M 156 70 l 16 -18 h -40 l -12 18 Z" />
          <rect x="44" y="70" width="112" height="62" rx="7" />
        </g>
        <rect x="92" y="70" width="16" height="62" fill={CREAM} />
      </>
    ),
  },
  coins: { box: [112, 56, 72, 64], drawing: coinStack },
  computer: { box: [24, 20, 152, 106], drawing: laptop },
  click: {
    box: [0, 6, 63.5, 60.5],
    drawing: (
      <>
        <rect x="4" y="10" width="44" height="26" rx="13" fill={ORANGE} />
        <path d="M 30 22 L 30 56 L 39 48 L 45 61 L 52 58 L 46 45 L 58 45 Z" fill={DARK} stroke={DARK} strokeWidth="3" strokeLinejoin="round" />
      </>
    ),
  },
} as const satisfies Record<string, Drawing>;
