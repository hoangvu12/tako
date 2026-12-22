import type { SampleNode } from "./samples.ts";

export const PHOTO = "img_00000000000000a1_120x80.png";
export const LOGO = "img_00000000000000b2_48x48.png";

const PAPER = "#f7f5f0", LINE = "#d9d4c7", INK = "#1c1b19";
const ARROW = "M 5 12 h 14 m -7 -7 l 7 7 l -7 7";
const CIRCLE_CHECK = "M 2 12 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0 z M 9 12 l 2 2 l 4 -4";
const HEART = "M 240 102 c 0 70 -103.79 126.66 -108.21 129 a 8 8 0 0 1 -7.58 0 C 119.79 228.66 16 172 16 102 a 62.07 62.07 0 0 1 62 -62 c 20.65 0 38.73 8.88 50 23.89 C 139.27 48.88 157.35 40 178 40 a 62.07 62.07 0 0 1 62 62 z";
const RING = "M 0 0 h 60 v 60 h -60 z M 15 15 h 30 v 30 h -30 z";
const WAVE = "M 0 30 q 15 -30 30 0 t 30 0";

const row = (children: SampleNode[], more: SampleNode = {}): SampleNode => ({ gap: 8, alignItems: "flex-start", ...more, children });
const layer = (file: string) => `url("${file}")`;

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
  ] },
  icons: { width: 300, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row([{ icon: "lucide:arrow-right", outline: ARROW }, { icon: "lucide:circle-check", outline: CIRCLE_CHECK, color: "#4f9d69", width: 48 }, { icon: "phosphor:heart-fill", outline: HEART, color: "#e4572e", width: 48, height: 48 }]),
    row([{ icon: "lucide:arrow-right", outline: ARROW, width: 60, height: 30, strokeWidth: 1 }, { icon: "phosphor:heart-fill", outline: HEART }, { text: "Beside" }], { alignItems: "center" }),
  ] },
  paths: { width: 300, flexDirection: "column", gap: 10, padding: 16, background: PAPER, children: [
    row([{ d: RING, viewBox: "0 0 60 60" }, { d: RING, viewBox: "0 0 60 60", fillRule: "evenodd", fill: "#29335c" }, { d: RING, viewBox: "0 0 60 60", fill: "none", stroke: "#e4572e", strokeWidth: 6, strokeLinejoin: "round" }]),
    row([{ d: WAVE, viewBox: "-5 0 70 60", fill: "none", stroke: INK, strokeWidth: 8, strokeLinecap: "round", width: 140 }, { d: WAVE, viewBox: "0 0 60 60", fill: "#f3a712", width: 80, height: 40 }]),
  ] },
};
