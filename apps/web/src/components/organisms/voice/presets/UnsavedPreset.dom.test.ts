// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { VoiceParts, VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { VoiceServiceStatus, VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import type { CardSealKey } from "../../../../../../../packages/shared/saved-secrets";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Action } from "@/state/store";
import { SettingsModal } from "@/components/organisms/settings/SettingsModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const SERVER_SEALER: string = "../../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };
const sealer = createCardSealer();
const MB = 1_000_000;
const VOICE: VoiceSettings = { callService: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null, speaks: null };

const service = (id: VoiceServiceStatus["id"], configured: boolean): VoiceServiceStatus =>
  ({ id, calls: true, dictation: false, configured, ...(configured ? { last4: "9f2c" } : {}), models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });

const COMPUTER: WirePreset = {
  id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
  runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: "Kokoro" },
  thinksUnpicked: { instanceId: "one", engine: "claudeAgent", model: "claude-haiku-5-5" }, needs: [],
};
const DEEPGRAM: WirePreset = {
  id: "deepgram", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } },
  runs: "on-the-service", models: { hears: "Flux", thinks: "GPT-5.4 mini", speaks: "Aura-2" }, thinksFrom: "deepgram", needs: [],
};
const OFFERS: VoiceParts = {
  thinks: [],
  hears: [
    { from: "local", hasKey: true, rest: "listed", recommended: { id: "moonshine", name: "Moonshine", onComputer: { downloadedAs: "moonshine", bytes: 120 * MB, state: { phase: "ready" } } }, models: [{ id: "moonshine", name: "Moonshine", onComputer: { downloadedAs: "moonshine", bytes: 120 * MB, state: { phase: "ready" } } }, ] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: { id: "nova-3", name: "Nova-3" }, models: [] },
    { from: "elevenlabs", hasKey: false, rest: "listed", recommended: { id: "scribe", name: "Scribe" }, models: [] },
  ],
  speaks: [
    { from: "local", hasKey: true, rest: "listed", recommended: { id: "kokoro", name: "Kokoro", onComputer: { downloadedAs: "kokoro", bytes: 65 * MB, state: { phase: "ready" } } }, models: [{ id: "kokoro", name: "Kokoro", onComputer: { downloadedAs: "kokoro", bytes: 65 * MB, state: { phase: "ready" } } }, { id: "piper", name: "Piper", onComputer: { downloadedAs: "piper", bytes: 40 * MB, state: { phase: "downloading", received: 10 * MB } } }] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: { id: "aura-2", name: "Aura-2" }, models: [] },
  ],
};

let root: Root;
let dispatch: (action: Action) => void;
let own: WirePreset[];
let added: unknown[];
let inUse: string | null;
let refusesCallsWith: string | null;
let refusesToSaveWith: string | null;
let letTheSaveThrough: (() => void) | null;
let holdsTheSave: boolean;
let onThisComputerNeeds: WirePreset["needs"];
let elevenLabsHasItsKey: boolean;
let theKeyArrived: () => void;

const presetsNow = (): VoicePresets => ({ inUse, dictation: { offers: [], now: null }, builtIn: [DEEPGRAM, { ...COMPUTER, needs: onThisComputerNeeds }], own });

async function answer(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  if (path === "/api/voice/presets" && method === "POST") {
    const sent = JSON.parse(String(init!.body)) as { name: string; parts: WirePreset["parts"] };
    if (refusesToSaveWith) return Response.json({ error: refusesToSaveWith }, { status: 400 });
    if (holdsTheSave) await new Promise<void>((through) => { const others = letTheSaveThrough; letTheSaveThrough = () => { others?.(); through(); }; });
    added.push(sent);
    const saved: WirePreset = { id: `own-${own.length + 1}`, name: sent.name, parts: sent.parts, runs: "in-tako", models: { hears: "Nova-3", thinks: "Claude Haiku 5.5", speaks: "Kokoro" }, needs: [] };
    own = [...own, saved];
    return Response.json(saved, { status: 201 });
  }
  if (path === "/api/voice/presets/in-use" && method === "PUT") {
    if (refusesCallsWith) return Response.json({ error: refusesCallsWith }, { status: 409 });
    inUse = (JSON.parse(String(init!.body)) as { id: string | null }).id;
    return Response.json(presetsNow());
  }
  if (path === "/api/voice/presets") return Response.json(presetsNow());
  if (path === "/api/voice/parts") return Response.json(OFFERS);
  if (path === "/api/voice/services") return Response.json({ services: [service("deepgram", true), service("elevenlabs", elevenLabsHasItsKey)] });
  if (path === "/api/seal-key") return Response.json({ sealKey: sealer.publicKey() });
  if (path === "/api/voice/services/elevenlabs/check") return Response.json({ ok: true });
  if (path === "/api/config" && method === "PUT") {
    elevenLabsHasItsKey = true;
    theKeyArrived();
  }
  if (path === "/api/voice/local") return Response.json({ available: true, size: 185 * MB, model: { phase: "ready" }, models: [], program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "" });
  if (path === "/api/config") return Response.json({ voice: VOICE });
  if (path === "/api/auth/session") return Response.json({ kind: "loopback" });
  if (path.startsWith("/api/voice/services/")) return Response.json({ models: [{ id: "gpt-5.4-mini", name: "GPT-5.4 mini" }], recommended: "gpt-5.4-mini", picked: null, inUse: "gpt-5.4-mini" });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const press = async (target: Element | null | undefined) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const find = <Found extends Element = HTMLElement>(what: string) => document.querySelector<Found>(what);
const unsaved = () => find("[data-voice-unsaved]");
const nameField = () => unsaved()?.querySelector("input") ?? null;
const saveFirst = () => find("[data-voice-save-first]")?.textContent;
const openPreset = (id: string) => press(find(`[data-voice-preset="${id}"]`));
const valueOf = (part: "hears" | "thinks" | "speaks") => find(`[data-voice-part="${part}"] [aria-haspopup]`)?.textContent;

async function pick(part: "hears" | "speaks", row: string): Promise<void> {
  await press(find(`[data-voice-part-list="${part}"]`));
  await press(find(`[data-voice-part-list-row="${row}"]`));
}

async function type(input: HTMLInputElement, text: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

function Settings() {
  const { state } = useStore();
  dispatch = useStore().dispatch;
  return state.appSettingsOpen ? createElement(SettingsModal) : null;
}

beforeEach(async () => {
  forgetAnswers();
  setLocale("en");
  elevenLabsHasItsKey = false;
  [own, added, inUse, refusesCallsWith, refusesToSaveWith, letTheSaveThrough, holdsTheSave, onThisComputerNeeds] = [[], [], null, null, null, null, false, []];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Settings))));
});

async function openVoiceSettings(): Promise<void> {
  await act(async () => { dispatch({ type: "configStatus", config: { voice: VOICE } as never }); dispatch({ type: "toggleAppSettings", open: true, section: "voice" }); });
  await settle();
}

async function changeOnThisComputer(): Promise<void> {
  await openVoiceSettings();
  await openPreset("computer");
  await pick("hears", "deepgram");
}

const heldOnThePage = () => ({ name: nameField()?.value, told: saveFirst() });
const onTheSavedPresetsPage = () => find("[data-voice-preset-delete]") !== null && document.body.textContent!.includes(own[0]!.name!);
const HELD = { name: "On this computer with Nova-3", told: "Save or discard first" };
afterEach(async () => { act(() => root.unmount()); await settle(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("a built-in preset that was changed", () => {
  it("is not saved until the person saves it under the name it suggests, or discards it", async () => {
    await openVoiceSettings();
    await openPreset("computer");
    expect(unsaved()).toBeNull();
    await pick("hears", "deepgram");
    expect(nameField()!.value).toBe("On this computer with Nova-3");
    expect(unsaved()!.textContent).toContain("Not saved");
    expect(unsaved()!.textContent).toContain("Made from On this computer");
    expect(valueOf("hears")).toBe("Nova-3");
    expect(added).toEqual([]);

    await press(find("[data-voice-draft-discard]"));
    expect(unsaved()).toBeNull();
    expect(valueOf("hears")).toBe("Moonshine");
    expect(added).toEqual([]);
  });

  it("keeps the person on the page when they press Back, and tells them to save or discard first", async () => {
    await changeOnThisComputer();
    expect(saveFirst()).toBeUndefined();
    await press(find("[data-settings-back]"));
    expect(heldOnThePage()).toEqual(HELD);

    await press(find("[data-voice-draft-discard]"));
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="computer"]')).not.toBeNull();
  });

  it("keeps the person on the page when they pick another settings page", async () => {
    await changeOnThisComputer();
    await press(find('[data-settings-page="general"]'));
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("keeps Settings open on the page when they press Close", async () => {
    await changeOnThisComputer();
    await press(find(".settings-close"));
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("keeps Settings open on the page when they click outside it", async () => {
    await changeOnThisComputer();
    await act(async () => { find(".settings-backdrop")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    await settle();
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("keeps Settings open on the page when they press Escape", async () => {
    await changeOnThisComputer();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await settle();
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("keeps the person on the page when a link asks for another settings page, and does not jump there after Discard", async () => {
    await changeOnThisComputer();
    await act(async () => { dispatch({ type: "toggleAppSettings", open: true, section: "engines" }); });
    await settle();
    expect(heldOnThePage()).toEqual(HELD);
    await press(find("[data-voice-draft-discard]"));
    expect(valueOf("hears")).toBe("Moonshine");
  });

  it.each([
    ["a notification's chat is opened", { type: "revealThread", threadId: "thread-1" }],
    ["a chat link closes Settings", { type: "toggleAppSettings", open: false }],
    ["a new bot is started", { type: "newBot" }],
    ["the apps page is opened", { type: "togglePlugins", open: true }],
  ] as const)("keeps Settings open on the page when %s", async (_way, action) => {
    await changeOnThisComputer();
    await act(async () => { dispatch(action as Action); });
    await settle();
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("says it again when the person tries to leave a second time", async () => {
    await changeOnThisComputer();
    await press(find("[data-settings-back]"));
    const first = find("[data-voice-save-first]");
    await press(find("[data-settings-back]"));
    expect(find("[data-voice-save-first]")).not.toBe(first);
    expect(heldOnThePage()).toEqual(HELD);
  });

  it("follows the parts with the name it suggests until the person types one, and is no change at all once the parts are back as they were", async () => {
    await changeOnThisComputer();
    await pick("speaks", "deepgram");
    expect(nameField()!.value).toBe("On this computer with Nova-3");
    await pick("hears", "local/moonshine");
    expect(nameField()!.value).toBe("On this computer with Aura-2");
    await type(nameField()!, "Mine");
    await pick("hears", "deepgram");
    expect(nameField()!.value).toBe("Mine");
    await pick("hears", "local/moonshine");
    await pick("speaks", "local/kokoro");
    expect(unsaved()).toBeNull();
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="computer"]')).not.toBeNull();
  });

  it("keeps the change and says why when the server refuses to save it, until the person changes something", async () => {
    refusesToSaveWith = "There is no model nova-3 for that part.";
    await changeOnThisComputer();
    await press(find("[data-voice-draft-save]"));
    expect(unsaved()!.textContent).toContain(refusesToSaveWith);
    expect(nameField()!.value).toBe("On this computer with Nova-3");
    await pick("speaks", "deepgram");
    expect(unsaved()!.textContent).not.toContain(refusesToSaveWith);
  });

  it("takes no other part and no second Save while a save is on its way", async () => {
    holdsTheSave = true;
    await changeOnThisComputer();
    await press(find("[data-voice-draft-save]"));
    await press(find("[data-voice-draft-save]"));
    expect(find('[data-voice-part="speaks"]')!.closest("[inert]")).not.toBeNull();
    await act(async () => letTheSaveThrough!());
    await settle();
    expect(added).toHaveLength(1);
  });

  it("does not ask to save or discard it when a key it lacks is added on its page", async () => {
    await changeOnThisComputer();
    await pick("hears", "elevenlabs");
    await press(find('[data-voice-part-add-key="elevenlabs"]'));
    await type(find<HTMLInputElement>('[data-voice-key="elevenlabs"] input')!, "stand-in-key-not-real");
    const arrived = new Promise<void>((resolve) => { theKeyArrived = resolve; });
    await press(find("[data-voice-key-save]"));
    await act(async () => arrived);
    await settle();
    expect(find("[data-voice-key-saved]")).not.toBeNull();
    expect(nameField()!.value).toBe("On this computer with Scribe");
    expect(saveFirst()).toBeUndefined();
  });

  it("saves a mix whose voice is still downloading, and shows what is left on its row", async () => {
    await changeOnThisComputer();
    await pick("speaks", "local/piper");
    expect(find('[data-voice-part="speaks"]')!.textContent).toContain("40 MB");
    await press(find("[data-voice-draft-save]"));
    expect(added).toEqual([{ name: "On this computer with Nova-3", parts: { hears: { from: "deepgram", model: "nova-3" }, thinks: { by: "tako" }, speaks: { from: "local", model: "piper" } } }]);
  });

  it("lets every way out through again once the change is discarded", async () => {
    await changeOnThisComputer();
    await press(find("[data-voice-draft-discard]"));
    await press(find(".settings-close"));
    expect(find('[role="dialog"]')).toBeNull();
  });

  it("lands on the saved preset's page and makes it the one calls use when the built-in one it came from was in use", async () => {
    inUse = "computer";
    await changeOnThisComputer();
    await pick("speaks", "deepgram");
    await press(find("[data-voice-draft-save]"));
    expect(inUse).toBe("own-1");
    expect(onTheSavedPresetsPage()).toBe(true);
    expect(find('[data-voice-use="calls"]')!.textContent).toContain("In use");
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="own-1"]')!.textContent).toContain("In use");
  });

  it("leaves what calls use alone when the built-in one it came from was not in use", async () => {
    inUse = "deepgram";
    await changeOnThisComputer();
    await pick("speaks", "deepgram");
    await press(find("[data-voice-draft-save]"));
    expect(inUse).toBe("deepgram");
    expect(onTheSavedPresetsPage()).toBe(true);
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="own-1"]')!.textContent).not.toContain("In use");
  });

  it("hands the calls to a saved preset that still speaks on this computer, like any other", async () => {
    inUse = "computer";
    await changeOnThisComputer();
    await press(find("[data-voice-draft-save]"));
    expect(inUse).toBe("own-1");
    expect(onTheSavedPresetsPage()).toBe(true);
    expect(find('[data-voice-part="speaks"]')!.textContent).not.toContain("can't speak");
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="own-1"]')!.textContent).toContain("On this computer with Nova-3");
    expect(find('[data-voice-preset="own-1"]')!.textContent).toContain("In use");
  });

  it("says on the saved preset's page why calls did not take it, and leaves calls where they were", async () => {
    inUse = "computer";
    refusesCallsWith = "That model took too long to answer. Try again, or pick another one.";
    await changeOnThisComputer();
    await pick("speaks", "deepgram");
    await press(find("[data-voice-draft-save]"));
    expect(inUse).toBe("computer");
    expect(onTheSavedPresetsPage()).toBe(true);
    expect(find('[data-settings-block="voice-use-calls"]')!.textContent).toContain(refusesCallsWith);
  });

  it("says the same in the list and on the page of a preset picked for calls in which nothing thinks yet", async () => {
    inUse = "computer";
    onThisComputerNeeds = [{ kind: "engine", why: "nothing-picked" }];
    await openVoiceSettings();
    const row = find('[data-voice-preset="computer"]')!.textContent;
    expect(row).toContain("Moonshine hears, nothing thinks yet, Kokoro speaks");
    expect(row).toContain("Pick a model to think with.");
    expect(row).not.toContain("In use");
    await openPreset("computer");
    const calls = find('[data-voice-use="calls"]')!.textContent;
    expect(calls).toContain("Stop using");
    expect(calls).not.toContain("In use");
  });

  it("opens a new preset of the person's own as an unsaved one with the parts of On this computer, and drops it on Discard", async () => {
    await openVoiceSettings();
    expect(find('[data-settings-block="voice-presets-own"]')!.textContent).toContain("New preset");
    await press(find("[data-voice-new-preset]"));
    expect(nameField()!.value).toBe("New preset");
    expect(unsaved()!.textContent).toContain("Not saved");
    expect([valueOf("hears"), valueOf("speaks")]).toEqual(["Moonshine", "Kokoro"]);
    await press(find("[data-settings-back]"));
    expect(saveFirst()).toBe("Save or discard first");
    await press(find("[data-voice-draft-discard]"));
    expect(find("[data-voice-new-preset]")).not.toBeNull();
    expect(added).toEqual([]);
  });

  it("saves the mix as the person's own preset under the name they typed, and shows it in their list", async () => {
    await changeOnThisComputer();
    await type(nameField()!, "  ");
    expect(find<HTMLButtonElement>("[data-voice-draft-save]")!.disabled).toBe(true);
    await type(nameField()!, "Fast ears");
    await press(find("[data-voice-draft-save]"));
    expect(added).toEqual([{ name: "Fast ears", parts: { hears: { from: "deepgram", model: "nova-3" }, thinks: { by: "tako" }, speaks: { from: "local" } } }]);
    expect(unsaved()).toBeNull();
    await press(find("[data-settings-back]"));
    expect(find('[data-voice-preset="own-1"]')!.textContent).toContain("Fast ears");
  });

  it("turns a service's own thinking model into the person's Tako model, and says what it was", async () => {
    await openVoiceSettings();
    await openPreset("deepgram");
    await pick("speaks", "local/kokoro");
    const thinks = find('[data-voice-part="thinks"]')!.textContent;
    expect(thinks).toContain("Changed");
    expect(thinks).toContain("Was GPT-5.4 mini, which only runs inside Deepgram.");
    expect(nameField()!.value).toBe("Deepgram with Kokoro");
  });
});
