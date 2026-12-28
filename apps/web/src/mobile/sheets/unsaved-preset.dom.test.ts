// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { VoiceParts, VoicePresets, WirePreset } from "../../../../../packages/shared/voice-presets";
import type { VoiceSettings } from "../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import { StoreProvider, useStore, type Action } from "@/state/store";
import { PlatformContext, webPlatform, type BackGestureEvent, type MobilePlatform } from "../platform";
import { closeTopLayer } from "../back-layers";
import { SettingsSheet } from "./SettingsSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const VOICE: VoiceSettings = { callService: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null, speaks: null };
const COMPUTER: WirePreset = {
  id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
  runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: "Kokoro" }, needs: [],
};
const OFFERS: VoiceParts = {
  thinks: [],
  hears: [
    { from: "local", hasKey: true, rest: "listed", recommended: { id: "moonshine", name: "Moonshine", onComputer: { downloadedAs: "moonshine", bytes: 120_000_000, state: { phase: "ready" } } }, models: [] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: { id: "nova-3", name: "Nova-3" }, models: [] },
  ],
  speaks: [{ from: "local", hasKey: true, rest: "listed", recommended: { id: "kokoro", name: "Kokoro", onComputer: { downloadedAs: "kokoro", bytes: 65_000_000, state: { phase: "ready" } } }, models: [] }],
};

let root: Root;
let dispatch: (action: Action) => void;
let backGesture: ((event: BackGestureEvent) => boolean) | null;
let closed: number;

async function answer(path: string): Promise<Response> {
  if (path === "/api/voice/presets") return Response.json({ inUse: null, dictation: { offers: [], now: null }, builtIn: [COMPUTER], own: [] } satisfies VoicePresets);
  if (path === "/api/voice/parts") return Response.json(OFFERS);
  if (path === "/api/voice/services") return Response.json({ services: [] });
  if (path === "/api/voice/local") return Response.json({ available: true, size: 185_000_000, model: { phase: "ready" }, models: [], program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "" });
  if (path === "/api/config") return Response.json({ voice: VOICE });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 5)); });
const press = async (target: Element | null) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const find = (what: string) => document.querySelector<HTMLElement>(what);
const held = () => ({ name: find("[data-voice-unsaved] input")?.getAttribute("value") ?? (find("[data-voice-unsaved] input") as HTMLInputElement | null)?.value, told: find("[data-voice-save-first]")?.textContent });
const HELD = { name: "On this computer with Nova-3", told: "Save or discard first" };

function Settings() {
  dispatch = useStore().dispatch;
  const platform = { ...webPlatform(), native: false, kind: "web", onBackGesture: (listener) => { backGesture = listener; return () => { backGesture = null; }; } } as MobilePlatform;
  return createElement(PlatformContext, { value: platform },
    createElement("div", { className: "tako-mobile" },
      createElement(SettingsSheet, { sheet: { kind: "settings", page: "voice" }, open: true, onClose: () => { closed += 1; }, onOpenSheet: () => {}, onOpenChat: () => {} })));
}

beforeEach(async () => {
  setLocale("en");
  [backGesture, closed] = [null, 0];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => answer(String(input))));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Settings))));
  await act(async () => { dispatch({ type: "configStatus", config: { voice: VOICE } as never }); });
  await settle();
  await press(find('[data-voice-preset="computer"]'));
  await press(find('[data-voice-part-list="hears"]'));
  await press(find('[data-voice-part-list-row="deepgram"]'));
});
afterEach(async () => { act(() => root.unmount()); await settle(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("a changed built-in preset in the phone's Settings", () => {
  it("stays on the page on the phone's back button, and tells the person to save or discard first", async () => {
    await act(async () => { closeTopLayer(); });
    await settle();
    expect(held()).toEqual(HELD);
    expect(closed).toBe(0);
  });

  it("does not follow the back gesture off the page", async () => {
    let taken = true;
    await act(async () => { taken = backGesture!({ phase: "start", progress: 0 }); });
    await settle();
    expect(taken).toBe(false);
    expect(find("[data-voice-unsaved]")).not.toBeNull();
    expect(find("[data-no-swipe]")).not.toBeNull();
  });

  it("goes back again once the change is discarded", async () => {
    await press(find("[data-voice-draft-discard]"));
    await act(async () => { closeTopLayer(); });
    await settle();
    expect(find('[data-voice-preset="computer"]')).not.toBeNull();
    expect(find("[data-voice-unsaved]")).toBeNull();
  });
});
