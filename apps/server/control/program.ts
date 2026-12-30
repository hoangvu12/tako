import { z } from "zod";

import { NO_PAGE, WENT_AWAY, type Acted } from "../browser/control-step.ts";
import { HIDDEN_VALUE, type Found, type ListedThing, type Scene, type Thing } from "../browser/page-things.ts";
import { jsonIn, textOf, type ToolResult } from "../computers/code-mode/script-tool.ts";
import type { DesktopTool } from "../computers/device-control/desktop-tools.ts";
import { namesASecret } from "../redact.ts";
import { isAlike, patchesOf } from "./jobs/picture-patch.ts";
import { partOf, StepFailed, type Numbered, type Place, type Screen, type Spot } from "./screen.ts";
import { holdsWords, inOneLine, plainName } from "./words.ts";

export type CallComputer = (name: DesktopTool, args: Record<string, unknown>) => Promise<ToolResult>;

const BOX = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });
const WINDOW = z.object({ id: z.string(), title: z.string(), pid: z.number(), app_name: z.string().optional(), is_focused: z.boolean().optional(), bounds: BOX });
type Window = z.infer<typeof WINDOW>;
interface Element { role: string; ref_id?: string; name?: string; value?: string; states?: string[]; available_actions?: string[]; children?: Element[]; bounds?: z.infer<typeof BOX> }
const ELEMENT: z.ZodType<Element> = z.object({
  role: z.string(), ref_id: z.string().optional(), name: z.string().optional(), value: z.string().optional(), states: z.array(z.string()).optional(),
  available_actions: z.array(z.string()).optional(), children: z.lazy(() => z.array(ELEMENT)).optional(), bounds: BOX.optional(),
});
const SNAPSHOT = z.object({ tree: ELEMENT });
const REFUSAL = z.object({ code: z.string().optional(), message: z.string(), suggestion: z.string().optional(), disposition: z.object({ delivery: z.string() }).optional() });
const ANSWER = z.object({ data: z.unknown().optional(), error: REFUSAL.optional() });

interface Part { element: Element; parent: Part | null; window: Window; text: string }
interface Item extends Part { ref: string; number: number; name: string; beside: string; sides: Pick<Spot, "rightOf" | "leftOf">; kind: string }
interface Look { id: number; windows: Window[]; main: Window; items: Item[]; lines: string[]; parts: Part[] }

const FIELDS: ReadonlySet<string> = new Set(["textfield", "textarea", "textbox", "combobox", "searchfield", "searchbox", "spinbutton"]);
const FIELD_KIND = /^(?:field|input|text ?field|text ?area|textbox)$/iu, ROW = /^(?:row|listitem|treeitem|option|cell|menuitem)$/u;
const KEYS: Readonly<Record<string, string>> = { enter: "return", control: "ctrl", esc: "escape", meta: "cmd", arrowdown: "down", arrowup: "up", arrowleft: "left", arrowright: "right" };
const NEAR_CHARS = 80, SAME_ROW = 20, MOST_THINGS = 250, MOST_LINES = 1_500, LINE_CHARS = 500, DEEPEST = 50, SCROLL_UNITS = 5;
const POLL_MS = 40, STILL_FRESH_MS = 100, NO_CHANGE_MS = 700, STILL_CHANGING_MS = 1_500, STARTING_MS = 30_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const middle = ({ x, y, width, height }: z.infer<typeof BOX>) => ({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
const covers = (box: z.infer<typeof BOX>, { x, y }: Place) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
const has = ({ states = [] }: Element, state: string) => states.includes(state);
const isSecret = ({ role, name = "", states = [] }: Element) => [role, ...states].some((one) => /secure|password/iu.test(one)) || FIELDS.has(role) && namesASecret(name);
const isOff = (element: Element) => has(element, "disabled");
const valueOf = (element: Element) => isSecret(element) ? element.value && HIDDEN_VALUE : element.value;
const combo = (key: string) => key.split("+").map((part) => KEYS[part.trim().toLowerCase()] ?? part.trim().toLowerCase()).join("+");

class NotDelivered extends StepFailed {
  readonly needsRealInput: boolean;
  readonly isTooSlow: boolean;
  constructor({ code, message, suggestion = "" }: z.infer<typeof REFUSAL>) {
    super(`nothing was done: ${message}`);
    this.isTooSlow = code === "TIMEOUT";
    this.needsRealInput = /headed/iu.test(suggestion);
  }
}

function sidesOf({ window, element: { name, bounds } }: Part, texts: readonly Part[]): Pick<Spot, "rightOf" | "leftOf"> {
  if (name || !bounds) return {};
  const at = middle(bounds), level = texts.filter((one) => one.window === window && one.element.bounds && Math.abs(middle(one.element.bounds).y - at.y) < SAME_ROW)
    .map((one) => ({ text: one.element.name!.slice(0, NEAR_CHARS / 2), x: middle(one.element.bounds!).x })).sort((one, other) => one.x - other.x);
  const before = level.findLast(({ x }) => x < at.x), after = level.find(({ x }) => x > at.x);
  return { ...(before ? { rightOf: before.text } : {}), ...(after ? { leftOf: after.text } : {}) };
}

function besideOf(part: Part, { rightOf, leftOf }: Pick<Spot, "rightOf" | "leftOf">): string {
  const { name = "" } = part.element, sides = [rightOf && `right of ${rightOf}`, leftOf && `left of ${leftOf}`].filter(Boolean).join(", ");
  if (sides) return sides;
  for (let up = part.parent; up?.parent; up = up.parent) if (up.text.length > name.length + 1) return up.text.slice(0, NEAR_CHARS);
  return "";
}

function stepsToText(item: Item, near: string): number {
  let steps = 0;
  for (let up: Part | null = item, from: Part | null = null; up; from = up, up = up.parent, steps++) {
    if (!holdsWords(up.text, near)) continue;
    const isInNeighbour = from && ROW.test(from.element.role) && (up.element.children ?? []).some((child) => child !== from!.element && child.role === from!.element.role && holdsWords(textIn(child), near));
    return isInNeighbour ? Infinity : steps;
  }
  return Infinity;
}

const textIn = (element: Element): string => inOneLine([element.name, valueOf(element), ...(element.children ?? []).map(textIn)].filter(Boolean).join(" "));

function titled(windows: readonly Window[], wanted: string): Window | undefined {
  const name = plainName(wanted), titles = (fits: (title: string) => boolean) => windows.filter((one) => fits(plainName(one.title)));
  for (const fits of [titles((title) => title === name), titles((title) => holdsWords(title, name)), windows.filter((one) => plainName(one.app_name ?? "") === name)]) {
    if (new Set(fits.map(({ pid }) => pid)).size > 1) throw new StepFailed(`several windows have this name: ${fits.map(({ title }) => JSON.stringify(title)).join(", ")}; give the whole title`, { endsList: true });
    if (fits[0]) return fits[0];
  }
  return undefined;
}

export function programScreen(call: CallComputer, title: string): Screen {
  let last: Look | null = null, lookedAt = 0, looks = 0, pid = 0, notAnsweringWith = "";
  let lastPicture: { look: number; result: ToolResult } | null = null;
  const notes: string[] = [];

  async function ask(name: DesktopTool, args: Record<string, unknown>): Promise<unknown> {
    const result = await call(name, args), text = textOf(result), [first, ...more] = result.content.flatMap((part) => part.type === "text" ? [part.text] : []), answer = ANSWER.safeParse(jsonIn(first ?? "")).data;
    if (result.endsScript) throw new StepFailed(text, { endsList: true });
    if (answer?.error) {
      if (answer.error.disposition?.delivery !== "not_delivered") throw new StepFailed([`it is not known whether it worked: ${answer.error.message}. Look before you do it again.`, ...more].join(" "));
      if (/^(?:STALE_REF|ELEMENT_NOT_FOUND|SNAPSHOT_NOT_FOUND)$/u.test(answer.error.code ?? "")) throw new StepFailed(WENT_AWAY);
      throw new NotDelivered(answer.error);
    }
    if (result.isError || !answer) throw new StepFailed(text || "the computer gave no answer");
    return answer.data;
  }
  async function act(args: Record<string, unknown>, isReal: boolean): Promise<void> {
    try { await ask("desktop_act", isReal ? { ...args, headed: true } : args); }
    catch (error) {
      if (isReal || !(error instanceof NotDelivered && error.needsRealInput)) throw error;
      await ask("desktop_act", { ...args, headed: true });
    }
  }

  async function pressPlace({ x, y }: Place, seen: Look, isReal: boolean): Promise<void> {
    const window_id = front(seen).id, click = () => act({ command: "mouse-click", window_id, window_xy: `${x},${y}` }, isReal);
    try { await click(); }
    catch (error) {
      if (!(isReal && error instanceof NotDelivered)) throw error;
      const programThenItsDialog = new Set([seen.main.id, window_id]);
      for (const id of programThenItsDialog) await act({ command: "focus-window", window_id: id }, true);
      await click();
    }
  }

  const windowsNow = async () => z.array(WINDOW).parse(await ask("desktop_observe", { command: "list-windows" }));

  async function treeOf({ id, title: name }: Window, open: string): Promise<Element> {
    const unread: Element = { role: "window", name };
    if (open === notAnsweringWith) return unread;
    try { return SNAPSHOT.parse(await ask("desktop_observe", { command: "snapshot", window_id: id, include_bounds: true, max_depth: DEEPEST })).tree; }
    catch (error) {
      if (!(error instanceof NotDelivered && error.isTooSlow)) throw error;
      notAnsweringWith = open;
      notes.push(`The program does not let its windows be read while ${JSON.stringify(name)} is open, only seen. Press by place in the picture (x and y), and with headed when that does nothing.`);
      return unread;
    }
  }

  async function lookIfOpen(): Promise<Look | null> {
    const every = await windowsNow(), known = last && every.find(({ id }) => id === last!.main.id), main = known ?? titled(every.filter((one) => !pid || one.pid === pid), title) ?? titled(every, title);
    if (!main) return last = null;
    pid = main.pid;
    const own = every.filter((one) => one.pid === main.pid), windows = [...own.filter((one) => one.is_focused), ...own.filter((one) => !one.is_focused)], parts: Part[] = [];
    const walk = (element: Element, parent: Part | null, window: Window) => {
      const isWindowOfItsOwn = parent !== null && element.role === "window" && windows.some((one) => one !== window && one.title === element.name);
      if (has(element, "hidden") || isWindowOfItsOwn) return;
      const part: Part = { element, parent, window, text: textIn(element) };
      parts.push(part);
      for (const child of element.children ?? []) walk(child, part, window);
    };
    const open = windows.map(({ id }) => id).join();
    for (const window of windows) walk(await treeOf(window, open), null, window);
    const texts = parts.filter(({ element }) => element.name && !element.ref_id && element.role !== "window");
    const items = parts.filter(({ element }) => element.ref_id && element.role !== "window")
      .map((part, at): Item => { const sides = sidesOf(part, texts); return { ...part, ref: part.element.ref_id!, number: at + 1, name: inOneLine(part.element.name ?? ""), beside: besideOf(part, sides), sides, kind: part.element.role }; });
    lookedAt = Date.now();
    return last = { id: ++looks, windows, main, items, parts, lines: texts.map(({ element }) => inOneLine(element.name!)) };
  }
  async function look(): Promise<Look> {
    const seen = await lookIfOpen();
    if (!seen) throw new StepFailed(`no window is called ${JSON.stringify(title)}; open are: ${(await windowsNow()).map((one) => JSON.stringify(one.title)).join(", ") || "none"}`, { endsList: true });
    return seen;
  }

  const justSeen = () => last && Date.now() - lookedAt < STILL_FRESH_MS ? last : null;

  const inFront = ({ windows, main }: Look) => windows.slice(0, windows.indexOf(main));
  const front = (seen: Look) => inFront(seen)[0] ?? seen.main;
  function questionIn(seen: Look): string | null {
    const window = inFront(seen)[0];
    return window ? inOneLine([window.title, ...seen.parts.filter((one) => one.window === window && one.element.name && one.element.role !== "window").map(({ element }) => element.name)].join(" ")).slice(0, LINE_CHARS) : null;
  }
  const signature = (seen: Look | null) => seen && JSON.stringify([seen.windows.map((one) => one.title), seen.lines, seen.items.map(({ element, name }) => [element.role, name, element.value, element.states?.filter((state) => state !== "focused")])]);

  const placeOf = (item: Item, seen: Look): Place => {
    const at = middle(item.element.bounds ?? { x: 0, y: 0, width: 0, height: 0 }), { x, y } = item.window.bounds;
    return item.window === front(seen) ? { x: at.x - x, y: at.y - y } : at;
  };
  const thingOf = (item: Item, seen: Look): Thing => ({
    number: item.number, page: seen.id, kind: item.kind, name: item.name, beside: item.beside, language: "",
    twins: seen.items.some((other) => other !== item && plainName(other.name) === plainName(item.name)), ...placeOf(item, seen),
  });
  const foundIn = (seen: Look, item: Item, near?: string): Found => ({
    is: "thing", thing: thingOf(item, seen), off: isOff(item.element),
    isInQuestion: inFront(seen).includes(item.window) && (Boolean(near) || !seen.items.some((other) => other.window !== item.window && plainName(other.name) === plainName(item.name))),
  });

  function atPlace(seen: Look, { x, y, name }: Numbered): Found {
    const window = front(seen), spot = { x: x! + window.bounds.x, y: y! + window.bounds.y };
    const size = ({ element: { bounds } }: Item) => bounds!.width * bounds!.height;
    const there = seen.items.filter((one) => one.window === window && one.element.bounds && covers(one.element.bounds, spot)).sort((one, other) => size(one) - size(other))[0];
    if (there && (!name || plainName(there.name) === plainName(name))) return foundIn(seen, there);
    if (!name) return { is: "place", x: x!, y: y! };
    return there?.name ? { is: "other", name: there.name } : { is: "missing", similar: [] };
  }
  function findIn(seen: Look, wanted: Numbered): Found {
    const { name, kind, near, number } = wanted;
    if (number !== undefined) {
      const fits = seen.items.filter((one) => one.name === name && (!wanted.beside || one.beside === wanted.beside)), item = fits.length === 1 ? fits[0] : fits.find((one) => one.number === number);
      return item ? foundIn(seen, item, wanted.beside) : { is: "outdated" };
    }
    if (wanted.x !== undefined) return atPlace(seen, wanted);
    const isKind = (item: Item) => !kind || item.kind === kind.toLowerCase() || (FIELD_KIND.test(kind) && FIELDS.has(item.kind));
    let fits = seen.items.filter((one) => isKind(one) && (name ? plainName(one.name) === plainName(name) : Boolean(near && kind)));
    const sameRow = near ? fits.filter((one) => plainName(one.beside) === plainName(near)) : [];
    if (sameRow.length) fits = sameRow;
    else if (near && fits.length) {
      const far = fits.map((one) => stepsToText(one, near)), least = Math.min(...far);
      fits = least === Infinity ? [] : fits.filter((_, at) => far[at] === least);
    }
    if (fits.length === 1) return foundIn(seen, fits[0]!, near);
    if (fits.length) return { is: "several", count: fits.length, beside: fits.slice(0, 6).map((one) => one.beside) };
    const search = plainName(name ?? "");
    return { is: "missing", similar: search ? [...new Set(seen.items.map((one) => one.name).filter((one) => plainName(one).includes(search)))].slice(0, 5) : [] };
  }

  async function until<T>(read: (seen: Look) => T, isEnough: (value: T) => boolean, waitMs: number): Promise<T> {
    for (let end = Date.now() + waitMs, seen = justSeen(); ; await pause(POLL_MS), seen = null) {
      const value = read(seen ?? await look());
      if (isEnough(value) || Date.now() >= end) return value;
    }
  }
  async function settle(before: string | null): Promise<boolean> {
    const began = Date.now();
    for (let seen = before; ; await pause(POLL_MS)) {
      const now = signature(await lookIfOpen()), spent = Date.now() - began;
      if (now !== before && now === seen) return true;
      if (spent > (now === before ? NO_CHANGE_MS : STILL_CHANGING_MS)) return now !== before;
      seen = now;
    }
  }
  async function acted(run: () => Promise<void>): Promise<Acted> {
    const before = signature(last);
    lookedAt = 0;
    await run();
    return await settle(before) ? { isKnown: true } : { isKnown: false, said: "no change was seen after it, so it is not known whether it worked. Look before doing it again." };
  }

  const namelessIn = (seen: Look) => seen.items.filter((one) => !one.name && one.window === front(seen)).map((one) => thingOf(one, seen));
  async function pictureOf(seen: Look) {
    if (lastPicture?.look === seen.id) return lastPicture.result;
    const result = await call("desktop_observe", { command: "screenshot", window_id: front(seen).id });
    lastPicture = { look: seen.id, result };
    return result;
  }
  async function patches(seen: Look, places: readonly Place[]): Promise<string[] | null> {
    const window = front(seen), image = (await pictureOf(seen)).content.find((part) => part.type === "image");
    return image?.mimeType === "image/png" ? patchesOf(Buffer.from(image.data, "base64"), window.bounds.width, places) : null;
  }
  function itemOf(at: Thing): Item {
    const item = last?.id === at.page ? last.items.find((one) => one.number === at.number) : undefined;
    if (!item) throw new StepFailed(WENT_AWAY);
    return item;
  }

  return {
    source: "the programs on this computer",
    async scene(asLastSeen = false): Promise<Scene> {
      const seen = asLastSeen && last || justSeen() || await lookIfOpen();
      if (!seen) return NO_PAGE;
      const names = seen.items.map(({ name }) => name);
      return {
        address: seen.windows.map((one) => one.title).join(" + "), title: seen.main.title, page: seen.id, question: questionIn(seen),
        lines: seen.lines.slice(0, MOST_LINES).map((line) => line.slice(0, LINE_CHARS)), leftOut: Math.max(0, seen.items.length - MOST_THINGS), isThin: seen.items.length < 2 || names.includes(""),
        things: seen.items.slice(0, MOST_THINGS).map(({ element, number, kind, name, beside }): ListedThing => ({
          number, kind, name, value: valueOf(element) ?? "", near: !name || names.filter((one) => one === name).length > 1 ? beside : "",
          state: [isOff(element) && "off", (has(element, "checked") || has(element, "selected")) && "on", has(element, "expanded") && "open"].filter(Boolean).join(" "),
        })),
      };
    },
    find: async (wanted, waitMs, knownQuestion) => ({
      ...await until((seen) => ({ found: findIn(seen, wanted), question: questionIn(seen) }), ({ found, question }) => (found.is === "thing" ? !found.off : found.is !== "missing") || (question !== null && question !== knownQuestion), waitMs),
      isBusy: false,
    }),
    shows: async (text, waitMs) => ({
      shows: await until(({ lines, items, windows }) => [lines.join(" "), ...items.flatMap(({ name, element }) => [name, valueOf(element) ?? ""]), ...windows.map((one) => one.title)].some((one) => holdsWords(one, text)), Boolean, waitMs),
      isBusy: false,
    }),
    async read(near) {
      const { parts, lines, items } = await look();
      if (!near) return [...lines, ...items.map(({ name, element }) => [name, valueOf(element)].filter(Boolean).join(": "))].filter(Boolean).join("\n");
      const rows = parts.filter((one) => holdsWords(one.text, near) && (ROW.test(one.element.role) || !(one.element.children ?? []).some((child) => holdsWords(textIn(child), near))));
      return [...new Set(rows.map(({ text }) => text))].slice(0, 20).join("\n") || null;
    },
    async open(where) {
      if (titled(await windowsNow(), title)) return { isKnown: true };
      await ask("desktop_act", { command: "launch", app: where || title });
      for (const end = Date.now() + STARTING_MS; Date.now() < end; await pause(5 * POLL_MS)) if (await lookIfOpen()) { await settle(null); return { isKnown: true }; }
      throw new StepFailed(`it was started, and no window called ${JSON.stringify(title)} came up; open are: ${(await windowsNow()).map((one) => JSON.stringify(one.title)).join(", ") || "none"}`);
    },
    press: (at, { isReal }) => acted(() => "number" in at ? act({ command: "click", ref_id: itemOf(at).ref }, isReal) : pressPlace(at, last!, isReal)),
    async type(at, text, { isReal }) {
      if (!("number" in at)) throw new StepFailed("no field is at that place");
      const item = itemOf(at), { ref, name, kind, beside } = item;
      const twinsIn = ({ items }: Look) => items.filter((one) => one.window.id === item.window.id && one.name === name && one.kind === kind && (name || one.beside === beside));
      const twins = twinsIn(last!);
      const byKeyboard = async () => { if (item.element.value) await act({ command: "clear", ref_id: ref }, isReal); if (text) await act({ command: "type", ref_id: ref, text }, isReal); };
      if (isReal) await byKeyboard();
      else try { await act({ command: "set-value", ref_id: ref, value: text }, false); }
      catch (error) { if (!(error instanceof NotDelivered)) throw error; await byKeyboard(); }
      const twinsNow = twinsIn(await look()), now = twinsNow.length === twins.length ? twinsNow[twins.indexOf(item)] : undefined;
      if (text && isSecret(item.element)) return { isKnown: true, now: HIDDEN_VALUE };
      return { isKnown: true, ...(now ? { now: valueOf(now.element) ?? "" } : {}) };
    },
    choose: (at, text, { isReal }) => acted(() => act({ command: "select", ref_id: itemOf(at).ref, value: text }, isReal)),
    key: (key, { isReal }) => acted(async () => act({ command: "press", combo: combo(key), window_id: front(last ?? await look()).id }, isReal)),
    async scroll(direction) {
      const seen = await look(), area = ({ element: { bounds } }: Item) => bounds ? bounds.width * bounds.height : 0;
      const item = seen.items.filter((one) => one.window === front(seen) && one.element.available_actions?.some((action) => /scroll/iu.test(action))).sort((one, other) => area(other) - area(one))[0];
      if (!item) throw new StepFailed("nothing in this window can be scrolled");
      return acted(() => act({ command: "scroll", ref_id: item.ref, direction, amount: SCROLL_UNITS }, false));
    },
    async picture() {
      if (!last) return null;
      const result = await pictureOf(last), image = result.content.find((part) => part.type === "image");
      if (image) return { data: image.data, mimeType: image.mimeType };
      notes.push(textOf(result));
      return null;
    },
    async drawnAt(at) {
      const seen = last ?? await look(), item = "number" in at ? itemOf(at) : null, place = item ? placeOf(item, seen) : at, nameless = namelessIn(seen), [drawn, ...others] = await patches(seen, [place, ...nameless]) ?? [];
      return drawn === undefined ? null : { drawn, isOnly: others.filter((other) => isAlike(other, drawn)).length === 1, spot: { ...partOf(place, front(seen).bounds), ...item?.sides } };
    },
    async alike(drawn, at) {
      const seen = await look(), nameless = namelessIn(seen);
      const every = [...nameless, { x: at.x, y: at.y }], drawings = await patches(seen, every);
      return drawings ? every.filter((_, index) => isAlike(drawings[index]!, drawn)) : [];
    },
    takeNotes: () => notes.splice(0),
  };
}
