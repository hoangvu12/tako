// The motion of hoangvu12/winuse's Agent Cursor (MIT, third_party/winuse/LICENSE), modified; `calmly` comes from
// vercel-labs/agent-desktop (Apache-2.0, third_party/agent-desktop/LICENSE). Lengths are in the arrow's own pixels, times in ms.
const HOP = { takes: 90, takesCalmly: 120, shrinksTo: 0.8, shrinksWithin: 20, roundFrom: 0.3, roundTo: 0.75 };
const NEEDLE = { rest: 17, stretch: 6, longest: 100, thin: 0.55, fullSpeed: 6, from: 0.12, to: 0.5, speedOver: 8 };
const LANDING = { holds: 160, from: 0.45, regrows: 600, unrounds: 90 };
const SPRING = { damping: 0.43, frequency: 6.96 };
const PRESS = { down: 32, up: 96, apart: 140 };
const RING = { from: 6, to: 26, opacity: 0.9, takes: 350, calm: { radius: 12, takes: 150 } };
const STROKES = { from: 10, to: 21, length: 5, shrink: 0.6, takes: 200 };
const APPEARING = { from: 0.6, takes: 200 };
export const FADES_WITHIN_MS = 200;
export const NEEDLE_AT_REST = NEEDLE.rest;
export const LONGEST_NEEDLE = NEEDLE.longest;
export const WIDEST_RING = RING.to;

export const clamp = (value) => Math.min(1, Math.max(0, value));
export const smooth = (value) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const settle = (t) => 1 - (1 - t) ** 3;
const quickly = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const calmly = (t) => t ** 3 * (10 + t * (6 * t - 15));
function spring(t) {
  if (t >= 1) return 1;
  const { damping, frequency } = SPRING;
  const under = Math.sqrt(1 - damping ** 2);
  const at = (time) => 1 - Math.exp(-damping * frequency * time) * (Math.cos(frequency * under * time) + damping / under * Math.sin(frequency * under * time));
  return at(t) + (1 - at(1)) * smooth(t);
}

const between = (from, to, part) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
const distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);
const progress = (hop, now) => clamp((now - hop.startsAt) / (hop.endsAt - hop.startsAt || 1));
const tipOf = (hop, now) => (now >= hop.endsAt ? hop.to : between(hop.from, hop.to, (hop.isCalm ? calmly : quickly)(progress(hop, now))));

function flying(hop, now, size) {
  const speed = distance(tipOf(hop, now - NEEDLE.speedOver), tipOf(hop, now + NEEDLE.speedOver)) / (2 * NEEDLE.speedOver) / size;
  const pace = clamp(speed / NEEDLE.fullSpeed);
  const all = distance(hop.from, hop.to);
  const come = distance(hop.from, tipOf(hop, now)) / size;
  return {
    size: 1 - (1 - HOP.shrinksTo) * clamp((now - hop.startsAt) / HOP.shrinksWithin),
    round: hop.isDrag ? 1 : smooth((progress(hop, now) - HOP.roundFrom) / (HOP.roundTo - HOP.roundFrom)),
    needle: {
      share: smooth((pace - NEEDLE.from) / (NEEDLE.to - NEEDLE.from)),
      length: Math.min(NEEDLE.rest * (1 + NEEDLE.stretch * pace), NEEDLE.longest, come + NEEDLE.rest / 2),
      width: NEEDLE.rest * (1 - NEEDLE.thin * pace),
      heading: { x: (hop.to.x - hop.from.x) / all, y: (hop.to.y - hop.from.y) / all },
    },
  };
}
function landed(since) {
  if (since < LANDING.holds) return { size: LANDING.from, round: 1, needle: null };
  const regrowing = since - LANDING.holds;
  return { size: LANDING.from + (1 - LANDING.from) * spring(regrowing / LANDING.regrows), round: 1 - smooth(regrowing / LANDING.unrounds), needle: null };
}
const pressed = (since) => (since < PRESS.down ? smooth(since / PRESS.down) : 1 - spring((since - PRESS.down) / PRESS.up));
function ringOf(since, isCalm) {
  if (isCalm) return since < RING.calm.takes ? { radius: RING.calm.radius, opacity: RING.opacity, strokes: null } : null;
  if (since >= RING.takes) return null;
  const t = since / RING.takes, flown = since / STROKES.takes;
  const inner = STROKES.from + (STROKES.to - STROKES.from) * settle(clamp(flown));
  return {
    radius: RING.from + (RING.to - RING.from) * settle(t), opacity: RING.opacity * (1 - t) ** 2,
    strokes: flown < 1 ? { from: inner, to: inner + STROKES.length * (1 - STROKES.shrink * flown), opacity: 1 - flown ** 2 } : null,
  };
}

export function botMouseMotion() {
  let hops = [];
  let presses = [];
  let lastPress = null;
  let landedAt = -Infinity;
  let appearedAt = 0;
  let leftAt = 0;
  let size = 1;
  let isCalm = false;

  return {
    point(to, { phase, from, now, ...look }) {
      ({ size, isCalm } = look);
      if (leftAt !== null) {
        [hops, presses, lastPress, landedAt, appearedAt, leftAt] = [[], [], null, -Infinity, now, null];
      }
      const last = hops.at(-1);
      const startsAt = Math.max(now, last?.endsAt ?? now);
      const hop = { from: from ? last?.to ?? from : to, to, startsAt, endsAt: startsAt + (isCalm ? HOP.takesCalmly : HOP.takes), isDrag: phase === "drag", isCalm };
      if (distance(hop.from, to) < 2) hop.endsAt = startsAt;
      hops.push(hop);
      if (phase === "click") presses.push(Math.max(hop.endsAt, (presses.at(-1) ?? lastPress?.at ?? -Infinity) + PRESS.apart));
    },
    carry(to) {
      const last = hops.at(-1);
      if (!last) return;
      const by = { x: to.x - last.to.x, y: to.y - last.to.y };
      const moved = ({ x, y }) => ({ x: x + by.x, y: y + by.y });
      hops = hops.map((hop) => ({ ...hop, from: moved(hop.from), to: moved(hop.to) }));
      if (lastPress) lastPress.place = moved(lastPress.place);
    },
    leave(now) { leftAt ??= now; },
    frame(now) {
      if (!hops.length || (leftAt !== null && now >= leftAt + FADES_WITHIN_MS)) return null;
      for (const hop of hops) if (hop.endsAt > hop.startsAt && hop.endsAt <= now) landedAt = Math.max(landedAt, hop.endsAt);
      while (hops.length > 1 && hops[1].startsAt <= now) hops.shift();
      while (presses[0] <= now) {
        landedAt = presses.shift();
        lastPress = { at: landedAt, place: hops[0].to };
      }
      const [hop] = hops;
      const { size: grown, ...shape } = isCalm ? { size: 1, round: 0, needle: null } : now < hop.endsAt ? flying(hop, now, size) : landed(now - landedAt);
      const sincePress = lastPress ? now - lastPress.at : Infinity;
      const ring = ringOf(sincePress, isCalm);
      const appearing = isCalm ? 1 : clamp((now - appearedAt) / APPEARING.takes);
      const isStill = hops.length === 1 && now >= hop.endsAt && !presses.length && !ring && leftAt === null
        && (isCalm || (appearing === 1 && now - landedAt >= LANDING.holds + LANDING.regrows));
      return {
        ...shape, tip: tipOf(hop, now), press: isCalm ? 0 : pressed(sincePress), isStill,
        size: grown * (APPEARING.from + (1 - APPEARING.from) * spring(appearing)),
        opacity: (leftAt === null ? 1 : 1 - (now - leftAt) / FADES_WITHIN_MS) * smooth(appearing * 2),
        ring: ring && { ...ring, place: lastPress.place },
      };
    },
  };
}
