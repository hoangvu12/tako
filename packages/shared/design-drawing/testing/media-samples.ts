import type { SampleNode } from "./samples.ts";

export const PHOTO = "img_00000000000000a1_120x80.png";
export const LOGO = "img_00000000000000b2_48x48.png";

const PAPER = "#f7f5f0", LINE = "#d9d4c7", INK = "#1c1b19";
const ARROW = "M 5 12 h 14 m -7 -7 l 7 7 l -7 7";
const CIRCLE_CHECK = "M 2 12 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0 z M 0 0 m 16 9 l -5.5 5.5 L 8 12";
const HEART = "M 240 102 c 0 70 -103.79 126.66 -108.21 129 a 8 8 0 0 1 -7.58 0 C 119.79 228.66 16 172 16 102 a 62.07 62.07 0 0 1 62 -62 c 20.65 0 38.73 8.88 50 23.89 C 139.27 48.88 157.35 40 178 40 a 62.07 62.07 0 0 1 62 62";
const RING = "M 0 0 h 60 v 60 h -60 z M 15 15 h 30 v 30 h -30 z";
const WAVE = "M 0 30 q 15 -30 30 0 t 30 0";

const row = (children: SampleNode[], more: SampleNode = {}): SampleNode => ({ gap: 8, alignItems: "flex-start", ...more, children });
const layer = (file: string) => `url("${file}")`;
const tile: SampleNode = { width: 90, height: 60 };

const arrow: SampleNode = { icon: "lucide:arrow-right", outline: ARROW };
const heart: SampleNode = { icon: "phosphor:heart-fill", outline: HEART };

export const MEDIA_SAMPLES: Record<string, SampleNode> = {
  images: { width: 460, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row((["fill", "contain", "cover", "none", "scale-down"] as const).map((objectFit) => ({ width: 78, height: 70, src: PHOTO, objectFit }))),
    row([["0% 0%", 70, 40], ["100% 100%", 40, 70], ["25% 10px", 50, 50]].map(([objectPosition, width, height]) => ({ src: PHOTO, objectFit: "cover", objectPosition, width, height }) as SampleNode)),
    row([{ src: PHOTO }, { src: PHOTO, width: 60 }, { src: PHOTO, height: 60, borderRadius: 14 }, { src: LOGO }]),
    row([{ src: PHOTO, width: "50%" }, { src: PHOTO, flexGrow: 1, height: 40 }]),
    { height: 50, background: LINE, children: [{ src: PHOTO, width: 90 }] },
    { flexDirection: "column", width: 200, background: LINE, children: [{ src: PHOTO }] },
  ] },
  backgrounds: { width: 460, flexDirection: "column", gap: 10, padding: 16, background: PAPER, backgroundImage: layer(LOGO), backgroundPosition: "100% 100%", backgroundRepeat: "no-repeat", children: [
    row((["cover", "contain", "40px auto", "auto 20px", "100% 100%"]).map((backgroundSize) => ({ width: 78, height: 60, background: LINE, backgroundImage: layer(PHOTO), backgroundSize }))),
    row((["repeat", "repeat-x", "repeat-y", "no-repeat"] as const).map((backgroundRepeat) => ({ width: 90, height: 70, background: LINE, backgroundImage: layer(PHOTO), backgroundSize: "36px 24px", backgroundPosition: "50% 50%", backgroundRepeat }))),
    { height: 60, borderRadius: 20, backgroundImage: layer(PHOTO), backgroundSize: "cover", backgroundPosition: "50% 0%", padding: 12, children: [{ text: "On an image", color: INK }] },
    row([
      { ...tile, background: "linear-gradient(90deg, #f3a712, #29335c)", backgroundImage: layer(LOGO), backgroundSize: "30px auto", backgroundPosition: "50% 50%", backgroundRepeat: "no-repeat" },
      { ...tile, border: "8px dashed #1c1b1980", borderRadius: 16, backgroundImage: layer(LOGO), backgroundSize: "20px auto" },
      { ...tile, border: `4px solid ${INK}`, borderRadius: 20, backgroundImage: layer(PHOTO), backgroundSize: "cover" },
      { ...tile, opacity: 0.4, borderRadius: "50%", backgroundImage: layer(PHOTO) },
    ], { gap: 12 }),
  ] },
  icons: { width: 300, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row([{ icon: "lucide:arrow-right", outline: ARROW }, { icon: "lucide:circle-check", outline: CIRCLE_CHECK, color: "#4f9d69", width: 48 }, { icon: "phosphor:heart-fill", outline: HEART, color: "#e4572e", width: 48, height: 48 }]),
    row([{ icon: "lucide:arrow-right", outline: ARROW, width: 60, height: 30, strokeWidth: 1 }, { icon: "phosphor:heart-fill", outline: HEART }, { text: "Beside" }], { alignItems: "center" }),
  ] },
  paths: { width: 300, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row([{ d: RING, viewBox: "0 0 60 60" }, { d: RING, viewBox: "0 0 60 60", fillRule: "evenodd", fill: "#29335c" }, { d: RING, viewBox: "0 0 60 60", fill: "none", stroke: "#e4572e", strokeWidth: 6, strokeLinejoin: "round" }]),
    row([{ d: WAVE, viewBox: "-5 0 70 60", fill: "none", stroke: INK, strokeWidth: 8, strokeLinecap: "round", width: 140 }, { d: WAVE, viewBox: "0 0 60 60", fill: "#f3a712", width: 80, height: 40 }]),
    row([
      { d: RING, viewBox: "0 0 60 60", fillRule: "nonzero", fill: "#669bbc", width: 40 },
      ...(["butt", "square"] as const).map((strokeLinecap): SampleNode => ({ d: "M 10 30 L 50 30", viewBox: "0 0 60 60", stroke: INK, strokeWidth: 12, strokeLinecap })),
      ...(["miter", "bevel"] as const).map((strokeLinejoin): SampleNode => ({ d: "M 10 50 L 30 15 L 50 50", viewBox: "0 0 60 60", fill: "none", stroke: "#4f9d69", strokeWidth: 10, strokeLinejoin })),
    ]),
  ] },
  placedMedia: { width: 460, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row([{ src: PHOTO, maxWidth: 60 }, { src: PHOTO, maxHeight: 40 }, { src: LOGO, minWidth: 64 }, { src: PHOTO, width: 60, margin: "10px 0px 0px 6px" }, { ...arrow, alignSelf: "center" }, { ...arrow, minWidth: 40 }], { background: LINE }),
    row([{ src: PHOTO, width: 80, aspectRatio: 1, objectFit: "cover" }, { src: PHOTO, height: 60, aspectRatio: "16 / 9", objectFit: "cover" }, { src: PHOTO, aspectRatio: 3, objectFit: "cover", flexShrink: 0 }], { background: LINE }),
    row([{ src: PHOTO, width: 100, border: `6px solid ${INK}` }, { src: PHOTO, height: 70, border: "4px solid #29335c80", borderRadius: 12 }, { src: LOGO, borderLeft: "10px solid #e4572e" }, { src: PHOTO, flexGrow: 1, borderTop: "5px dashed #29335c" }], { background: LINE }),
    row([{ src: PHOTO, flexGrow: 1, flexBasis: "0%" }, { src: PHOTO, flexGrow: 2, flexBasis: "0%" }, { ...heart, flexGrow: 1 }], { background: LINE }),
    row([{ src: PHOTO, flexShrink: 1, width: 400 }, { src: PHOTO, flexShrink: 0, width: 200 }], { background: LINE }),
    { gap: 8, background: LINE, children: [{ src: PHOTO }, arrow, { width: 20, height: 100 }, { text: "A longer text beside an icon, which takes a few lines", fontSize: 13 }] },
    { gap: 8, flexWrap: "wrap", background: LINE, children: [{ src: PHOTO }, { src: PHOTO }, { src: LOGO }, { src: PHOTO }, { src: PHOTO, width: "20%" }] },
    { gap: 10, children: [
      { flexDirection: "column", width: 130, flexShrink: 0, alignItems: "center", background: LINE, children: [{ src: PHOTO, width: 60 }, { src: LOGO }, { ...heart, color: "#e4572e" }] },
      { flexDirection: "column", width: 130, flexShrink: 0, padding: 8, background: LINE, children: [{ src: PHOTO, borderRadius: 8 }, { src: PHOTO, border: "2px solid #29335c" }, { src: PHOTO, maxWidth: "50%", alignSelf: "flex-start" }] },
      { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, flexGrow: 1, flexBasis: "0%", background: LINE, children: [{ src: LOGO }, { src: PHOTO, width: "100%", height: "100%", objectFit: "cover" }, { ...arrow, justifySelf: "center", alignSelf: "center" }, { src: PHOTO, gridColumn: "1 / -1", width: "100%" }] },
    ] },
    { height: 90, position: "relative", background: LINE, children: [
      { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", src: PHOTO, objectFit: "cover" },
      { position: "absolute", right: 10, bottom: 10, src: LOGO, zIndex: 1 },
      { position: "absolute", left: 10, top: 10, width: 48, ...heart, color: "#ffffff" },
      { position: "absolute", right: 30, top: 14, src: PHOTO, width: 60 },
      { position: "absolute", left: 90, right: 200, top: 20, src: PHOTO, border: "3px solid #ffffff" },
    ] },
  ] },
  dressedMedia: { width: 460, flexDirection: "column", gap: 24, padding: 24, background: PAPER, children: [
    row([
      { src: PHOTO, width: 90, borderRadius: 14, boxShadow: "0px 8px 16px #00000066" },
      { src: LOGO, width: 60, borderRadius: "50%", border: "3px solid #ffffff", boxShadow: "0px 0px 0px 2px #29335c, inset 0px 0px 8px #000000" },
      { src: PHOTO, width: 90, border: "4px dotted #e4572e", borderRadius: "20px 0px" },
      { src: PHOTO, width: 90, opacity: 0.4 },
    ], { gap: 20 }),
    row([
      { src: PHOTO, width: 90, filter: "blur(3px)" },
      { src: PHOTO, width: 90, transform: "rotate(-6deg) scale(0.9, 0.9)", borderRadius: 8 },
      { ...heart, width: 60, color: "#e4572e", opacity: 0.5 },
      { ...arrow, width: 60, transform: "rotate(45deg)" },
      { ...arrow, width: 60, filter: "blur(2px)" },
    ], { gap: 20 }),
    row([
      { d: RING, viewBox: "0 0 60 60", fill: "#f3a712", stroke: INK, strokeWidth: 10, opacity: 0.5 },
      { d: RING, viewBox: "0 0 60 60", fill: "#29335c", transform: "skew(-12deg, 0deg)" },
      { d: RING, viewBox: "0 0 60 60", fill: "#4f9d69", filter: "blur(4px)" },
    ], { gap: 20 }),
  ] },
};
