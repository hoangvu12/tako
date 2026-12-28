// @vitest-environment happy-dom
import { act, createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { consumeVoiceServiceTarget, useVoiceServiceTarget } from "@/lib/open-settings";
import { askVoiceAgain } from "@/state/server-data/voice";
import { BotEditorStore, initialState } from "@/state/store";
import { BoxTroubleLine } from "./BoxTroubleLine";

function servicePageAskedFor(): string | null {
  let service: string | null = null;
  const probe = document.createElement("div"), reading = createRoot(probe);
  flushSync(() => reading.render(createElement(function Reads() { service = useVoiceServiceTarget(); return null; })));
  flushSync(() => reading.unmount());
  consumeVoiceServiceTarget();
  return service;
}

it("says the voice on this computer hears English only, and leads to where the voice and the language are chosen", () => {
  const dispatch = vi.fn(), onLeave = vi.fn(), host = document.createElement("div"), root = createRoot(host);
  document.body.append(host);
  const value = { state: initialState, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(BoxTroubleLine, { problem: { why: "english-only" }, onLeave }) })));

  expect(host.querySelector("[role=alert] span")!.textContent).toBe("The voice on this computer hears English only.");
  const button = host.querySelector("button")!;
  expect(button.textContent).toBe("Open Voice settings");
  button.click();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
  expect(onLeave).toHaveBeenCalledOnce();

  flushSync(() => root.unmount());
  host.remove();
});

it.each([
  ["names the language the voice on this computer can't hear", { missingLanguage: "vi" }, "The voice on this computer can't hear Vietnamese yet."],
  ["says the picked voice can't run on this computer", { cannotRunHere: true as const }, "The voice you picked can't run on this computer."],
])("%s, and leads to the Voice settings", (_what, reason, sentence) => {
  const host = document.createElement("div"), root = createRoot(host);
  const value = { state: initialState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(BoxTroubleLine, { problem: { why: "nothing-set-up", ...reason }, onLeave: vi.fn() }) })));
  expect(host.querySelector("[role=alert] span")!.textContent).toBe(sentence);
  expect(host.querySelector("button")!.textContent).toBe("Open Voice settings");
  flushSync(() => root.unmount());
});

it("names the service and the model dictation would not start with, and leads to where the model is chosen", () => {
  const dispatch = vi.fn(), onLeave = vi.fn(), host = document.createElement("div"), root = createRoot(host);
  document.body.append(host);
  const value = { state: initialState, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const problem = { why: "service", service: "elevenlabs", refusedModel: { service: "elevenlabs", use: "hearing", id: "scribe_v9", name: "Scribe v9" } } as const;
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(BoxTroubleLine, { problem, onLeave }) })));

  expect(host.querySelector("[role=alert] span")!.textContent).toBe("ElevenLabs wouldn't start with Scribe v9.");
  const button = host.querySelector("button")!;
  expect(button.textContent).toBe("Change the model");
  button.click();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
  expect(servicePageAskedFor()).toBe("elevenlabs");
  expect(onLeave).toHaveBeenCalledOnce();

  flushSync(() => root.unmount());
  host.remove();
});

it("goes away by itself once the key it asks for is added", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let configured = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ services: [{ id: "deepgram", calls: true, dictation: true, configured, models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } }] })));
  const readAgain = () => act(async () => { askVoiceAgain(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  const onLeave = vi.fn(), host = document.createElement("div"), root = createRoot(host);
  const value = { state: initialState, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(BoxTroubleLine, { problem: { why: "no-key", service: "deepgram" }, onLeave }) })));
  await readAgain();
  expect(onLeave).not.toHaveBeenCalled();
  configured = true;
  await readAgain();
  await vi.waitFor(() => expect(onLeave).toHaveBeenCalled());
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
