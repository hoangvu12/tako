// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { VoiceParts, VoicePresets, WirePreset } from "../../../../../../packages/shared/voice-presets";
import type { LocalModelState, VoiceServiceStatus, VoiceSettings } from "../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Action } from "@/state/store";
import { VoiceStep } from "./VoiceStep";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const VOICE: VoiceSettings = { callService: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null, speaks: null };

const service = (id: VoiceServiceStatus["id"], configured: boolean): VoiceServiceStatus =>
  ({ id, calls: true, dictation: true, configured, ...(configured ? { last4: "9f2c" } : {}), models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });

const ELEVENLABS: WirePreset = {
  id: "elevenlabs", parts: { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } },
  runs: "on-the-service", models: { hears: "Scribe", thinks: "GLM", speaks: "Eleven" }, thinksFrom: "elevenlabs", needs: [{ kind: "key", service: "elevenlabs" }],
};
const DEEPGRAM: WirePreset = {
  id: "deepgram", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } },
  runs: "on-the-service", models: { hears: "Flux", thinks: "GPT-5.4 mini", speaks: "Aura-2" }, thinksFrom: "deepgram", needs: [],
};
const COMPUTER: WirePreset = {
  id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
  runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: "Kokoro" },
  thinksUnpicked: { instanceId: "one", engine: "claudeAgent", model: "claude-haiku-5-5" }, needs: [],
};

let root: Root;
let own: WirePreset[];
let inUse: string | null;
let dictation: string | null;
let moonshine: LocalModelState;
let wentOn: number;
let downloadsStarted: string[];

const onThisComputerPreset = (): WirePreset => ({ ...COMPUTER, needs: moonshine.phase === "ready" ? [] : [{ kind: "download", model: "moonshine", downloads: ["moonshine"], bytes: 120 * MB, ...(moonshine.phase === "downloading" ? { isRunning: true as const } : {}) }] });
const presetsNow = (): VoicePresets => ({ inUse, builtIn: [ELEVENLABS, DEEPGRAM, onThisComputerPreset()], own, dictation: { offers: [], now: null } });
const moonshineOffered = () => ({ id: "moonshine", name: "Moonshine", onComputer: { downloadedAs: "moonshine", bytes: 120 * MB, state: moonshine } });
const offersNow = (): VoiceParts => ({
  thinks: [],
  hears: [
    { from: "local", hasKey: true, rest: "listed", recommended: moonshineOffered(), models: [moonshineOffered()] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: { id: "nova-3", name: "Nova-3" }, models: [] },
  ],
  speaks: [
    { from: "local", hasKey: true, rest: "listed", recommended: { id: "kokoro", name: "Kokoro", onComputer: { downloadedAs: "kokoro", bytes: 65 * MB, state: { phase: "ready" } } }, models: [] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: { id: "aura-2", name: "Aura-2" }, models: [] },
  ],
});
const onThisComputer = () => ({
  available: true, size: 185 * MB, model: { phase: "ready" }, program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "",
  models: [{ id: "moonshine", pickedAs: "moonshine", runsHere: true, name: "Moonshine", part: "hear", languages: ["en"], bytes: 120 * MB, bytesLeft: 0, state: moonshine, runsOn: [] }],
});

async function answer(address: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  const [path] = address.split("?");
  if (path === "/api/voice/presets" && method === "POST") {
    const sent = JSON.parse(String(init!.body)) as { name: string; parts: WirePreset["parts"] };
    const saved: WirePreset = { id: `own-${own.length + 1}`, name: sent.name, parts: sent.parts, runs: "in-tako", models: { hears: "Nova-3", thinks: "Claude Haiku 5.5", speaks: "Aura-2" }, needs: "live" in sent.parts || sent.parts.hears.from !== "local" ? [] : onThisComputerPreset().needs };
    own = [...own, saved];
    return Response.json(saved, { status: 201 });
  }
  if (path === "/api/voice/presets/in-use" && method === "PUT") {
    inUse = (JSON.parse(String(init!.body)) as { id: string | null }).id;
    return Response.json(presetsNow());
  }
  if (path === "/api/voice/settings" && method === "PATCH") {
    dictation = (JSON.parse(String(init!.body)) as { dictationHears?: { from: string } }).dictationHears?.from ?? dictation;
    return Response.json({ voice: VOICE });
  }
  if (path === "/api/voice/local/prepare") {
    const { model } = JSON.parse(String(init!.body)) as { model: string };
    downloadsStarted.push(model);
    moonshine = { phase: "downloading", received: 0 };
    return Response.json(onThisComputer(), { status: 202 });
  }
  if (path === "/api/voice/local/cancel") {
    if (moonshine.phase === "downloading") moonshine = { phase: "unfinished", received: moonshine.received };
    return Response.json(onThisComputer());
  }
  if (path === "/api/voice/local" && method === "DELETE") {
    if (moonshine.phase === "downloading") return Response.json({ error: "The voice is still downloading." }, { status: 409 });
    moonshine = { phase: "missing" };
    return Response.json(onThisComputer());
  }
  if (path === "/api/voice/presets") return Response.json(presetsNow());
  if (path === "/api/voice/parts") return Response.json(offersNow());
  if (path === "/api/voice/services") return Response.json({ services: [service("deepgram", true), service("elevenlabs", false)] });
  if (path === "/api/voice/local") return Response.json(onThisComputer());
  if (path === "/api/config") return Response.json({ voice: VOICE });
  if (path === "/api/auth/session") return Response.json({ kind: "loopback" });
  if (path.startsWith("/api/voice/services/")) return Response.json({ models: [{ id: "gpt-5.4-mini", name: "GPT-5.4 mini" }], recommended: "gpt-5.4-mini", picked: null, inUse: "gpt-5.4-mini" });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const press = async (target: Element | null | undefined) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const find = <Found extends Element = HTMLElement>(what: string) => document.querySelector<Found>(what);
const radioOf = (id: string) => find(`[data-voice-preset="${id}"] [role="radio"]`);
const pickedRows = () => [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].map((radio) => radio.closest<HTMLElement>("[data-voice-preset]")!.dataset.voicePreset);
const rowsInOrder = () => [...document.querySelectorAll<HTMLElement>("[data-voice-preset]")].map((row) => row.dataset.voicePreset);
const continues = () => find<HTMLButtonElement>("[data-voice-continue]")!;
const skips = () => find<HTMLButtonElement>("[data-voice-skip]")!;
const nameField = () => find<HTMLInputElement>("[data-voice-unsaved] input");

async function changeWhatHears(to: string): Promise<void> {
  await press(find('[data-voice-part-list="hears"]'));
  await press(find(`[data-voice-part-list-row="${to}"]`));
}

let dispatch: (action: Action) => void;

function Step() {
  const { state } = useStore();
  dispatch = useStore().dispatch;
  return state.config ? createElement(VoiceStep, { onNext: () => { wentOn += 1; } }) : null;
}

beforeEach(async () => {
  forgetAnswers();
  setLocale("en");
  [own, inUse, dictation, moonshine, wentOn, downloadsStarted] = [[], null, null, { phase: "ready" }, 0, []];
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

async function arrive(): Promise<void> {
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Step))));
  await act(async () => dispatch({ type: "configStatus", config: { voice: VOICE } as never }));
  await settle();
}

afterEach(async () => { act(() => root.unmount()); await settle(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("the voice step of the first setup", () => {
  it("has nothing picked on arrival, so Continue waits while Skip for now is there", async () => {
    await arrive();
    expect(rowsInOrder()).toEqual(["elevenlabs", "deepgram", "computer"]);
    expect(pickedRows()).toEqual([]);
    expect(continues().disabled).toBe(true);
    expect(skips().textContent).toBe("Skip for now");
  });

  it("puts the picked preset in use when the person continues", async () => {
    await arrive();
    await press(radioOf("deepgram"));
    expect(pickedRows()).toEqual(["deepgram"]);
    expect(continues().disabled).toBe(false);
    expect(skips().textContent).toBe("Skip for now");
    await press(continues());
    expect({ inUse, dictation, wentOn }).toEqual({ inUse: "deepgram", dictation: null, wentOn: 1 });
  });

  it("does not continue with a service that has no key yet", async () => {
    await arrive();
    await press(radioOf("elevenlabs"));
    expect(find("[data-voice-key='elevenlabs'] input")).not.toBeNull();
    expect(continues().disabled).toBe(true);
    await press(continues());
    expect({ inUse, wentOn }).toEqual({ inUse: null, wentOn: 0 });
  });

  it("holds Continue while a change is not saved, and picks the saved preset under the one it came from", async () => {
    await arrive();
    await press(radioOf("computer"));
    await changeWhatHears("deepgram");
    expect(nameField()?.value).toBe("On this computer with Nova-3");
    expect(continues().disabled).toBe(true);
    await press(continues());
    expect({ inUse, wentOn }).toEqual({ inUse: null, wentOn: 0 });

    await press(find("[data-voice-draft-save]"));
    expect(nameField()).toBeNull();
    expect(rowsInOrder()).toEqual(["elevenlabs", "deepgram", "computer", "own-1"]);
    expect(pickedRows()).toEqual(["own-1"]);
    expect(document.activeElement).toBe(radioOf("own-1"));
    expect(continues().disabled).toBe(false);
    await press(continues());
    expect({ inUse, wentOn }).toEqual({ inUse: "own-1", wentOn: 1 });
  });

  it("keeps an unsaved change in place when the person picks another row", async () => {
    await arrive();
    await press(radioOf("computer"));
    await changeWhatHears("deepgram");
    await press(radioOf("deepgram"));
    expect(pickedRows()).toEqual(["computer"]);
    expect(nameField()?.value).toBe("On this computer with Nova-3");
    await press(find("[data-voice-draft-discard]"));
    expect(nameField()).toBeNull();
    expect(document.activeElement).toBe(radioOf("computer"));
    expect(continues().disabled).toBe(false);
  });

  it("starts the download of what On this computer misses when the person continues, and none when they skip", async () => {
    moonshine = { phase: "missing" };
    await arrive();
    await press(radioOf("computer"));
    expect(find("[data-voice-download-size]")?.textContent).toBe("120 MB");
    expect(downloadsStarted).toEqual([]);
    await press(skips());
    expect({ downloadsStarted, inUse, wentOn }).toEqual({ downloadsStarted: [], inUse: null, wentOn: 1 });
    await press(continues());
    expect({ downloadsStarted, inUse, wentOn }).toEqual({ downloadsStarted: ["moonshine"], inUse: "computer", wentOn: 2 });
  });

  it("starts the download of a model on this computer when the change that picks it is saved, and Continue starts no second one", async () => {
    moonshine = { phase: "missing" };
    await arrive();
    await press(radioOf("deepgram"));
    await changeWhatHears("local/moonshine");
    expect(downloadsStarted).toEqual([]);
    await press(find("[data-voice-draft-save]"));
    expect(downloadsStarted).toEqual(["moonshine"]);
    expect(find("[data-voice-part-cancel]")).not.toBeNull();
    await press(continues());
    expect({ downloadsStarted, moonshine: moonshine.phase, inUse, wentOn }).toEqual({ downloadsStarted: ["moonshine"], moonshine: "downloading", inUse: "own-1", wentOn: 1 });
  });

  it("skips after such a save: the download stops, its half file goes and no preset is in use", async () => {
    moonshine = { phase: "missing" };
    await arrive();
    await press(radioOf("deepgram"));
    await changeWhatHears("local/moonshine");
    await press(find("[data-voice-draft-save]"));
    await press(skips());
    expect({ moonshine, inUse, wentOn }).toEqual({ moonshine: { phase: "missing" }, inUse: null, wentOn: 1 });
  });

  it("skips with a download running: the download stops, its half file goes and no preset is in use", async () => {
    moonshine = { phase: "downloading", received: 40 * MB };
    await arrive();
    await press(radioOf("computer"));
    await press(skips());
    expect({ moonshine, inUse, wentOn }).toEqual({ moonshine: { phase: "missing" }, inUse: null, wentOn: 1 });
  });

  it("skips with a change open: the change is dropped and nothing is saved or in use", async () => {
    await arrive();
    await press(radioOf("computer"));
    await changeWhatHears("deepgram");
    await press(skips());
    expect({ own, inUse, wentOn }).toEqual({ own: [], inUse: null, wentOn: 1 });
  });
});
