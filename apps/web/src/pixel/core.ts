import { PIXEL_BODIES, type BodyPart, type PartOptions, type PixelBodyDef, type PixelBodyId } from "../../../../packages/shared/pixel-bodies.ts";

const BODY = 1, EYE = 2;
const R = Math.round, abs = Math.abs;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

type Test = (x: number, y: number, k: number) => boolean;
// shape tests in source grid units. k is source units per output pixel so thin parts never vanish
const SH: Record<BodyPart[0], (...a: number[]) => Test> = {
  c: (x0, y0, r) => (x, y) => (x - x0!) ** 2 + (y - y0!) ** 2 < r! * r!,
  e: (x0, y0, rx, ry) => (x, y) => ((x - x0!) / rx!) ** 2 + ((y - y0!) / ry!) ** 2 < 1,
  s: (x0, y0, rx, ry, p = 4) => (x, y) => abs((x - x0!) / rx!) ** p + abs((y - y0!) / ry!) ** p < 1,
  r: (x0, y0, x1, y1, r = 0) => (x, y) => {
    if (x < x0! || x > x1! || y < y0! || y > y1!) return false;
    const dx = Math.max(x0! + r - x, 0, x - x1! + r), dy = Math.max(y0! + r - y, 0, y - y1! + r);
    return dx * dx + dy * dy <= r * r;
  },
  l: (ax, ay, bx, by, th = 1) => (x, y, k) => {
    const dx = bx! - ax!, dy = by! - ay!, L = dx * dx + dy * dy || 1, t = clamp(((x - ax!) * dx + (y - ay!) * dy) / L, 0, 1);
    const ex = x - ax! - t * dx, ey = y - ay! - t * dy, h = Math.max(th / 2, k * 0.55);
    return ex * ex + ey * ey < h * h;
  },
  p: (...q) => (x, y) => {
    let inn = false;
    for (let i = 0, j = q.length - 2; i < q.length; j = i, i += 2) {
      const xi = q[i]!, yi = q[i + 1]!, xj = q[j]!, yj = q[j + 1]!;
      if (yi > y != yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
    }
    return inn;
  },
};
function mirArgs(t: BodyPart[0], args: number[], N: number) {
  const a = args.slice();
  if (t == "r") { const x0 = a[0]!; a[0] = N - a[2]!; a[2] = N - x0; }
  else if (t == "l") { a[0] = N - a[0]!; a[2] = N - a[2]!; }
  else if (t == "p") for (let i = 0; i < a.length; i += 2) a[i] = N - a[i]!;
  else a[0] = N - a[0]!;
  return a;
}

interface Part { test: Test; cut: boolean; z: number }

function partsOf(d: PixelBodyDef, N: number): Part[] {
  const parts: Part[] = [];
  for (const p of d.parts) {
    const last = p[p.length - 1];
    const o: PartOptions = typeof last == "object" ? last : {};
    const args = p.slice(1, typeof last == "object" ? -1 : undefined) as number[];
    const add = (a: number[]) => parts.push({ test: SH[p[0]](...a), cut: !!o.cut, z: o.z || 0 });
    add(args);
    if (o.mir) add(mirArgs(p[0], args, N));
  }
  return parts.sort((a, b) => a.z - b.z);
}

function silhouette(d: PixelBodyDef, N: number, W: number, H: number, px: number, pt: number): Uint8Array {
  const m = new Uint8Array(W * H), parts = partsOf(d, N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    for (const p of parts) if (p.test(x + 0.5 - px, y + 0.5 - pt, 1)) m[y * W + x] = p.cut ? 0 : 1;
  }
  const ext = (y: number, d: number) => { if (y < 0 || y >= H) return null; if (d < 0) { for (let x = 0; x < W; x++) if (m[y * W + x]) return x; } else for (let x = W - 1; x >= 0; x--) if (m[y * W + x]) return x; return null; };
  for (const d of [-1, 1]) for (let y = 1; y < H - 1; y++) for (const n of [1, 2]) {
    const e = ext(y, d), a = ext(y - 1, d), z = ext(y + n, d);
    if (e == null || a == null || z == null) continue;
    let same = true;
    for (let j = 1; j < n; j++) if (ext(y + j, d) !== e) same = false;
    const out = (v: number) => (d < 0 ? e < v : e > v);
    if (same && out(a) && out(z) && abs(e - a) == 1 && abs(e - z) == 1) for (let j = 0; j < n; j++) m[(y + j) * W + e] = 0;
  }
  return m;
}

/** A still frame as svg paths (one per colour), positioned so the G by G body box is the viewBox. */
export function stillSvgPaths(body: PixelBodyId | string) {
  const d: PixelBodyDef = (PIXEL_BODIES as Record<string, PixelBodyDef>)[body] ?? PIXEL_BODIES.kit;
  const N = d.N || 16, E = { x: N / 2, ...d.eyes };
  const px = Math.ceil(N * 0.35), pt = Math.ceil(N * 0.62), W = N + px * 2, H = N + pt;
  const m = silhouette(d, N, W, H, px, pt);
  const oy = R(d.float ? -N * 0.1 : 0);
  const paint = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const my = y - oy;
    if (my >= 0 && my < H) paint.set(m.subarray(my * W, my * W + W), y * W);
  }
  const w = Math.max(1, R(E.w)), h = Math.max(1, R(E.h)), ax = px + N / 2;
  const lx = ax + (E.x - E.gap / 2 - E.w / 2 - N / 2), rx = ax + (E.x + E.gap / 2 + E.w / 2 - N / 2), ly = pt + E.y + E.h / 2 + oy;
  let gap = Math.max(1, R(abs(rx - lx) - w)), x0 = R((lx + rx) / 2 - (2 * w + gap) / 2);
  const y0 = R(ly - h / 2), row = clamp(R(ly) - oy, 0, H - 1);
  let a = R(ax) - 1, z = a;
  if (m[row * W + a]) {
    while (a > 0 && m[row * W + a - 1]) a--;
    while (z < W - 1 && m[row * W + z + 1]) z++;
    const bw = z - a + 1;
    if ((bw - 2 * w - gap) % 2) gap += gap > 1 ? -1 : 1;
    x0 = a + (bw - 2 * w - gap) / 2;
  }
  const round = !!E.r && w >= 3 && h >= 5, sum = 2 * x0 + 2 * w + gap - 1;
  const runs = (v: number) => {
    let d = "";
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (paint[y * W + x] !== v) continue;
      let e = x;
      while (e + 1 < W && paint[y * W + e + 1] === v) e++;
      d += `M${x - px} ${y - pt}h${e - x + 1}v1h${-(e - x + 1)}z`;
      x = e;
    }
    return d;
  };
  const bodyPath = runs(BODY);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (round && (i == 0 || i == w - 1) && (j == 0 || j == h - 1)) continue;
    paint[(y0 + j) * W + x0 + i] = paint[(y0 + j) * W + sum - x0 - i] = EYE;
  }
  return { G: N, body: bodyPath, eyes: runs(EYE) };
}
