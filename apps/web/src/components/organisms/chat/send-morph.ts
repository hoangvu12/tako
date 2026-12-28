export type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

export interface MorphInput {
  from: Box;
  to: Box;
  textFrom: Point;
  children: readonly Point[];
  textScale: number;
  radii: readonly [number, number, number, number];
  glide: number;
  glideEase: (t: number) => number;
  ground: { from: string; to: string };
  ink: { from: string; to: string };
  ease: (t: number) => number;
  easeAcross: (t: number) => number;
  steps?: number;
}

export interface MorphFrames {
  bubble: Keyframe[];
  children: Keyframe[][];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const px = (value: number) => `${Math.round(value * 1000) / 1000}px`;

const FADE = 0.2;

type Rgba = [number, number, number, number];
function rgba(css: string): Rgba | null {
  const match = /rgba?\(([^)]+)\)/.exec(css);
  if (!match) return null;
  const parts = match[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return null;
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}
function mix(from: string, to: string, t: number): string {
  const a = rgba(from) ?? [0, 0, 0, 0], b = rgba(to);
  if (!b) return to;
  const start: Rgba = a[3] === 0 ? [b[0], b[1], b[2], 0] : a;
  const c = start.map((value, i) => lerp(value, b[i]!, t));
  return `rgba(${Math.round(c[0]!)}, ${Math.round(c[1]!)}, ${Math.round(c[2]!)}, ${Math.round(c[3]! * 1000) / 1000})`;
}

export function morphFrames({ from, to, textFrom, children, textScale, radii, ground, ink, glide, glideEase, ease, easeAcross, steps = 30 }: MorphInput): MorphFrames {
  const bubble: Keyframe[] = [];
  const kids: Keyframe[][] = children.map(() => []);
  const first = children[0] ?? { x: 0, y: 0 };
  const textTo = { x: to.x + first.x, y: to.y + first.y };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const e = i === steps ? 1 : ease(t);
    const ex = i === steps ? 1 : easeAcross(t);
    const left = lerp(from.x, to.x, ex);
    const right = lerp(from.x + from.w, to.x + to.w, ex);
    const top = lerp(from.y, to.y, e);
    const bottom = lerp(from.y + from.h, to.y + to.h, e);
    const sx = Math.max(0.01, (right - left) / to.w);
    const sy = Math.max(0.01, (bottom - top) / to.h);
    const columnAt = i === steps ? 0 : glide * (1 - glideEase(t));
    const offset = i / steps;
    const pill = (bottom - top) / 2;
    const corners = radii.map((r) => lerp(pill, r, Math.min(1, e)));
    const fade = Math.min(1, t / FADE);
    bubble.push({
      offset,
      backgroundColor: mix(ground.from, ground.to, fade),
      transform: `translate(${px(left - to.x)}, ${px(top - (to.y + columnAt))}) scale(${sx}, ${sy})`,
      borderRadius: `${corners.map((c) => px(c / sx)).join(" ")} / ${corners.map((c) => px(c / sy)).join(" ")}`,
    });
    const text = { x: lerp(textFrom.x, textTo.x, ex), y: lerp(textFrom.y, textTo.y, e) };
    const size = lerp(textScale, 1, Math.min(1, e));
    children.forEach((child, index) => {
      const target = { x: text.x + (child.x - first.x) * size, y: text.y + (child.y - first.y) * size };
      const kx = (target.x - left) / sx - child.x;
      const ky = (target.y - top) / sy - child.y;
      kids[index]!.push({ offset, color: mix(ink.from, ink.to, fade), transform: `translate(${px(kx)}, ${px(ky)}) scale(${size / sx}, ${size / sy})` });
    });
  }
  return { bubble, children: kids };
}
