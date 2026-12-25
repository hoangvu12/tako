// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { VoiceLocalModelRow } from "./VoiceLocalModelRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Answer = () => Promise<Response>;
const at = (state: object): Answer => async () => new Response(JSON.stringify({ available: true, models: [{ id: "moonshine-base", bytes: 100, languages: "en", state }] }));
const failed: Answer = async () => new Response("{}", { status: 502 });
const missing = at({ phase: "missing" }), ready = at({ phase: "ready" }), started = at({ phase: "downloading", received: 10, total: 100 });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const shown = () => host.querySelector<HTMLElement>("[data-voice-local-state]")?.dataset.voiceLocalState;

async function open(checks: Answer[]) {
  vi.useFakeTimers();
  let asked = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path.endsWith("/prepare")) return new Response("{}");
    asked += 1;
    return checks[Math.min(asked, checks.length) - 1]!();
  });
  await act(async () => root.render(createElement(VoiceLocalModelRow, { model: "moonshine-base", language: "" })));
  await pass(0);
}

it("keeps following a download after one failed check", async () => {
  await open([started, failed, ready]);
  expect(host.textContent).toContain("10%");
  await pass(1_000);
  expect(host.textContent).toContain("10%");
  await pass(1_000);
  expect(shown()).toBe("ready");
});

it("follows a download whose very first check failed", async () => {
  await open([missing, failed, started, ready]);
  await act(async () => { host.querySelector<HTMLButtonElement>("[data-voice-local-download]")!.click(); });
  await pass(0);
  expect(shown()).toBe("missing");
  await pass(1_000);
  expect(shown()).toBe("downloading");
  await pass(1_000);
  expect(shown()).toBe("ready");
});

it("offers the model once a check gets through, though the first one failed", async () => {
  await open([failed, missing]);
  await pass(1_000);
  expect(shown()).toBe("missing");
});

it("says the download stopped after ten failed checks in a row, and Download starts it again", async () => {
  await open([started, ...Array<Answer>(10).fill(failed), started, ready]);
  await pass(9_000);
  expect(host.textContent).toContain("10%");
  await pass(1_000);
  expect(host.querySelector("[role=alert]")?.textContent).toBe("The download stopped. Try again.");
  await pass(60_000);
  expect(shown()).toBe("missing");
  await act(async () => { host.querySelector<HTMLButtonElement>("[data-voice-local-download]")!.click(); });
  await pass(0);
  expect(host.textContent).toContain("10%");
  await pass(1_000);
  expect(shown()).toBe("ready");
});
