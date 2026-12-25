// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import "@/testing/quiet-canceled-animations";

import { rotationHoldMs } from "@/lib/live-activity";
import { LONG_TURN_MS, STATUS_HOLD_MS, STATUS_QUIET_MS, TurnPresence, WORD_SWAP } from "./TurnPresence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seed = "bot:thread:1";

let host: HTMLDivElement;
let root: Root;

function render(props: Record<string, unknown>) {
  act(() => root.render(createElement(TurnPresence, { avatar: null, visible: true, seed, since: null, ...props })));
}

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("a long step's quiet part", () => {
  const line = () => host.querySelector("[data-turn-status]")?.textContent?.replace(/\s+/g, " ").trim();

  it("follows the step with how it is doing, and counts the time since its last output on its own", () => {
    vi.setSystemTime(1_000_000);
    render({ since: 1_000_000 - 72_000, phrases: ["Running scrape.py"], phase: "step", hover: "python3 scrape.py --pages 40", quiet: { kind: "busy" } });
    expect(line()).toBe("Running scrape.py · Busy, no output yet");
    expect(host.querySelector("[data-turn-now]")?.getAttribute("title")).toBe("python3 scrape.py --pages 40");
    render({ since: 1_000_000 - 72_000, phrases: ["Running scrape.py"], phase: "step", quiet: { kind: "output", at: 1_000_000 - 30_000 } });
    expect(host.querySelector("[data-turn-quiet]")?.textContent).toBe("Last output just now");
    act(() => void vi.advanceTimersByTime(45_000));
    expect(host.querySelector("[data-turn-quiet]")?.textContent).toBe("Last output 1 min ago");
  });

  it("says it after the one phrase", () => {
    render({ phrases: ["Running scrape.py"], phase: "step", quiet: { kind: "network" } });
    expect(line() ?? "", "the mark comes alone first, as grok's does").toBe("");
    act(() => void vi.advanceTimersByTime(STATUS_QUIET_MS.max));
    expect(line()).toBe("Running scrape.py · Waiting on the network");
  });
});

const saying = () => {
  const shown = host.querySelector("[data-turn-status]")?.cloneNode(true) as HTMLElement | undefined;
  shown?.querySelectorAll("[data-word-out]").forEach((word) => word.remove());
  return shown?.textContent?.replace(/\s+/g, " ").trim() ?? "";
};

describe("the rotating words", () => {
  const line = saying;
  const pool = Array.from({ length: 12 }, (_, index) => `Word ${index}`);

  it("shows the mark alone first, then one word, and only a long turn moves on, 7.9 to 9.9 s apart, never the same word twice in a row", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: pool, phase: "friendly:generic" });
    expect(line(), "the mascot alone for a beat").toBe("");
    act(() => void vi.advanceTimersByTime(STATUS_QUIET_MS.max));
    const said: Array<{ word: string; at: number }> = [{ word: line(), at: Date.now() }];
    while (Date.now() < 10_000 + 60_000) {
      act(() => void vi.advanceTimersByTime(100));
      if (line() !== said.at(-1)!.word) said.push({ word: line(), at: Date.now() });
    }
    expect(said[0]!.word, "it opens with the pool's first word").toBe("Word 0");
    expect(said[1]!.at - 10_000, "nothing else until the turn is long").toBeGreaterThanOrEqual(LONG_TURN_MS);
    expect(said.length, "a minute says a handful of words").toBeGreaterThanOrEqual(5);
    for (let i = 2; i < said.length; i++) expect(said[i]!.at - said[i - 1]!.at, `gap ${i}`).toBeGreaterThanOrEqual(WORD_SWAP.duration + 7000);
    for (let i = 1; i < said.length; i++) expect(said[i]!.word, `word ${i}`).not.toBe(said[i - 1]!.word);
    for (const { word } of said) expect(pool).toContain(word);
    expect(host.querySelector("[data-turn-now]")?.classList, "a later word crossfades in place, it does not rise").not.toContain("turn-label-in");
  });

  it("says one phrase through a short turn, whatever its steps", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Running a command"], phase: "friendly:commands", wordsAtOnce: true });
    const said = new Set([line()]);
    for (const [phrase, phase] of [["Reading files", "friendly:files"], ["Writing", "friendly:chat.typing"], ["Searching", "friendly:web"], ["Writing", "friendly:chat.typing"]]) {
      act(() => void vi.advanceTimersByTime(1_100));
      render({ since: 10_000, phrases: [phrase], phase, wordsAtOnce: true });
      said.add(line());
    }
    expect(Date.now() - 10_000).toBeLessThan(6_000);
    expect([...said], "the step it opened on, never Thinking first").toEqual(["Running a command"]);
  });

  it("never changes its words for a step in the same coarse group", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: ["Reading files"], phase: "friendly:files" });
    for (const [phrase, phase] of [["Searching", "friendly:web"], ["Opening a page", "friendly:page"], ["Clicking", "friendly:clicking"], ["Reading files", "friendly:files"]]) {
      act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS + 1_000));
      render({ since: 0, phrases: [phrase], phase });
      expect(line(), phase).toBe("Reading files");
    }
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    render({ since: 0, phrases: ["Running a command"], phase: "friendly:commands" });
    expect(line(), "working on it is a new group").toBe("Running a command");
  });

  it("holds a word for its swap and its seeded time before the next", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: pool, phase: "friendly:generic" });
    const first = line();
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration + rotationHoldMs(`${seed}|friendly:generic`, 0) - 1));
    expect(line()).toBe(first);
    act(() => void vi.advanceTimersByTime(1));
    expect(line()).not.toBe(first);
  });

  it("opens with a step's own words, and the bot's own words beat the generic pool at once", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000 - STATUS_QUIET_MS.max, phrases: ["Running a command"], phase: "friendly:commands" });
    expect(line(), "what it is doing leads, not Thinking").toBe("Running a command");
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(line()).toBe("Running a command");
    render({ since: 0, phrases: pool, phase: "friendly:generic" });
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(pool).toContain(line());
    render({ since: 0, label: "Comparing standing desks", phrases: pool, phase: "friendly:generic" });
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(line()).toBe("Comparing standing desks");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(line(), "one specific phrase stays put").toBe("Comparing standing desks");
  });

  it("lets a step's own words take over from Thinking once its swap is done, not after the full dwell", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Thinking"], phase: "friendly:thinking", wordsAtOnce: true });
    expect(line()).toBe("Thinking");
    act(() => void vi.advanceTimersByTime(300));
    render({ since: 10_000, phrases: ["Searching"], phase: "friendly:web", wordsAtOnce: true });
    expect(line(), "Thinking stays up for its swap").toBe("Thinking");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration - 300));
    expect(line(), "then the step it is on").toBe("Searching");
    act(() => void vi.advanceTimersByTime(1_000));
    render({ since: 10_000, phrases: ["Thinking"], phase: "friendly:thinking", wordsAtOnce: true });
    expect(line(), "a step's words keep their full dwell before plain ones come back").toBe("Searching");
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(line()).toBe("Thinking");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration));
    render({ since: 10_000, phrases: ["Remembering"], phase: "friendly:memory", wordsAtOnce: true });
    expect(line(), "a step in thinking's own group still says what it is").toBe("Remembering");
  });

  it("says Writing at once while the reply is written, then Wrapping up", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: ["Writing", "Wrapping up"], phase: "friendly:chat.typing" });
    expect(line()).toBe("Writing");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration + 9000));
    expect(line()).toBe("Wrapping up");
  });

  it("keeps each step's words readable 5 s past their swap however fast the steps come, then says only the newest", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: ["Running a command"], phase: "friendly:commands" });
    const said = [line()];
    for (const [phrase, phase] of [["Reading files", "friendly:files"], ["Searching", "friendly:web"], ["Opening a page", "friendly:page"]]) {
      act(() => void vi.advanceTimersByTime(700));
      render({ since: 0, phrases: [phrase], phase });
      said.push(line());
    }
    expect(said, "steps 0.7 s apart change nothing before the hold ends").toEqual(["Running a command", "Running a command", "Running a command", "Running a command"]);
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS - 2100));
    expect(line(), "the newest step, the two between never said").toBe("Opening a page");
  });

  it("keeps fun words out of a short turn and mixes them into a long one, never one word twice in a row", () => {
    const normal = ["Thinking", "Working", "On it", "Getting it done", "Figuring it out", "Almost there"];
    const fun = ["Noodling", "Percolating", "Brewing", "Tinkering", "Stargazing", "Scheming"];
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: normal, fun, phase: "friendly:generic" });
    act(() => void vi.advanceTimersByTime(STATUS_QUIET_MS.max));
    const said = [line()];
    while (Date.now() < 10_000 + 120_000) {
      act(() => void vi.advanceTimersByTime(500));
      if (line() !== said.at(-1)) said.push(line());
    }
    expect(said[0]).toBe("Thinking");
    const early = said.slice(0, 2);
    expect(early.every((word) => normal.includes(word)), `first 20 s: ${early.join(", ")}`).toBe(true);
    expect(said.some((word) => fun.includes(word)), "a two minute turn says some fun words").toBe(true);
    expect(said.filter((word) => normal.includes(word)).length, "plain words still lead overall").toBeGreaterThan(said.filter((word) => fun.includes(word)).length);
  });
});

describe("the working line swapping words", () => {
  type Run = { el: HTMLElement; keyframes: Keyframe[]; options: KeyframeAnimationOptions; onfinish: (() => void) | null };
  let runs: Run[] = [];
  const reduce = (on: boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: on && query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {},
  }) as unknown as MediaQueryList);
  const words = () => [...host.querySelectorAll<HTMLElement>("[data-turn-status] .status-shimmer")];
  const swap = () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Running a command"], phase: "step" });
    act(() => void vi.advanceTimersByTime(STATUS_QUIET_MS.max));
    render({ since: 10_000, phrases: ["Writing the reply"], phase: "write" });
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
  };

  beforeEach(() => {
    runs = [];
    vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (this: HTMLElement, keyframes, options) {
      const run: Run = { el: this, keyframes: keyframes as Keyframe[], options: options as KeyframeAnimationOptions, onfinish: null };
      runs.push(run);
      return Object.assign(run, { cancel: () => {} }) as unknown as Animation;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("never counts seconds, on the line or in its tooltip", () => {
    reduce(false);
    vi.setSystemTime(100_000);
    render({ since: 100_000 - 8_000, phrases: ["Running a command"], phase: "step" });
    act(() => void vi.advanceTimersByTime(STATUS_QUIET_MS.max + 61_000));
    expect(saying()).toBe("Running a command");
    const row = host.querySelector<HTMLElement>("[data-turn-status]")!.closest("[title]");
    expect(row?.getAttribute("title") ?? "").not.toMatch(/\d+\s*s\b|\dm\b/);
    expect(host.textContent).not.toMatch(/·\s*\d+\s*(s|m)\b/);
  });

  it("keeps the old and the new words mounted in one cell while they crossfade with a blur, then drops the old", () => {
    reduce(false);
    swap();
    const [out, into] = words().map((word) => word.parentElement!);
    expect(words().map((word) => word.textContent)).toEqual(["Running a command", "Writing the reply"]);
    expect(out!.hasAttribute("data-word-out") && out!.getAttribute("aria-hidden")).toBe("true");
    expect(into!.hasAttribute("data-word-in")).toBe(true);
    expect(out!.parentElement, "both words share one grid cell").toBe(into!.parentElement);
    for (const word of [out!, into!]) expect(word.className).toContain("[grid-area:1/1]");
    const fadeOut = runs.find((run) => run.el === out)!;
    const fadeIn = runs.find((run) => run.el === into)!;
    expect(fadeOut.keyframes).toEqual([{ opacity: 1, filter: "blur(0px)" }, { opacity: 0, filter: "blur(4px)" }]);
    expect(fadeIn.keyframes).toEqual([{ opacity: 0, filter: "blur(4px)" }, { opacity: 1, filter: "blur(0px)" }]);
    for (const run of [fadeOut, fadeIn]) expect(run.options).toMatchObject({ duration: 880, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    expect(into!.classList, "no rise on a swap").not.toContain("turn-label-in");
    act(() => fadeOut.onfinish!());
    expect(words().map((word) => word.textContent)).toEqual(["Writing the reply"]);
    expect(host.querySelector("[data-word-out], [data-word-in]")).toBeNull();
  });

  it("swaps at once under reduced motion, with no blur and nothing left behind", () => {
    reduce(true);
    swap();
    expect(words().map((word) => word.textContent)).toEqual(["Writing the reply"]);
    expect(runs.some((run) => run.keyframes.some((frame) => "filter" in frame))).toBe(false);
  });
});
