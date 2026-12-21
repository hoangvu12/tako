import type { TakoBodyId } from "../../../../../packages/shared/tako-looks.ts";
import type { Point, TakoKey } from "../puppet/key.ts";
import type { MoveStop } from "../puppet/move.ts";
import { INK, onBody } from "../puppet/style.ts";

interface Tick { startFromTip: Point; endFromTip: Point; width: number; opacity: number }
interface SparkleSet { side: "left" | "right"; ticks: Tick[] }
/** The gold ticks of each hop drawing that shows them, as read from the reference: lengths in body heights, from the leading flap's tip. */
export type SparkleSets = Record<string, SparkleSet>;

const TIP = { left: 64, right: 152 } as const;

interface Hop { off: string; top: string; fall: [string, string]; land: string; mirrored: boolean }
const HOPS: Hop[] = [
  { off: "#4", top: "#5", fall: ["#6", "#7"], land: "#8", mirrored: false },
  { off: "#9", top: "#0", fall: ["#1", "#2"], land: "#3", mirrored: false },
  { off: "#4s", top: "#5s", fall: ["#6s", "#7s"], land: "#8s", mirrored: true },
];

const middle = (t: Tick): Point => [(t.startFromTip[0] + t.endFromTip[0]) / 2, (t.startFromTip[1] + t.endFromTip[1]) / 2];
const scaled = (ticks: Tick[], k: number, opacity: number): Tick[] => ticks.map((t) => {
  const m = middle(t), near = 0.5 + 0.5 * Math.min(1, k), s = (p: Point): Point => [m[0] * k + (p[0] - m[0]) * near, m[1] * k + (p[1] - m[1]) * near];
  return { startFromTip: s(t.startFromTip), endFromTip: s(t.endFromTip), width: t.width * Math.min(1, 0.5 + 0.5 * k), opacity };
});
const mirror = (set: SparkleSet): SparkleSet => ({
  side: set.side === "left" ? "right" : "left",
  ticks: set.ticks.map((t) => ({ ...t, startFromTip: [-t.startFromTip[0], t.startFromTip[1]], endFromTip: [-t.endFromTip[0], t.endFromTip[1]] })),
});

interface SparkleStop { t: number; top: string; sets: SparkleSet[] }

function sparkleStops(stops: readonly MoveStop[], read: SparkleSets): SparkleStop[] {
  const out: SparkleStop[] = [];
  stops.forEach((s, i) => {
    const hop = HOPS.find((h) => h.off === s.key && stops[i + 1]?.key === h.top);
    if (!hop) return;
    const at = (key: string) => stops.slice(i).find((x) => x.key === key)!.t;
    const sets = (name: string) => { const set = read[name.replace("s", "")]!; return hop.mirrored ? [set, mirror(set)] : [set]; };
    out.push({ t: s.t, top: hop.top, sets: sets(hop.top).map((x) => ({ ...x, ticks: scaled(x.ticks, 0.6, 0) })) });
    out.push({ t: at(hop.top), top: hop.top, sets: sets(hop.top) });
    for (const f of hop.fall) out.push({ t: at(f), top: hop.top, sets: sets(f) });
    out.push({ t: at(hop.land), top: hop.top, sets: sets(hop.fall[1]).map((x) => ({ ...x, ticks: scaled(x.ticks, 1.25, 0) })) });
  });
  return out;
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpPoint = (a: Point, b: Point, u: number): Point => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
const f = (v: number) => v.toFixed(2);

/** (t, body) => the gold ticks around the hopping tako at time t, with a thin dark edge so they read at 36 px; empty between hops. */
export function sparklePainter(stops: readonly MoveStop[], keys: Readonly<Record<string, TakoKey>>, read: SparkleSets): (t: number, body: TakoBodyId) => string {
  const marks = sparkleStops(stops, read), tops = new Map<string, TakoKey>();
  const topOn = (top: string, body: TakoBodyId) => {
    const asked = `${top} ${body}`;
    let key = tops.get(asked);
    if (!key) tops.set(asked, (key = onBody(keys[top]!, body)));
    return key;
  };
  return (t, body) => {
    const i = marks.findIndex((s, j) => j < marks.length - 1 && s.t <= t && t < marks[j + 1]!.t && s.sets.length === marks[j + 1]!.sets.length && marks[j + 1]!.t - s.t <= 0.31);
    if (i < 0) return "";
    const A = marks[i]!, B = marks[i + 1]!, u = (t - A.t) / (B.t - A.t), key = topOn(A.top, body);
    const ys = key.outline.map((p) => p[1]), H = Math.max(...ys) - Math.min(...ys);
    let svg = "";
    A.sets.forEach((set, si) => {
      const tip = key.outline[TIP[set.side]]!;
      set.ticks.forEach((ta, ti) => {
        const tb = B.sets[si]!.ticks[ti]!, o = lerp(ta.opacity, tb.opacity, u * u * (3 - 2 * u));
        if (o < 0.02) return;
        const p = (v: Point): Point => [tip[0] + v[0] * H, tip[1] + v[1] * H], a = p(lerpPoint(ta.startFromTip, tb.startFromTip, u)), c = p(lerpPoint(ta.endFromTip, tb.endFromTip, u)), w = lerp(ta.width, tb.width, u) * H;
        const line = (stroke: string, width: number) => `<path d="M ${f(a[0])} ${f(a[1])} L ${f(c[0])} ${f(c[1])}" stroke="${stroke}" stroke-width="${f(width)}" stroke-linecap="round" fill="none"/>`;
        svg += `<g opacity="${o.toFixed(2)}">${line(INK.line, w + 1.6)}${line(INK.gold, w)}</g>`;
      });
    });
    return svg;
  };
}
