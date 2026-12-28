// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { ToolActivity } from "./ToolActivity";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type Held = { path: string; signal: AbortSignal; reply(body: object, status?: number): Promise<void> };
let asked: Held[];
const source = { threadId: "th1", messageId: "m1" };
const preview = "a".repeat(1_000);
const whole = `${preview}${"b".repeat(5_000)}`;
let root: Root; let host: HTMLDivElement;

beforeEach(() => {
  forgetAnswers();
  asked = [];
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    init.signal!.addEventListener("abort", () => reject(new DOMException("cut short", "AbortError")));
    asked.push({ path, signal: init.signal!, reply: (body, status = 200) => act(async () => { resolve(Response.json(body, { status })); await new Promise((done) => setTimeout(done, 5)); }) });
  }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const render = (tool: Record<string, unknown>) => act(() => root.render(createElement(ToolActivity, { tool: { name: "Bash", ok: true, ...tool }, source })));
const toggle = async (open: boolean) => {
  const row = host.querySelector<HTMLButtonElement>(".adv-row")!;
  if ((row.getAttribute("aria-expanded") === "true") !== open) await act(async () => row.click());
};
const shown = () => [...host.querySelectorAll("pre")].at(-1)?.textContent;

describe("ToolActivity: a clipped step", () => {
  it("loads its whole output once, when first opened, and has it at once after another chat was open in between", async () => {
    render({ output: preview, clipped: true });
    expect(asked).toHaveLength(0);
    await toggle(true);
    expect(asked.map(({ path }) => path)).toEqual(["/api/threads/th1/messages/m1/tool"]);
    await asked[0]!.reply({ output: whole });
    expect(shown()).toBe(whole);
    await toggle(false);
    await toggle(true);
    expect(shown()).toBe(whole);
    act(() => root.render(null));
    render({ output: preview, clipped: true });
    await toggle(true);
    expect(shown()).toBe(whole);
    expect(asked).toHaveLength(1);
  });

  it("shows the start while loading, and if loading fails says so and loads the rest on Try again", async () => {
    render({ output: preview, clipped: true });
    await toggle(true);
    expect(shown()).toBe(preview);
    await asked[0]!.reply({ error: "busy" }, 500);
    expect(shown()).toBe(preview);
    expect(host.textContent).toContain("Showing the start of the result only");
    await act(async () => [...host.querySelectorAll("button")].find((one) => one.textContent === "Try again")!.click());
    await asked[1]!.reply({ output: whole });
    expect(shown()).toBe(whole);
    expect(host.textContent).not.toContain("Showing the start of the result only");
  });

  it("cancels the request when closed mid-load, and asks again on reopen", async () => {
    render({ output: preview, clipped: true });
    await toggle(true);
    await toggle(false);
    expect(asked[0]!.signal.aborted).toBe(true);
    await toggle(true);
    await asked[1]!.reply({ output: whole });
    expect(shown()).toBe(whole);
  });

  it("asks again when the step's result changed, with the old one up meanwhile", async () => {
    render({ output: preview, clipped: true });
    await toggle(true);
    await asked[0]!.reply({ output: whole });
    render({ output: `${preview}c`, clipped: true });
    expect(shown()).toBe(whole);
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    await asked[1]!.reply({ output: "newer" });
    expect(shown()).toBe("newer");
  });

  it("never fetches a step that came whole", async () => {
    render({ output: "all of it" });
    await toggle(true);
    expect(asked).toHaveLength(0);
    expect(shown()).toBe("all of it");
  });
});

describe("ToolActivity: a step the bot saved to a file", () => {
  it("says how much of it the bot can read again, and whether it was cut", async () => {
    render({ output: preview, savedOutput: { file: "a.txt", bytes: 12_480, lines: 312, cut: false } });
    await toggle(true);
    expect(host.textContent).toContain("The bot can read all of it again: 12,480 bytes, 312 lines.");
    render({ output: preview, savedOutput: { file: "a.txt", bytes: 51_380_224, lines: 700_000, cut: true } });
    expect(host.textContent).toContain("The bot can read only its first 51,380,224 bytes (700,000 lines): the rest was too large to keep.");
    render({ output: preview });
    expect(host.textContent).not.toContain("The bot can read");
  });
});
