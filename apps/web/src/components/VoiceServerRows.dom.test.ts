// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { BotEditorStore, initialState, type AppState } from "@/state/store";
import { BotVoiceNotice } from "./VoiceServerRows";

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

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const open = () => act(async () => { host.querySelector<HTMLButtonElement>("[data-bot-voice-fix]")!.click(); });
const field = () => host.querySelector<HTMLInputElement>("input[type=password]");
const problem = () => host.querySelector("p[role=alert]")?.textContent;
const refused = () => new Response(JSON.stringify({ error: "That key was refused." }), { status: 400 });

async function save(key: string) {
  const state = { ...initialState, config: { tts: { configured: false, ready: false, voice: "", provider: "elevenlabs" } } } as unknown as AppState;
  const value = { state, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(BotVoiceNotice) })));
  await open();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), key);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { field()!.form!.requestSubmit(); });
}

it("opens the key field without the last key's error after Escape", async () => {
  vi.stubGlobal("fetch", async () => refused());
  await save("wrong-key");
  await see(() => expect(problem()).toContain("That key was refused."));
  await act(async () => { field()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await open();
  expect(field()!.value).toBe("");
  expect(problem()).toBeUndefined();
});

it("keeps the field open while the key is being saved, so a refusal shows beside the key it is about", async () => {
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { answer = resolve; }));
  await save("wrong-key");
  await act(async () => { [...host.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!.click(); });
  await act(async () => answer(refused()));
  await see(() => expect(problem()).toContain("That key was refused."));
  expect(field()!.value).toBe("wrong-key");
});
