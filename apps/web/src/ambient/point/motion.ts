export const ZOOM = 1.125;
export const CLOSE_MS = 200;
export const DRAWER = [0.32, 0.72, 0, 1] as const;
const css = (curve: readonly number[]) => `cubic-bezier(${curve.join(",")})`;
const SOFT = [0.22, 1, 0.36, 1] as const, EVEN = [0.4, 0, 0.6, 1] as const;

export const nod = (face: Element) => face.animate([
  { translate: "0 0", rotate: "0deg" }, { translate: "0 2px", rotate: "-7deg", offset: 0.3 },
  { translate: "0 -1.5px", rotate: "5deg", offset: 0.6 }, { translate: "0 0", rotate: "0deg" },
], { duration: 600, easing: css(EVEN) });

export const bump = (button: Element) => button.animate([
  { scale: 1, easing: css([0.45, 0, 0.2, 1]) }, { scale: 1.05, offset: 0.35, easing: css(DRAWER) }, { scale: 1 },
], 200);

export const shake = (shell: Element) => shell.animate({ translate: ["0", "-9px", "8px", "-6px", "4px", "-2px", "0"] }, 420);

interface Placed {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function glide(point: Element, shell: Element, { from, to, onEnd }: { from: Placed; to: Placed; onEnd: () => void }): Animation[] {
  const timing = { duration: 170, easing: css(SOFT) };
  const between = (side: keyof Placed) => [`${from[side]}px`, `${to[side]}px`];
  const moving = point.animate({ left: between("left"), top: between("top") }, timing);
  moving.onfinish = onEnd;
  return [moving, shell.animate({ width: between("width"), height: between("height") }, timing)];
}

export interface Seat {
  left: number;
  top: number;
}

const from = (seat: Seat, element: Element, inset = { x: 0, y: 0 }) => {
  const { left, top } = element.getBoundingClientRect();
  return `${(seat.left - left) / ZOOM - inset.x}px ${(seat.top - top) / ZOOM - inset.y}px`;
};

export function flyWords(seat: Seat, bubble: HTMLElement, icons: HTMLElement | null, isFirst: boolean): void {
  const { backgroundColor, color, paddingLeft, paddingTop } = getComputedStyle(bubble);
  const ink = getComputedStyle(bubble.parentElement!).color;
  const start = from(seat, bubble, { x: parseFloat(paddingLeft), y: parseFloat(paddingTop) });
  const timing = isFirst ? { duration: 280, easing: css(DRAWER) } : { duration: 220, easing: css(SOFT) };
  bubble.animate([
    { translate: start, scale: 17 / 15, backgroundColor: "transparent", backgroundImage: "none", color: ink, offset: 0 },
    { backgroundColor: "transparent", color: ink, offset: 0.1 },
    { color: ink, offset: 0.4 },
    { backgroundColor, offset: 0.5 },
    { color, offset: 0.6 },
    { translate: "0 0", scale: 1, backgroundColor, color, offset: 1 },
  ], timing);
  icons?.animate([{ translate: start, opacity: 0 }, { opacity: 0, offset: 0.1 }, { opacity: 1, offset: 0.5 }, { translate: "0 0", opacity: 1 }], timing);
}

export const flyFace = (seat: Seat, face: Element) => face.animate([{ translate: from(seat, face) }, { translate: "0 0" }], { duration: 315, easing: css(DRAWER) });
