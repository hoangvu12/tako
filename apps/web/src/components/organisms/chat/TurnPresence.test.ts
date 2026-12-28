// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import "@/testing/quiet-canceled-animations";

import { rotationHoldMs } from "@/lib/live-activity";
import { STATUS_EXIT_MS, TurnPresence } from "./TurnPresence";
import { LONG_TURN_MS, STATUS_HOLD_MS, WORD_DWELL_MS, WORD_SWAP } from "./use-status-label";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seed = "bot:thread:1";

let host: HTMLDivElement;
let root: Root;

function render(props: Partial<Parameters<typeof TurnPresence>[0]>) {
  act(() => root.render(createElement(TurnPresence, { avatar: "@", visible: true, seed, since: null, ...props })));
}

function saying(): string {
  const shown = host.querySelector("[data-turn-status]")?.cloneNode(true) as HTMLElement | undefined;
  shown?.querySelectorAll("[data-word-out]").forEach((word) => word.remove());
  return shown?.textContent?.replace(/\s+/g, " ").trim() ?? "";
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
  it("follows the step with how it is doing, and counts the time since its last output on its own", () => {
    vi.setSystemTime(1_000_000);
    const step = { since: 1_000_000 - 72_000, phrases: ["Running scrape.py"], phase: "step" };
    render({ ...step, hover: "python3 scrape.py --pages 40", quiet: { kind: "busy" } });
    expect(saying()).toBe("Running scrape.py · Busy, no output yet");
    expect(host.querySelector("[title='python3 scrape.py --pages 40']")?.textContent).toBe("Running scrape.py");
    render({ ...step, quiet: { kind: "output", at: 1_000_000 - 30_000 } });
    expect(saying()).toBe("Running scrape.py · Last output just now");
    act(() => void vi.advanceTimersByTime(45_000));
    expect(saying()).toBe("Running scrape.py · Last output 1 min ago");
  });
});

describe("the whole step, on hover", () => {
  it("says what the bot is doing in full, with how much is written", () => {
    render({ phrases: ["Saving a file"], phase: "step", detail: "Writing index.html", size: "14 KB" });
    expect(host.querySelector("[title^='Working']")?.getAttribute("title")).toBe("Working · Writing index.html · 14 KB");
  });
});

describe("coming and going", () => {
  it("leaves with the words it was saying, and is gone once it has faded", () => {
    render({ phrases: ["Running a command"], phase: "step" });
    render({ visible: false, phrases: ["Running a command"], phase: "step" });
    expect(saying()).toBe("Running a command");
    act(() => void vi.advanceTimersByTime(STATUS_EXIT_MS));
    expect(host.childElementCount).toBe(0);
  });

  it("opens what the bot is working on, once it has words to press", () => {
    const open = vi.fn();
    render({ phrases: ["Opening a page"], phase: "step", opens: { label: "Show the browser", open } });
    act(() => host.querySelector<HTMLButtonElement>("button[aria-label='Show the browser']")!.click());
    expect(open).toHaveBeenCalledOnce();
  });
});

describe("the words", () => {
  const pool = Array.from({ length: 12 }, (_, index) => `Word ${index}`);

  it("say Thinking when nothing is reported", () => {
    render({});
    expect(saying()).toBe("Thinking");
  });

  it("start with the pool's first, and only a long turn moves on, 7.9 to 9.9 s apart, never the same word twice in a row", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: pool, phase: "friendly:generic" });
    const said: Array<{ word: string; at: number }> = [{ word: saying(), at: Date.now() }];
    while (Date.now() < 10_000 + 60_000) {
      act(() => void vi.advanceTimersByTime(100));
      if (saying() !== said.at(-1)!.word) said.push({ word: saying(), at: Date.now() });
    }
    expect(said[0]!.word).toBe("Word 0");
    expect(said[1]!.at - 10_000, "nothing else until the turn is long").toBeGreaterThanOrEqual(LONG_TURN_MS);
    expect(said.length, "a minute says a handful of words").toBeGreaterThanOrEqual(5);
    for (let i = 2; i < said.length; i++) expect(said[i]!.at - said[i - 1]!.at, `gap ${i}`).toBeGreaterThanOrEqual(WORD_SWAP.duration + 7000);
    for (let i = 1; i < said.length; i++) expect(said[i]!.word, `word ${i}`).not.toBe(said[i - 1]!.word);
    for (const { word } of said) expect(pool).toContain(word);
  });

  it("says one phrase through a short turn, whatever its steps", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Running a command"], phase: "friendly:commands" });
    const said = new Set([saying()]);
    for (const [phrase, phase] of [["Reading files", "friendly:files"], ["Writing", "friendly:chat.typing"], ["Searching", "friendly:web"], ["Writing", "friendly:chat.typing"]]) {
      act(() => void vi.advanceTimersByTime(1_100));
      render({ since: 10_000, phrases: [phrase], phase });
      said.add(saying());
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
      expect(saying(), phase).toBe("Reading files");
    }
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    render({ since: 0, phrases: ["Running a command"], phase: "friendly:commands" });
    expect(saying(), "working on it is a new group").toBe("Running a command");
  });

  it("holds a word for its swap and its seeded time before the next", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: pool, phase: "friendly:generic" });
    const first = saying();
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration + rotationHoldMs(`${seed}|friendly:generic`, 0) - 1));
    expect(saying()).toBe(first);
    act(() => void vi.advanceTimersByTime(1));
    expect(saying()).not.toBe(first);
  });

  it("opens with a step's own words, and the bot's own words beat the generic pool at once", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Running a command"], phase: "friendly:commands" });
    expect(saying(), "what it is doing leads, not Thinking").toBe("Running a command");
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(saying()).toBe("Running a command");
    render({ since: 0, phrases: pool, phase: "friendly:generic" });
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(pool).toContain(saying());
    render({ since: 0, label: "Comparing standing desks", phrases: pool, phase: "friendly:generic" });
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(saying()).toBe("Comparing standing desks");
    act(() => void vi.advanceTimersByTime(30_000));
    expect(saying(), "one specific phrase stays put").toBe("Comparing standing desks");
  });

  it("lets a step's own words take over from Thinking once its swap is done, not after the full dwell", () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Thinking"], phase: "friendly:thinking" });
    expect(saying()).toBe("Thinking");
    act(() => void vi.advanceTimersByTime(300));
    render({ since: 10_000, phrases: ["Searching"], phase: "friendly:web" });
    expect(saying(), "Thinking stays up for its swap").toBe("Thinking");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration - 300));
    expect(saying(), "then the step it is on").toBe("Searching");
    act(() => void vi.advanceTimersByTime(1_000));
    render({ since: 10_000, phrases: ["Thinking"], phase: "friendly:thinking" });
    expect(saying(), "a step's words keep their full dwell before plain ones come back").toBe("Searching");
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS));
    expect(saying()).toBe("Thinking");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration));
    render({ since: 10_000, phrases: ["Remembering"], phase: "friendly:memory" });
    expect(saying(), "a step in thinking's own group still says what it is").toBe("Remembering");
  });

  it("says Writing at once while the reply is written, then Wrapping up", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: ["Writing", "Wrapping up"], phase: "friendly:chat.typing" });
    expect(saying()).toBe("Writing");
    act(() => void vi.advanceTimersByTime(WORD_SWAP.duration + 9000));
    expect(saying()).toBe("Wrapping up");
  });

  it("keeps each step's words readable 5 s past their swap however fast the steps come, then says only the newest", () => {
    vi.setSystemTime(10_000);
    render({ since: 0, phrases: ["Running a command"], phase: "friendly:commands" });
    expect(STATUS_HOLD_MS).toBe(WORD_SWAP.duration + WORD_DWELL_MS);
    expect(WORD_DWELL_MS).toBeGreaterThanOrEqual(5000);
    const said = [saying()];
    for (const [phrase, phase] of [["Reading files", "friendly:files"], ["Searching", "friendly:web"], ["Opening a page", "friendly:page"]]) {
      act(() => void vi.advanceTimersByTime(700));
      render({ since: 0, phrases: [phrase], phase });
      said.push(saying());
    }
    expect(said, "steps 0.7 s apart change nothing before the hold ends").toEqual(["Running a command", "Running a command", "Running a command", "Running a command"]);
    act(() => void vi.advanceTimersByTime(STATUS_HOLD_MS - 2100));
    expect(saying(), "the newest step, the two between never said").toBe("Opening a page");
  });

  it("keeps fun words out of a short turn and mixes them into a long one, never one word twice in a row", () => {
    const normal = ["Thinking", "Working", "On it", "Getting it done", "Figuring it out", "Almost there"];
    const fun = ["Noodling", "Percolating", "Brewing", "Tinkering", "Stargazing", "Scheming"];
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: normal, fun, phase: "friendly:generic" });
    const said = [saying()];
    while (Date.now() < 10_000 + 120_000) {
      act(() => void vi.advanceTimersByTime(500));
      if (saying() !== said.at(-1)) said.push(saying());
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
  const words = () => [...host.querySelectorAll("[data-turn-now], [data-word-out]")].map((word) => word.textContent);
  const runACommandThenWriteTheReply = () => {
    vi.setSystemTime(10_000);
    render({ since: 10_000, phrases: ["Running a command"], phase: "step" });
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
    act(() => void vi.advanceTimersByTime(61_000));
    expect(saying()).toBe("Running a command");
    expect(host.querySelector("[title^='Working']")!.getAttribute("title")).not.toMatch(/\d+\s*s\b|\dm\b/);
    expect(host.textContent).not.toMatch(/·\s*\d+\s*(s|m)\b/);
  });

  it("keeps the old words up while the new ones come in, hidden from screen readers, then drops them", () => {
    reduce(false);
    runACommandThenWriteTheReply();
    expect(words()).toEqual(["Running a command", "Writing the reply"]);
    expect(saying(), "only the new words are read out").toBe("Writing the reply");
    act(() => runs.forEach((run) => run.onfinish?.()));
    expect(words()).toEqual(["Writing the reply"]);
  });

  it("swaps at once under reduced motion, with no blur and nothing left behind", () => {
    reduce(true);
    runACommandThenWriteTheReply();
    expect(words()).toEqual(["Writing the reply"]);
    expect(runs.some((run) => run.keyframes.some((frame) => "filter" in frame))).toBe(false);
  });
});
