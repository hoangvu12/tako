import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { GLIDE_MS, GLIDE_TOP_SPEED_PER_MS } from "../../apps/web/src/components/glide.ts";
import { CARD, openDesignsApp, type DesignsApp, type Frame, type Mark } from "./designs-app.ts";

const enabled = process.env.DUSK_UI_E2E === "1";
if (!enabled) console.log("skipping the columns' glide: set DUSK_UI_E2E=1 to run it in an isolated browser");

const RATE = 0.1;
const evidence = process.env.DUSK_UI_EVIDENCE_DIR;
const REST_BEFORE_MS = 20;
const STEADY = /^(chat|header|composer|avatar )/;

const range = (values: number[]) => Math.max(...values) - Math.min(...values);
const framesOf = (frames: Frame[], name: string) => frames.flatMap(({ at, marks }) => (marks[name] ? [{ at, ...marks[name] }] : []));

const carrierOf = (name: string) => (name.startsWith("screen ") ? "canvas" : name);

function jumpedSideways(name: string, leftEdge: boolean, rightEdge: boolean): boolean {
  const rightEdgeIsHidden = name === "chat";
  const alignedToEitherEdge = name.startsWith("message ");
  if (rightEdgeIsHidden) return leftEdge;
  return alignedToEitherEdge ? leftEdge && rightEdge : leftEdge || rightEdge;
}

function jumps(frames: Frame[], whole: Frame[]): string[] {
  const names = new Set(frames.flatMap(({ marks }) => Object.keys(marks)));
  return [...names].flatMap((name) => {
    const all = framesOf(whole, carrierOf(name));
    const reach = { left: range(all.map(({ x }) => x)), right: range(all.map(({ x, w }) => x + w)), top: range(all.map(({ y }) => y)) };
    const seen = framesOf(frames, name);
    return seen.slice(1).flatMap((now, index) => {
      const was = seen[index]!;
      if (!was.inView && !now.inView) return [];
      const far = (step: number, way: number) => Math.abs(step) > 2 + way * GLIDE_TOP_SPEED_PER_MS * (now.at - was.at) * 1.2;
      const left = far(now.x - was.x, reach.left), right = far(now.x + now.w - was.x - was.w, reach.right);
      return jumpedSideways(name, left, right) || far(now.y - was.y, reach.top) ? [`${name} at ${Math.round(now.at)} ms: ${JSON.stringify(was)} to ${JSON.stringify(now)}`] : [];
    });
  });
}

const missing = (frames: Frame[]) => Object.keys(frames[0]!.marks).filter((name) => STEADY.test(name) && frames.some(({ marks }) => !marks[name]));

describe.skipIf(!enabled)("the window's columns", () => {
  let app: DesignsApp;
  beforeAll(async () => { app = await openDesignsApp(); }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);

  const open = () => app.evaluate(`document.querySelector('${CARD}').click()`);
  const close = () => app.evaluate(`document.querySelector('[aria-label="Close the canvas"]').click()`);
  const film = async (name: string, turns: Array<[at: number, turn: () => Promise<unknown>]>): Promise<Frame[]> => {
    const last = turns.at(-1)![0] + GLIDE_MS;
    await app.slowTo(RATE);
    await app.evaluate(`window.__film = window.__recordFrames(${last + 80}); true`);
    const began = Date.now() + REST_BEFORE_MS / RATE;
    const until = async (at: number) => { await delay(Math.max(0, began + at / RATE - Date.now())); };
    const pictures = evidence ? Array.from({ length: Math.ceil(last / 20) }, (_, index) => index * 20 + 10) : [];
    for (const [at, act] of [...turns, ...pictures.map((at) => [at, () => app.shot(join(evidence!, "column-glide", name, `${String(at).padStart(4, "0")}.png`))] as const)].sort(([a], [b]) => a - b)) {
      await until(at);
      await act();
    }
    const frames = await app.evaluate("window.__film") as Frame[];
    await app.slowTo(1);
    await app.settled();
    return frames;
  };
  const at = (frame: Frame, name: string): Mark => frame.marks[name]!;

  it.each(["comfortable", "avatars"] as const)("move as one on one clock, with the sidebar %s", async (sidebar) => {
    await app.load({ sidebar });
    await app.move(700, 400);
    const opening = await film(`${sidebar}-open`, [[0, open]]);
    const closing = await film(`${sidebar}-close`, [[0, close]]);
    for (const frames of [opening, closing]) {
      expect(jumps(frames, frames).slice(0, 8)).toEqual([]);
      expect(missing(frames)).toEqual([]);
    }
    expect(closing.at(-1)!.marks).toEqual(opening[0]!.marks);

    const [from, to] = [opening[0]!, opening.at(-1)!];
    const moving = ["composer", ...(sidebar === "comfortable" ? ["chat", "avatar bot:"] : [])].map((name) => Object.keys(from.marks).find((one) => one.startsWith(name))!);
    const inView = opening.filter(({ marks }) => marks.canvas);
    expect(at(inView[0]!, "canvas").x).toBeGreaterThan(1300);
    for (const frame of inView) {
      const way = (1440 - at(frame, "canvas").x) / (1440 - at(to, "canvas").x);
      for (const name of moving) {
        const [start, end] = [at(from, name).x, at(to, name).x];
        expect(Math.abs((at(frame, name).x - start) / (end - start) - way), `${name} at ${Math.round(frame.at)} ms`).toBeLessThan(0.03);
      }
    }
  }, 180_000);

  it("follow the sidebar when the person turns it", async () => {
    await app.load();
    await app.move(700, 400);
    const turn = () => app.press("\\", "Backslash", true);
    const [closing, opening] = [await film("turned-to-avatars", [[0, turn]]), await film("turned-to-names", [[0, turn]])];
    expect(at(closing.at(-1)!, "chat").x).toBe(80);
    for (const frames of [closing, opening]) {
      expect(jumps(frames, frames).slice(0, 8)).toEqual([]);
      expect(missing(frames)).toEqual([]);
    }
    expect(opening.at(-1)!.marks).toEqual(closing[0]!.marks);
  }, 180_000);

  it("follow the sidebar's own button, which stays under the pointer and keeps the keyboard's place", async () => {
    await app.load();
    const button = "[data-sidebar-toggle]";
    const press = () => app.click(button);
    const before = await app.box(button);
    const closing = await film("button-to-avatars", [[0, press]]);
    expect(at(closing.at(-1)!, "chat").x).toBe(80);
    expect(await app.box(button)).toEqual(before);
    expect(await app.evaluate(`document.activeElement === document.querySelector("${button}")`)).toBe(true);
    const opening = await film("button-to-names", [[0, press]]);
    for (const frames of [closing, opening]) expect(jumps(frames, frames).slice(0, 8)).toEqual([]);
    expect(await app.box(button)).toEqual(before);
    expect(opening.at(-1)!.marks).toEqual(closing[0]!.marks);
  }, 180_000);

  it("turn around halfway from where they are, as often as asked", async () => {
    await app.load();
    await app.move(700, 400);
    const whole = await film("whole", [[0, open]]);
    await film("back", [[0, close]]);
    const frames = await film("turned", [[0, open], [100, close], [240, open], [330, close], [360, open], [390, close]]);
    expect(jumps(frames, whole).slice(0, 8)).toEqual([]);
    expect(missing(frames)).toEqual([]);
    expect(frames.at(-1)!.marks).toEqual(frames[0]!.marks);
    expect(await app.evaluate(`Boolean(document.querySelector("[data-canvas-column]"))`)).toBe(false);
  }, 180_000);
});
