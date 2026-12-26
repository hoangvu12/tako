// The look of hoangvu12/winuse's Agent Cursor (MIT, third_party/winuse/LICENSE), modified; the soft shadow comes from
// vercel-labs/agent-desktop (Apache-2.0, third_party/agent-desktop/LICENSE). Lengths are in the arrow's own pixels.
import { botMouseMotion, clamp, LONGEST_NEEDLE, smooth, WIDEST_RING } from "./bot-mouse-motion.mjs";

const TIP = { x: 0, y: 0 };
const WINGS = [{ x: 17, y: 6.5 }, { x: 6.5, y: 17 }];
const ROUNDED = { tip: 2.2, wing: 3.4 };
const NOTCH = 2.6;
const CORNER_STEPS = 8;
const RIM = 1.2;
const SHADOW = { x: 0.5, y: 1, blur: 2.2, opacity: 0.32 };
const DOT = { radius: 3.9, pressedBy: 0.2 };
const NEEDLE_TAIL = 0.35;
const LINE = { ring: 2, strokes: 1.8, rim: 0.8, rimOpacity: 0.7, lift: 0.1 };
const STROKES = Array.from({ length: 6 }, (_, one) => (30 + 60 * one) * Math.PI / 180);
const INK_REACHES = RIM + SHADOW.blur + Math.hypot(SHADOW.x, SHADOW.y);

const toward = (from, to, by) => {
  const part = by / Math.hypot(to.x - from.x, to.y - from.y);
  return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
};
function corner(at, before, after, by, steps = CORNER_STEPS) {
  const start = toward(at, before, by), end = toward(at, after, by);
  return Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps, u = 1 - t;
    return { x: u * u * start.x + 2 * u * t * at.x + t * t * end.x, y: u * u * start.y + 2 * u * t * at.y + t * t * end.y };
  });
}
const [RIGHT, LEFT] = WINGS;
const BACK = toward({ x: (RIGHT.x + LEFT.x) / 2, y: (RIGHT.y + LEFT.y) / 2 }, TIP, 2 * NOTCH);
const ARROW = [
  ...corner(TIP, LEFT, RIGHT, ROUNDED.tip), ...corner(RIGHT, TIP, BACK, ROUNDED.wing),
  ...corner(BACK, RIGHT, LEFT, ROUNDED.wing, 2 * CORNER_STEPS), ...corner(LEFT, BACK, TIP, ROUNDED.wing),
];

function toArrow(x, y, size) {
  let nearest = Infinity;
  let isInside = false;
  let from = ARROW.at(-1);
  for (const to of ARROW) {
    const ax = from.x * size, ay = from.y * size, bx = to.x * size, by = to.y * size;
    if ((by > y) !== (ay > y) && x < (ax - bx) * (y - by) / (ay - by) + bx) isInside = !isInside;
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
    const t = length > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / length) : 0;
    const ex = x - ax - t * dx, ey = y - ay - t * dy;
    nearest = Math.min(nearest, ex * ex + ey * ey);
    from = to;
  }
  return isInside ? -Math.sqrt(nearest) : Math.sqrt(nearest);
}
function toNeedle(x, y, { heading, length, width }, scale) {
  const head = width / 2 * scale, tail = NEEDLE_TAIL * scale;
  const span = Math.max(length * scale - head - tail, 0);
  const t = span > 0 ? clamp(-(x * heading.x + y * heading.y) / span) : 0;
  return Math.hypot(x + heading.x * span * t, y + heading.y * span * t) - (head + (tail - head) * t);
}
/** How far a place, counted from the tip, lies outside the mouse's shape. */
function shapeOf({ size, round, press, needle }, scale) {
  const radius = DOT.radius * scale * (1 - DOT.pressedBy * press);
  const body = (x, y) => {
    const dot = Math.hypot(x, y) - radius;
    return round >= 1 ? dot : toArrow(x, y, size * scale) * (1 - round) + dot * round;
  };
  if (!needle?.share) return body;
  const streak = (x, y) => toNeedle(x, y, needle, scale);
  return needle.share < 1 ? (x, y) => body(x, y) * (1 - needle.share) + streak(x, y) * needle.share : streak;
}
function boxOf({ size, needle }, scale) {
  const least = -DOT.radius, most = Math.max(DOT.radius, RIGHT.x * size);
  const tail = needle?.share ? { x: -needle.heading.x * needle.length, y: -needle.heading.y * needle.length } : TIP;
  const head = needle?.share ? needle.width / 2 : 0;
  const edge = (value, round) => round(value * scale);
  return {
    left: edge(Math.min(least, tail.x, -head) - INK_REACHES, Math.floor) - 1, top: edge(Math.min(least, tail.y, -head) - INK_REACHES, Math.floor) - 1,
    right: edge(Math.max(most, tail.x, head) + INK_REACHES, Math.ceil) + 1, bottom: edge(Math.max(most, tail.y, head) + INK_REACHES, Math.ceil) + 1,
  };
}

/** The mouse's pixels around its tip, which lies on a corner between pixels. */
export function drawMouse(frame, scale, [red, green, blue]) {
  const { left, top, right, bottom } = boxOf(frame, scale);
  const width = right - left, height = bottom - top;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const outside = shapeOf(frame, scale);
  const rim = RIM * scale, blur = SHADOW.blur * scale;
  for (let row = 0, at = 0; row < height; row++) for (let column = 0; column < width; column++, at += 4) {
    const x = left + column + 0.5, y = top + row + 0.5;
    const away = outside(x, y);
    if (away > INK_REACHES * scale + 1) continue;
    const fill = clamp(0.5 - away);
    const white = clamp(0.5 - (away - rim)) * (1 - fill);
    const shadow = fill + white < 1 ? SHADOW.opacity * (1 - smooth((outside(x - SHADOW.x * scale, y - SHADOW.y * scale) - rim + blur) / (2 * blur))) * (1 - fill - white) : 0;
    const all = fill + white + shadow;
    if (!all) continue;
    pixels[at] = (red * fill + 255 * white) / all;
    pixels[at + 1] = (green * fill + 255 * white) / all;
    pixels[at + 2] = (blue * fill + 255 * white) / all;
    pixels[at + 3] = 255 * all * frame.opacity;
  }
  return { left, top, width, height, pixels };
}

function drawRing(ink, { radius, opacity, strokes }, scale, color) {
  const circle = new Path2D();
  circle.arc(0, 0, radius, 0, 2 * Math.PI);
  const burst = new Path2D();
  if (strokes) for (const angle of STROKES) {
    burst.moveTo(Math.cos(angle) * strokes.from, Math.sin(angle) * strokes.from);
    burst.lineTo(Math.cos(angle) * strokes.to, Math.sin(angle) * strokes.to);
  }
  const line = (path, width, strokeStyle, globalAlpha, globalCompositeOperation = "source-over") => {
    Object.assign(ink, { lineWidth: width, strokeStyle, globalAlpha, globalCompositeOperation, lineCap: "round" });
    ink.stroke(path);
  };
  const lifted = `rgb(${color.map((part) => Math.round(part + (255 - part) * LINE.lift)).join(" ")})`;
  ink.setTransform(scale, 0, 0, scale, ink.canvas.width / 2, ink.canvas.height / 2);
  for (const [path, width, strength] of [[circle, LINE.ring, opacity], [burst, LINE.strokes, strokes?.opacity ?? 0]]) {
    line(path, width + 2 * LINE.rim, "#fff", strength * LINE.rimOpacity);
    line(path, width, "#fff", 1, "destination-out");
    line(path, width, lifted, strength);
  }
  ink.resetTransform();
}

const partsOf = (color) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));

/** Draws a bot's mouse in `host`; places are CSS pixels from its corner. `onFrame` hears each frame as it is drawn. */
export function openBotMouse(host, onFrame) {
  const motion = botMouseMotion();
  const layers = [WIDEST_RING + LINE.ring + LINE.rim, LONGEST_NEEDLE + INK_REACHES].map((reach) => {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position: absolute; left: 0; top: 0; visibility: hidden";
    host.append(canvas);
    return { canvas, reach, ink: canvas.getContext("2d") };
  });
  const [ring, arrow] = layers;
  let color = [0, 0, 0];
  let size = 1;
  let asked = 0;

  function lay({ canvas, reach, ink }, place, scale) {
    const half = Math.ceil(reach * scale) + 1;
    if (canvas.width !== 2 * half) {
      canvas.width = canvas.height = 2 * half;
      canvas.style.width = canvas.style.height = `${2 * half / devicePixelRatio}px`;
    } else ink.clearRect(0, 0, 2 * half, 2 * half);
    const corner = host.getBoundingClientRect();
    const [x, y] = [[corner.left, place.x], [corner.top, place.y]].map(([from, at]) => (Math.round((from + at) * devicePixelRatio) - half) / devicePixelRatio - from);
    canvas.style.transform = `translate(${x}px, ${y}px)`;
    canvas.style.visibility = "visible";
    return half;
  }
  function paint() {
    const frame = motion.frame(performance.now());
    const scale = size * devicePixelRatio;
    asked = frame && !frame.isStill ? requestAnimationFrame(paint) : 0;
    arrow.canvas.style.visibility = ring.canvas.style.visibility = "hidden";
    if (frame) {
      const half = lay(arrow, frame.tip, scale);
      const { left, top, width, height, pixels } = drawMouse(frame, scale, color);
      arrow.ink.putImageData(new ImageData(pixels, width, height), half + left, half + top);
      if (frame.ring) {
        lay(ring, frame.ring.place, scale);
        drawRing(ring.ink, frame.ring, scale, color);
      }
    }
    onFrame?.(frame);
  }
  const wake = () => { if (!asked) paint(); };

  return {
    point(to, { color: next, ...how }) {
      color = partsOf(next);
      size = how.size;
      motion.point(to, { ...how, now: performance.now() });
      wake();
    },
    carry(to) {
      motion.carry(to);
      wake();
    },
    leave() {
      motion.leave(performance.now());
      wake();
    },
    close() {
      cancelAnimationFrame(asked);
      for (const { canvas } of layers) canvas.remove();
    },
  };
}
