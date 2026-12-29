import { z } from "zod";

import { SECRET_FIELD } from "../redact.ts";
import { WATCHED_PAGE } from "./page-watch.ts";

export const HIDDEN_VALUE = "filled in, not shown";

export interface Wanted { name?: string; kind?: string; near?: string; number?: number; x?: number; y?: number }

const TEXT = z.string();
export const THING = z.object({ number: z.number(), page: z.number(), kind: TEXT, name: TEXT, beside: TEXT, language: TEXT, twins: z.boolean(), x: z.number(), y: z.number() });
export const FOUND = z.discriminatedUnion("is", [
  z.object({ is: z.literal("thing"), thing: THING, off: z.boolean(), isInQuestion: z.boolean() }),
  z.object({ is: z.literal("place"), x: z.number(), y: z.number() }),
  z.object({ is: z.literal("several"), count: z.number(), beside: z.array(TEXT) }),
  z.object({ is: z.literal("other"), name: TEXT }),
  z.object({ is: z.literal("missing"), similar: z.array(TEXT) }),
  z.object({ is: z.literal("outdated") }),
]);
export const NAMELESS = z.array(z.object({ thing: THING, drawn: TEXT, sides: z.object({ rightOf: TEXT.optional(), leftOf: TEXT.optional() }), view: z.object({ width: z.number(), height: z.number() }) }));
export const LISTED = z.object({ number: z.number(), kind: TEXT, name: TEXT, value: TEXT, state: TEXT, near: TEXT });
export const SCENE = z.object({ address: TEXT, title: TEXT, siteName: TEXT.optional(), page: z.number(), question: TEXT.nullable(), lines: z.array(TEXT), things: z.array(LISTED), leftOut: z.number(), isThin: z.boolean() });
const AIM = z.object({ x: z.number(), y: z.number() }).or(z.object({ covered: TEXT })).or(z.object({ hasScrolled: z.literal(true) })).or(z.object({ refused: TEXT })).nullable();
const SAID = z.object({ refused: TEXT }).or(z.object({ set: z.boolean(), isSecret: z.boolean().optional() })).nullable();

export type Thing = z.infer<typeof THING>;
export type Found = z.infer<typeof FOUND>;
export type ListedThing = z.infer<typeof LISTED>;
export type Scene = z.infer<typeof SCENE>;

const THINGS = String.raw`(page) => {
  const { read, nameOf, roleOf, stateOf, words } = page;
  const MOST_THINGS = 250, MOST_LINES = 1500, LINE_CHARS = 500, NEAR_CHARS = 80, SAME_ROW = 20;
  const QUESTIONS = "dialog[open],[role=dialog],[role=alertdialog]";
  const PRESSABLE = "a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=treeitem]";
  const SPOTS = [[0.5, 0.5], [0.1, 0.5], [0.9, 0.5], [0.5, 0.1], [0.5, 0.9], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]];
  const numbers = new WeakMap(), things = [];
  let guard = null, scrolledFor = null;

  const getterOf = (type, name) => { const { get } = Object.getOwnPropertyDescriptor(type.prototype, name); return (node) => get.call(node); };
  const parentElementOf = getterOf(Node, "parentElement"), slotOf = getterOf(Element, "assignedSlot"), childrenOf = getterOf(Element, "children");
  const hostOf = (root) => root.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? root.host : null;
  const parentOf = (node) => slotOf(node) || parentElementOf(node) || (hostOf(node.getRootNode()) ?? node.ownerDocument.defaultView?.frameElement ?? null);
  const numberOf = (element) => {
    let number = numbers.get(element);
    if (!number) { things.push(new WeakRef(element)); numbers.set(element, number = things.length); }
    return number;
  };
  const labelled = (element) => words([...(element.labels || [])].map((label) => {
    const copy = label.cloneNode(true);
    for (const inner of copy.querySelectorAll("input,select,textarea,button")) inner.remove();
    return copy.textContent;
  }).join(" "));
  const named = (element) => words(element.getAttribute("aria-label")) || (element.getAttribute("aria-labelledby") ? nameOf(element) : "") || labelled(element) || nameOf(element)
    || (/^(?:INPUT|SELECT|TEXTAREA)$/.test(element.tagName) ? words(element.name) : "");
  const plain = (text) => words(text).replace(/[\u00ad\u200b-\u200d\u2060]/g, "").toLowerCase().replace(/[\s.…:*]+$/, "");
  const WRITTEN_WITHOUT_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
  const goesOn = (edge, isDigit) => (/[\p{L}\p{N}]/u.test(edge[0] || "") && !WRITTEN_WITHOUT_SPACES.test(edge[0])) || (isDigit && /^[.,]\d/.test(edge));
  const holds = (text, wanted) => {
    const low = text.toLowerCase(), search = words(wanted).toLowerCase(), end = search.length;
    for (let at = low.indexOf(search); search && at >= 0; at = low.indexOf(search, at + 1)) {
      const before = (low[at - 1] || "") + (low[at - 2] || "");
      if (!goesOn(before, /\d/.test(search[0])) && !goesOn(low.slice(at + end, at + end + 2), /\d/.test(search[end - 1]))) return true;
    }
    return false;
  };
  const isShown = (element) => element.checkVisibility({ visibilityProperty: true }) && element.getClientRects().length > 0;
  const frameOffset = (element) => {
    let x = 0, y = 0;
    for (let frame = element.ownerDocument.defaultView?.frameElement; frame; frame = frame.ownerDocument.defaultView?.frameElement) {
      const box = frame.getBoundingClientRect();
      x += box.x + frame.clientLeft; y += box.y + frame.clientTop;
    }
    return { x, y };
  };
  const isTick = (element) => element.tagName === "INPUT" && /^(?:checkbox|radio)$/.test(element.type);
  const seenPart = (element) => isTick(element) ? [element, ...(element.labels || [])].find((part) => isShown(part) && getComputedStyle(part).opacity !== "0") || element : element;
  const spotIn = (whole, [across, down]) => {
    const element = seenPart(whole), box = element.getClientRects()[0] || element.getBoundingClientRect(), { x, y } = frameOffset(element);
    return { x: Math.round(box.x + box.width * across + x), y: Math.round(box.y + box.height * down + y) };
  };
  const middle = (element) => spotIn(element, SPOTS[0]);
  const topAt = (x, y) => {
    let element = document.elementFromPoint(x, y);
    while (element) {
      const inner = element.shadowRoot ? element.shadowRoot.elementFromPoint(x, y) : null;
      if (inner && inner !== element) { element = inner; continue; }
      if (element.tagName !== "IFRAME" || !element.contentDocument) return element;
      const box = element.getBoundingClientRect();
      x -= box.x + element.clientLeft; y -= box.y + element.clientTop;
      const inside = element.contentDocument.elementFromPoint(x, y);
      if (!inside) return element;
      element = inside;
    }
    return element;
  };
  const isPartOf = (hit, element) => {
    for (let at = hit; at; at = parentOf(at)) if (at === element || (at.tagName === "LABEL" && at.control === element)) return true;
    return false;
  };
  const pressedBy = (hit, element) => {
    for (let at = hit; at; at = parentOf(at)) {
      if (at === element || (at.tagName === "LABEL" && at.control === element)) return true;
      if (at.matches(PRESSABLE) && ![plain(named(element)), ""].includes(plain(named(at)))) return false;
    }
    return false;
  };
  const clearSpot = (element) => SPOTS.map((part) => spotIn(element, part)).find(({ x, y }) => pressedBy(topAt(x, y), element));
  const rowOf = (element, name) => {
    for (let up = parentOf(element); up && up !== document.body; up = parentOf(up)) {
      const text = words(up.innerText);
      if (text.length > name.length + 1) return text.slice(0, NEAR_CHARS);
    }
    return "";
  };
  const sidesOf = (element, texts) => {
    const at = middle(element), level = [];
    for (const [unit, text] of texts) {
      if (!isShown(unit) || unit.contains(element)) continue;
      const spot = middle(unit);
      if (Math.abs(spot.y - at.y) < SAME_ROW) level.push({ text: text.slice(0, NEAR_CHARS / 2), x: spot.x });
    }
    level.sort((one, other) => one.x - other.x);
    const before = level.filter((one) => one.x < at.x).pop(), after = level.find((one) => one.x > at.x);
    return { ...(before ? { rightOf: before.text } : {}), ...(after ? { leftOf: after.text } : {}) };
  };
  const sideOf = (element, texts) => {
    const { rightOf, leftOf } = sidesOf(element, texts);
    return [rightOf && "right of " + rightOf, leftOf && "left of " + leftOf].filter(Boolean).join(", ") || rowOf(element, "");
  };
  const isOnTop = (question) => {
    const box = question.getBoundingClientRect(), within = (from, to, most) => (Math.max(0, from) + Math.min(most, to)) / 2;
    return isPartOf(topAt(within(box.left, box.right, innerWidth), within(box.top, box.bottom, innerHeight)), question);
  };
  const questionOpen = () => {
    const shown = [...document.querySelectorAll(QUESTIONS)].filter(isShown);
    return shown.findLast(isOnTop) || shown.findLast((one) => one.matches(":modal")) || null;
  };
  const blocksTheRest = (question) => question.matches("[aria-modal=true],[role=alertdialog]") || question.matches(":modal");
  const usable = (seen) => {
    const question = questionOpen(), inside = question && blocksTheRest(question) ? question : null;
    const restyledTicks = [...document.querySelectorAll("input[type=checkbox],input[type=radio]")].filter((element) => !seen.controls.has(element) && isShown(seenPart(element)) && seenPart(element) !== element);
    return [...[...seen.controls.keys()].filter(isShown), ...restyledTicks].filter((element) => !inside || isPartOf(element, inside));
  };
  const SECRET_FIELD = ${SECRET_FIELD}, SECRET_FILL = /(?:^|\s)(?:current-password|new-password|one-time-code)(?:\s|$)/;
  const isSecret = (element) => element.type === "password" || SECRET_FILL.test(element.autocomplete || "") || (takesText(element) && SECRET_FIELD.test(named(element)));
  const valueOf = (element) => {
    if (element.tagName === "SELECT") return words(element.selectedOptions[0]?.textContent);
    if (isSecret(element)) return element.value ? "${HIDDEN_VALUE}" : "";
    const value = stateOf(element)[3];
    return value || (element.isContentEditable ? words(element.innerText) : "");
  };
  const isOff = (element) => stateOf(element)[2] === "true" || Boolean(element.closest(":disabled"));
  const shownState = (element) => {
    const [on, open] = stateOf(element);
    return [isOff(element) ? "off" : "", on !== "" && on !== "false" ? "on" : "", open === "true" ? "open" : ""].filter(Boolean).join(" ");
  };
  const besideOf = (element, name, seen) => name ? rowOf(element, name) : sideOf(element, seen.texts);
  const describe = (element, name, seen, twins) => ({
    number: numberOf(element), page: performance.timeOrigin, kind: roleOf(element), name, beside: besideOf(element, name, seen), twins,
    language: (document.documentElement.lang || "").replace(/[^A-Za-z0-9-]/g, ""), ...middle(element),
  });
  const isMeantInQuestion = (element, name, near, seen) => {
    const question = questionOpen();
    if (!question || !isPartOf(element, question)) return false;
    return Boolean(near) || ![...seen.controls.keys()].some((other) => plain(named(other)) === plain(name) && !isPartOf(other, question));
  };
  const thing = (element, seen, all, near) => {
    const name = named(element), same = name ? all.filter((other) => plain(named(other)) === plain(name)).length : 0;
    return { is: "thing", thing: describe(element, name, seen, same > 1), off: isOff(element), isInQuestion: isMeantInQuestion(element, name, near, seen) };
  };
  const isKind = (element, kind) => roleOf(element) === kind.toLowerCase() || (/^(?:field|input|text ?field|text ?area)$/i.test(kind) && /^(?:textbox|searchbox|combobox|spinbutton)$/.test(roleOf(element)));
  const FAR = Infinity, ROW = "li,tr,[role=row],[role=listitem],[role=option],[role=treeitem]";
  const areNeighbours = (one, other) => one !== other && ((one.matches(ROW) && other.matches(ROW)) || (one.tagName === other.tagName && one.className !== "" && one.className === other.className));
  const waysTo = (near, texts) => {
    const units = [...texts].filter(([, text]) => holds(text, near)).map(([unit]) => unit), ways = new Map();
    const starts = units.length ? units : [...document.body.querySelectorAll("*")].filter((element) => holds(words(element.textContent), near) && ![...childrenOf(element)].some((child) => holds(words(child.textContent), near)));
    for (const start of starts) for (let up = start, from = null; up; from = up, up = parentOf(up)) ways.set(up, (ways.get(up) || new Set()).add(from));
    return ways;
  };
  const stepsToText = (element, ways) => {
    let steps = 0;
    for (let up = element, from = null; up && up !== document.body; from = up, up = parentOf(up), steps++) {
      const there = ways.get(up);
      if (there) return !from || [...there].some((way) => !way || !areNeighbours(way, from)) ? steps : FAR;
    }
    return FAR;
  };

  const byNumber = (number) => { const element = things[number - 1]?.deref(); return element && element.isConnected && isShown(seenPart(element)) ? element : null; };
  const find = (wanted) => {
    const seen = read(), all = usable(seen);
    if (wanted.number !== undefined) {
      const element = wanted.page === performance.timeOrigin ? byNumber(wanted.number) : null;
      return element && plain(named(element)) === plain(wanted.name || "") && (wanted.name && !wanted.beside || besideOf(element, named(element), seen) === wanted.beside) ? thing(element, seen, all, wanted.beside) : { is: "outdated" };
    }
    if (wanted.x !== undefined) return atPlace(wanted, seen, all);
    let fits = all.filter((element) => (!wanted.kind || isKind(element, wanted.kind)) && (wanted.name ? plain(named(element)) === plain(wanted.name) : wanted.near && wanted.kind));
    const sameRow = wanted.near ? fits.filter((element) => plain(besideOf(element, named(element), seen)) === plain(wanted.near)) : [];
    if (sameRow.length) fits = sameRow;
    else if (wanted.near && fits.length) {
      const ways = waysTo(wanted.near, seen.texts), far = fits.map((element) => stepsToText(element, ways)), least = Math.min(...far);
      fits = least === FAR ? [] : fits.filter((_, at) => far[at] === least);
    }
    if (fits.length === 1) return thing(fits[0], seen, all, wanted.near);
    if (fits.length) return { is: "several", count: fits.length, beside: fits.slice(0, 6).map((element) => rowOf(element, named(element))) };
    const search = plain(wanted.name || "");
    return { is: "missing", similar: search ? [...new Set(all.map(named).filter((name) => name && plain(name).includes(search)))].slice(0, 5).map((name) => name.slice(0, NEAR_CHARS)) : [] };
  };
  const isDrawn = (hit) => /^(?:CANVAS|IFRAME|EMBED|OBJECT)$/.test(hit.tagName);
  const takesText = (element) => element.isContentEditable || element.matches("input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=file],[type=image]),textarea");
  const takesTextAt = ({ x, y }) => { const hit = topAt(x, y); return Boolean(hit) && (isDrawn(hit) || takesText(hit)); };
  const controlAt = (hit, all) => {
    for (let at = hit; at; at = parentOf(at)) {
      const control = at.tagName === "LABEL" && all.includes(at.control) ? at.control : at;
      if (all.includes(control)) return control;
    }
    return null;
  };
  const atPlace = ({ x, y, name }, seen, all) => {
    const hit = topAt(x, y), there = controlAt(hit, all);
    if (!name) return there ? thing(there, seen, all) : { is: "place", x, y };
    if (there && plain(named(there)) === plain(name)) return thing(there, seen, all);
    const close = all.filter((element) => { const at = middle(element); return plain(named(element)) === plain(name) && Math.hypot(at.x - x, at.y - y) < 80; });
    if (close.length === 1) return thing(close[0], seen, all);
    if (!there) return hit && isDrawn(hit) ? { is: "place", x, y } : { is: "missing", similar: [] };
    return named(there) ? { is: "other", name: named(there).slice(0, NEAR_CHARS) } : thing(there, seen, all);
  };

  const same = ({ number, page: from, name, twins, beside }) => {
    const element = from === performance.timeOrigin ? byNumber(number) : null;
    return element && named(element) === name && (name && !twins || besideOf(element, name, read()) === beside) ? element : null;
  };
  const whatIs = (hit) => hit ? named(hit.closest?.(PRESSABLE) || hit).slice(0, NEAR_CHARS) || hit.nodeName.toLowerCase() : "the edge of the page";
  const block = (event) => {
    if (!guard || guard.isOver || !event.isTrusted) return;
    const hit = event.composedPath()[0];
    const isRedrawn = guard.isDecidedAtOnce && !guard.element.isConnected;
    if (guard.missed === null && (isRedrawn || pressedBy(hit, guard.element))) { guard.landed = true; guard.isOver = guard.isDecidedAtOnce || event.type === "click"; return; }
    guard.missed = whatIs(hit);
    event.preventDefault(); event.stopImmediatePropagation();
  };
  const guarded = new WeakSet();
  const watchPresses = (view) => {
    if (!view || guarded.has(view)) return;
    guarded.add(view);
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "beforeinput"]) view.addEventListener(type, block, true);
  };
  const aim = (wanted) => {
    const element = same(wanted);
    if (!element) return null;
    if (isOff(element)) return { refused: "it is switched off" };
    if (!clearSpot(element) && scrolledFor !== element) {
      scrolledFor = element;
      seenPart(element).scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      return { hasScrolled: true };
    }
    scrolledFor = null;
    const spot = clearSpot(element), { x, y } = spot || middle(element);
    if (!spot) return { covered: whatIs(topAt(x, y)) };
    watch(element, wanted);
    return spot;
  };
  const watch = (element, wanted) => {
    watchPresses(window); watchPresses(element.ownerDocument.defaultView);
    guard = { element, wanted, missed: null, landed: false };
  };
  const hold = ({ x, y, width, height }) => {
    guard = null;
    const across = x + width / 2, down = y + height / 2;
    if (across < 0 || down < 0 || across >= innerWidth || down >= innerHeight) return "outside";
    const fills = (element) => {
      const box = element.getBoundingClientRect(), offset = frameOffset(element);
      return [box.x + offset.x - x, box.y + offset.y - y, box.width - width, box.height - height].every((apart) => Math.abs(apart) < 1);
    };
    const hit = topAt(across, down);
    let held = null;
    for (let at = hit; at; at = parentOf(at)) if (fills(at) && pressedBy(hit, at)) held = at;
    if (!held) return "unknown";
    watch(held);
    guard.isDecidedAtOnce = true;
    return "held";
  };
  const inTheWay = ({ x, y }) => {
    if (!guard || same(guard.wanted) !== guard.element) return { gone: true };
    const hit = topAt(x, y);
    if (pressedBy(hit, guard.element)) return { missed: null };
    guard = null;
    return { missed: whatIs(hit) };
  };
  const landed = () => { const { missed = null, landed: isPressed = false } = guard || {}; guard = null; return { missed: isPressed ? null : missed }; };

  const setNatively = (element, value) => {
    const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value");
    set.call(element, value);
    for (const type of ["input", "change"]) element.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const enter = (wanted, text) => {
    const element = same(wanted);
    if (!element) return null;
    if (isOff(element) || element.readOnly) return { refused: "it cannot be filled in now" };
    if (/^(?:date|time|month|week|datetime-local|color|range)$/.test(element.type)) {
      setNatively(element, text);
      return element.value === text ? { set: true } : { refused: "it does not take " + JSON.stringify(text) + "; a field of the kind " + element.type + " needs another form" };
    }
    if (element.tagName === "SELECT" || !takesText(element)) return { refused: "nothing can be typed into it" };
    element.scrollIntoView({ block: "nearest", behavior: "instant" });
    element.focus();
    if (element.getRootNode().activeElement !== element) return { refused: "the cursor does not go into it" };
    watch(element, wanted);
    if (element.select) element.select(); else element.ownerDocument.getSelection().selectAllChildren(element);
    return { set: false, isSecret: isSecret(element) };
  };
  const choose = (wanted, text) => {
    const element = same(wanted);
    if (!element) return null;
    if (isOff(element)) return { refused: "it is switched off" };
    if (element.tagName !== "SELECT") return { refused: "it is not a plain list: press it, then press the option" };
    const options = [...element.options], option = options.find((one) => plain(one.textContent) === plain(text)) || options.find((one) => one.value === text);
    if (!option) return { refused: "it has no option " + JSON.stringify(text) + "; it has " + options.slice(0, 20).map((one) => JSON.stringify(words(one.textContent))).join(", ") };
    if (option.disabled) return { refused: "that option is switched off" };
    option.selected = true;
    for (const type of ["input", "change"]) element.dispatchEvent(new Event(type, { bubbles: true }));
    return { set: true };
  };

  const scene = () => {
    const seen = read(), all = usable(seen), names = all.map(named), counts = new Map();
    for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
    const question = questionOpen();
    const drawn = [...document.querySelectorAll("canvas,iframe")].some((element) => isShown(element) && element.clientWidth > 40 && element.clientHeight > 40 && !element.contentDocument);
    const lines = [...seen.texts.values()];
    return {
      address: location.href, title: document.title, siteName: siteName(), page: performance.timeOrigin, question: question ? words(question.innerText).slice(0, LINE_CHARS) : null,
      lines: lines.slice(0, MOST_LINES).map((line) => line.slice(0, LINE_CHARS)), leftOut: Math.max(0, all.length - MOST_THINGS),
      isThin: drawn || names.some((name) => !name) || (all.length < 2 && lines.length < 4),
      things: all.slice(0, MOST_THINGS).map((element, at) => ({
        number: numberOf(element), kind: roleOf(element), name: names[at].slice(0, 200), value: valueOf(element).slice(0, 200), state: shownState(element),
        near: !names[at] ? sideOf(element, seen.texts) : counts.get(names[at]) > 1 ? rowOf(element, names[at]) : "",
      })),
    };
  };
  const siteName = () => words(document.querySelector("meta[property='og:site_name'],meta[name='application-name'],meta[name='apple-mobile-web-app-title']")?.content);
  const drawingOf = (element) => {
    const parts = [];
    for (const part of [element, ...element.querySelectorAll("*")]) {
      const attributes = ["src", "href", "xlink:href", "d", "points", "viewBox", "cx", "cy", "r", "x", "y", "x1", "x2", "y1", "y2"].map((name) => part.getAttribute(name)).filter(Boolean);
      const styles = [getComputedStyle(part), getComputedStyle(part, "::before"), getComputedStyle(part, "::after")].flatMap(({ backgroundImage, maskImage, content }) => [backgroundImage, maskImage, content]).filter((value) => value && !["none", "normal", '""'].includes(value));
      if (attributes.length || styles.length) parts.push(part.tagName, ...attributes, ...styles);
    }
    return parts.join(" ");
  };
  const shortened = (text) => {
    let one = 7, other = 11;
    for (let at = 0; at < text.length; at++) { one = Math.imul(one ^ text.charCodeAt(at), 2654435761); other = Math.imul(other ^ text.charCodeAt(at), 1597334677); }
    return text && (one >>> 0).toString(36) + (other >>> 0).toString(36);
  };
  const nameless = () => {
    const seen = read(), all = usable(seen);
    return all.filter((element) => !named(element)).slice(0, MOST_THINGS).map((element) => ({ thing: describe(element, "", seen, false), drawn: shortened(drawingOf(element)), sides: sidesOf(element, seen.texts), view: { width: innerWidth, height: innerHeight } }));
  };
  const readNear = (near) => {
    const { texts } = read();
    if (!near) return [...texts.values()].join("\n");
    const rows = [...texts].filter(([, text]) => holds(text, near)).map(([unit]) => unit.closest("tr,li,dl,label,p,[role=row],[role=listitem]") || unit);
    const found = rows.length ? rows : [...document.querySelectorAll("tr,li,dl,p,[role=row],[role=listitem]")].filter((row) => isShown(row) && holds(words(row.innerText), near));
    return [...new Set(found)].slice(0, 20).map((row) => words(row.innerText)).join("\n") || null;
  };
  const shows = (text) => {
    const seen = read();
    return holds([...seen.texts.values()].join(" "), text) || [...seen.controls.keys()].some((element) => holds(named(element), text));
  };
  return {
    find, takesTextAt, aim, hold, inTheWay, landed, enter, choose, scene, nameless, readNear, shows,
    question: () => { const open = questionOpen(); return open ? words(open.innerText).slice(0, LINE_CHARS) : null; },
    valueOf: (wanted) => { const element = same(wanted); return element ? valueOf(element) : null; },
  };
}`;

type Ask =
  | ["find", Wanted & { page?: number; beside?: string }] | ["takesTextAt", { x: number; y: number }] | ["aim", Thing] | ["hold", { x: number; y: number; width: number; height: number }] | ["inTheWay", { x: number; y: number }] | ["landed"] | ["enter", Thing, string] | ["choose", Thing, string]
  | ["scene"] | ["nameless"] | ["readNear", string | null] | ["shows", string] | ["question"] | ["valueOf", Thing];

const ANSWERS = {
  find: FOUND, takesTextAt: z.boolean(), aim: AIM, hold: z.enum(["outside", "unknown", "held"]), inTheWay: z.object({ gone: z.literal(true) }).or(z.object({ missed: TEXT.nullable() })), landed: z.object({ missed: TEXT.nullable() }), enter: SAID, choose: SAID, scene: SCENE, nameless: NAMELESS, readNear: TEXT.nullable(), shows: z.boolean(),
  question: TEXT.nullable(), valueOf: TEXT.nullable(),
} as const;
export type AnswerTo<What extends Ask[0]> = z.infer<(typeof ANSWERS)[What]>;
export type AskPage = <What extends Ask[0]>(...ask: Extract<Ask, [What, ...unknown[]]>) => Promise<AnswerTo<What>>;

const NAME = "__takoPageThings";
const thingsScript = ([what, ...given]: Ask) =>
  `(() => { if (!document.${NAME}) Object.defineProperty(document, "${NAME}", { value: (${THINGS})(${WATCHED_PAGE}) }); return document.${NAME}.${what}(${given.map((one) => JSON.stringify(one)).join(", ")}) ?? null; })()`;

export const pageAsker = (evaluate: (script: string) => Promise<unknown>): AskPage => async (...ask) => {
  const answer = await evaluate(thingsScript(ask as Ask));
  return ANSWERS[ask[0]].parse(answer) as never;
};
