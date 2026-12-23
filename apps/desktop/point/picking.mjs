import { contains, isSameBox } from "./placement.mjs";

export const MOST_PICKS = 5;
const LOOK_AGAIN_MS = 250;
const LOOK_AGAIN_AT_REST_MS = 1_000;
const NAME = 200, ADDRESS = 2_048, WORDS = 4_000;

/** Security invariant: a bot is given a web address without the name or password in it, and no other kind of address. */
export function webAddress(value) {
  const address = URL.parse(value);
  if (!address || !["http:", "https:"].includes(address.protocol)) return "";
  address.username = address.password = "";
  return address.href.slice(0, ADDRESS);
}

const cut = (value, most) => String(value ?? "").trim().slice(0, most);

const recordOf = (found) => ({
  source: "screen",
  app: cut(found.app, NAME), window: cut(found.window, NAME), page: cut(found.page, NAME), url: webAddress(found.url),
  kind: found.found === "area" ? "area" : cut(found.kind, NAME), label: cut(found.label, NAME),
  value: cut(found.value, WORDS), link: webAddress(found.link), text: cut(found.text, WORDS), selection: cut(found.selection, WORDS),
});

/**
 * What the pointer rests on and what the person picked. Every box and point is in physical pixels.
 * `onChange` hears that `hover()` or `picks()` changed; `onMiss` why a click picked nothing: "nothing", "window" (one
 * that paints everything itself), "refused" or "failed".
 */
export function createPicking({ helper, areaLabel, onChange, onPick, onMiss }) {
  const icons = new Map();
  let at = null, asked = null, askedWhen = 0, isLooking = false, again = null;
  /** `early` are clicks on what no answer has named yet. */
  let hover = null, picks = [], early = [], lastId = 0, round = 0;

  const answered = async (question) => {
    const found = await question;
    if (found.icon) icons.set(found.program, found.icon);
    return found;
  };
  const seenAs = (found) => ({
    box: found.box, app: found.app, icon: icons.get(found.program) ?? null,
    label: found.found === "area" ? areaLabel(found.box) : cut(found.label, NAME) || cut(found.kind, NAME),
  });

  function setHover(next) {
    const isSame = hover?.found === next?.found && hover?.label === next?.label && (hover?.box ? isSameBox(hover.box, next.box) : !next?.box);
    if (isSame) return;
    hover = next;
    onChange();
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
      for (const picked of early) if (found.box && contains(found.box, picked.at)) put(Object.assign(picked, seenAs(found)));
    }
    again = setTimeout(look, LOOK_AGAIN_MS);
  }

  const drop = (pick) => {
    picks = picks.filter((each) => each !== pick);
    early = early.filter((each) => each !== pick);
  };
  const withPick = (list, picked) => (picked.adds ? [...list, picked].slice(-MOST_PICKS) : [picked]);
  function put(picked) {
    drop(picked);
    picks = withPick(picks, picked);
    onChange();
    onPick();
  }

  function pick(question, seen, { at: point, adds }) {
    const picked = { id: ++lastId, at: point, adds, ...seen, record: null, picture: null };
    if (seen) put(picked); else early.push(picked);
    picked.taken = answered(question).then((found) => {
      const isEarly = early.includes(picked), isHere = isEarly || picks.includes(picked);
      if (!["thing", "area"].includes(found.found)) {
        drop(picked);
        if (isHere) { onChange(); onMiss(found.found); }
        return;
      }
      Object.assign(picked, seenAs(found), { record: recordOf(found), picture: Buffer.from(found.picture, "base64") });
      if (isEarly) put(picked); else if (isHere) onChange();
    });
  }

  return {
    hover: () => hover,
    picks: () => picks,
    /** Where the pointer is, null while it is off the screens or on the bar. */
    pointerAt(point) {
      at = point;
      if (!at) {
        clearTimeout(again);
        setHover(null);
      } else if (!hover?.box || !contains(hover.box, at)) void look();
    },
    click(point, adds) {
      const seen = hover?.box && contains(hover.box, point) ? hover : null;
      const same = adds && seen && picks.find((each) => isSameBox(each.box, seen.box));
      if (same) {
        drop(same);
        onChange();
        onPick();
        return;
      }
      pick(helper.take(point), seen, { at: point, adds });
    },
    area: (box, adds) => pick(helper.takeArea(box), { box, app: "", icon: null, label: areaLabel(box) }, { at: box, adds }),
    /** The picks, all read, and none left here. */
    async hand() {
      const taken = early.reduce(withPick, picks);
      picks = early = [];
      onChange();
      await Promise.all(taken.map((each) => each.taken));
      return taken.filter((each) => each.record);
    },
    stop() {
      round += 1;
      clearTimeout(again);
      at = asked = hover = null;
      isLooking = false;
      picks = early = [];
    },
  };
}
