// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { consumeVoiceServiceTarget, useVoiceServiceTarget } from "@/lib/open-settings";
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
