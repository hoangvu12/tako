import { contains, isSameBox } from "./placement.mjs";

export const MOST_PICKS = 5;
const LOOK_AGAIN_MS = 250;
const LOOK_AGAIN_AT_REST_MS = 1_000;
const MOVED_AT_MOST = 12;
const NAME = 200, ADDRESS = 2_048, WORDS = 4_000;

/** Security invariant: a bot is given a web address without the name or password in it, and no other kind of address. */
export function webAddress(value) {
  const address = URL.parse(value);
  if (!address || !["http:", "https:"].includes(address.protocol)) return "";
  address.username = address.password = "";
  if (address.href.length > ADDRESS) address.search = address.hash = "";
  return address.href.slice(0, ADDRESS);
}

const cut = (value, most) => String(value ?? "").trim().slice(0, most);

const recordOf = (found) => ({
  source: "screen",
  app: cut(found.app, NAME), window: cut(found.window, NAME), page: cut(found.page, NAME), url: webAddress(found.url),
  kind: found.found === "area" ? "area" : cut(found.kind, NAME), label: cut(found.label, NAME),
  value: cut(found.value, WORDS), link: webAddress(found.link), text: cut(found.text, WORDS), selection: cut(found.selection, WORDS),
});

const isSameThing = (outlined, found) => outlined.in === found.in && outlined.kind === found.kind && outlined.label === found.label
  && ["x", "y"].every((edge) => Math.abs(outlined.box[edge] - found.box[edge]) <= MOVED_AT_MOST)
  && [["x", "width"], ["y", "height"]].every(([edge, size]) => Math.abs(outlined.box[edge] + outlined.box[size] - found.box[edge] - found.box[size]) <= MOVED_AT_MOST);

const fromLastPlain = (clicks) => clicks.slice(Math.max(0, clicks.findLastIndex(({ adds }) => !adds)));

export function createPicking({ helper, areaLabel, onChange, onPick, onMiss }) {
  const icons = new Map();
  let at = null, asked = null, askedWhen = 0, isLooking = false, again = null;
  let hover = null, clicks = [], lastId = 0, round = 0;

  const answered = async (question) => {
    const found = await question;
    if (found.icon) icons.set(found.program, found.icon);
    return found;
  };
  const seenAs = (found) => ({
    in: found.in, kind: found.kind, box: found.box, app: found.app, icon: icons.get(found.program) ?? null,
    label: found.found === "area" ? areaLabel(found.box) : cut(found.label, NAME) || cut(found.kind, NAME),
  });

  function setHover(next) {
    const isSame = hover?.found === next?.found && hover?.in === next?.in && hover?.kind === next?.kind && hover?.label === next?.label && (hover?.box ? isSameBox(hover.box, next.box) : !next?.box);
    if (isSame) return;
    hover = next;
    onChange();
  }

  function leave() {
    at = null;
    clearTimeout(again);
    setHover(null);
  }

  async function look() {
    clearTimeout(again);
    if (isLooking || !at) return;
    const isAtRest = at === asked && Date.now() - askedWhen < LOOK_AGAIN_AT_REST_MS;
    if (!isAtRest) {
      const point = at, during = round;
      isLooking = true;
      const found = await answered(helper.look(point));
      isLooking = false;
      if (during !== round || !at) return;
      asked = point;
      askedWhen = Date.now();
      if (found.box && !contains(found.box, at)) {
        setHover(null);
        return look();
      }
      setHover(found.found === "thing" ? { found: "thing", ...seenAs(found) } : found.found === "window" ? { found: "window" } : null);
      for (const click of clicks.filter(({ box }) => !box)) if (found.box && contains(found.box, click.at)) outline(click, seenAs(found));
    }
    again = setTimeout(look, LOOK_AGAIN_MS);
  }

  const picks = () => fromLastPlain(clicks.filter(({ box }) => box)).slice(-MOST_PICKS);
  const drop = (click) => { clicks = clicks.filter((each) => each !== click); };
  function changed() {
    onChange();
    onPick();
  }
  function outline(click, seen) {
    Object.assign(click, seen, { outlined: seen });
    const shown = picks();
    if (!click.adds) clicks = clicks.slice(clicks.indexOf(click));
    clicks = clicks.filter((each) => !each.box || shown.includes(each));
    changed();
  }

  function pick(question, seen, { at: point, adds }) {
    const click = { id: ++lastId, at: point, adds, box: null, outlined: null, record: null, picture: null };
    clicks.push(click);
    if (seen) outline(click, seen);
    click.taken = answered(question).then((found) => {
      const isWaitedFor = clicks.includes(click), isRead = ["thing", "area"].includes(found.found);
      if (!isRead) {
        drop(click);
        if (isWaitedFor) { onChange(); onMiss(found.found); }
        return;
      }
      const read = seenAs(found);
      if (!isWaitedFor && found.found === "thing" && click.outlined && !isSameThing(click.outlined, read)) return;
      Object.assign(click, { record: recordOf(found), picture: { type: found.pictureType, bytes: Buffer.from(found.picture, "base64") } });
      if (isWaitedFor) outline(click, read); else Object.assign(click, read);
    });
  }

  return {
    hover: () => hover,
    picks,
    pointerAt(point) {
      at = point;
      if (!hover?.box || !contains(hover.box, at)) void look();
    },
    pointerLeft: leave,
    click(point, adds) {
      const seen = hover?.box && contains(hover.box, point) ? hover : null;
      const same = adds && seen && picks().find((each) => isSameBox(each.box, seen.box));
      if (same) {
        drop(same);
        return changed();
      }
      pick(helper.take(point), seen, { at: point, adds });
    },
    area(box, adds) {
      leave();
      pick(helper.takeArea(box), { box, app: "", icon: null, label: areaLabel(box) }, { at: box, adds });
    },
    async handOver() {
      const handed = fromLastPlain(clicks);
      clicks = [];
      onChange();
      await Promise.all(handed.map(({ taken }) => taken));
      const read = handed.filter(({ record }) => record);
      return { picks: read.slice(-MOST_PICKS), isShort: read.length < handed.length };
    },
    stop() {
      round += 1;
      clearTimeout(again);
      at = asked = hover = null;
      isLooking = false;
      clicks = [];
    },
  };
}
