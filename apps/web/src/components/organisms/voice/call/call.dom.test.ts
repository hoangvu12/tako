// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import type { Bot } from "@/state/store";
import type { LiveCallState } from "../../../../../../../packages/shared/wire";

const { CallElsewhere, CallInName, CallOnMessageBox, OnCallMark } = await import("./places");
const { PhoneCallOnHome } = await import("@/mobile/call/PhoneCall");
const { BoxCallButton } = await import("@/components/organisms/composer/BoxCallButton");
const { OnBotDevice } = await import("@/components/organisms/app-frame/OnBotDevice");
const { useOnCall } = await import("@/lib/call");
const { currentLink } = await import("@/lib/call/link");
const { openStandInCall } = await import("@/lib/call/stand-in");
const { consumeVoiceServiceTarget, useVoiceServiceTarget } = await import("@/lib/open-settings");
const { BotEditorStore, initialState } = await import("@/state/store");
const { emptyRightSide, reduceRightSide } = await import("@/state/right-side");

const bot = (id: string, name: string): Bot => ({
  id, threadId: `thread-${id}`, name, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "m" },
});
const ada = bot("ada", "Ada"), bea = bot("bea", "Bea");
const CALL: LiveCallState = { callId: "c1", botId: "ada", threadId: "thread-ada", client: "web", service: "deepgram", startedAt: 1, status: "live" };
const SAID = [{ id: "1", who: "person", text: "What is on today?", final: true }, { id: "2", who: "bot", text: "Two meetings.", final: false }] as const;

let root: Root;
let host: HTMLDivElement;
let asked: Array<{ path: string; method: string; body: unknown }>;
let answers: Record<string, () => Response | Promise<Response>>;
const dispatch = vi.fn();
function servicePageAskedFor(): string | null {
  let service: string | null = null;
  const probe = document.createElement("div"), reading = createRoot(probe);
  flushSync(() => reading.render(createElement(function Reads() { service = useVoiceServiceTarget(); return null; })));
  flushSync(() => reading.unmount());
  consumeVoiceServiceTarget();
  return service;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sent = (path: string) => asked.filter((request) => request.path === path && request.method === "POST").map(({ body }) => body);
const text = () => host.textContent ?? "";
const named = (label: string, within: ParentNode = host) => [...within.querySelectorAll("button")].find((each) => !each.closest("[inert]") && (each.getAttribute("aria-label") ?? each.textContent?.trim()) === label);
const press = (label: string, within?: ParentNode) => {
  const found = named(label, within);
  if (!found) throw new Error(`no "${label}" button in: ${text()}`);
  flushSync(() => found.click());
};
const said = () => host.querySelector("[role=status]")!;

function CallButtonOfTheMessageBox({ bot }: { bot: Bot }) {
  return createElement(BoxCallButton, { bot, isPhoneLayout: false, onCall: useOnCall() === bot.id });
}

const storeOf = (open: Bot, liveCall: LiveCallState | null = null, sideOpen = false) => ({ state: { ...initialState, bots: [ada, bea], selectedId: open.id, liveCall, rightSide: sideOpen ? reduceRightSide(emptyRightSide, { type: "showSide" }, open.id) : emptyRightSide }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} });

function chat(open: Bot, { liveCall = null as LiveCallState | null, sideOpen = false } = {}) {
  const children: ReactNode = [
    createElement(CallInName, { key: "name", bot: open, children: createElement("button", { "data-chathead-pill": "" }, open.name) }),
    createElement(CallElsewhere, { key: "elsewhere", bot: open }),
    createElement(CallOnMessageBox, { key: "box", bot: open, messages: [] }),
    createElement(CallButtonOfTheMessageBox, { key: "call", bot: open }),
  ];
  flushSync(() => root.render(createElement(BotEditorStore, { value: storeOf(open, liveCall, sideOpen), children: createElement(OnBotDevice, { of: open, children }) })));
}

const sidebarRow = () => flushSync(() => root.render(createElement(OnCallMark, { size: "row", bot: ada, words: "On a call" })));
const phoneHome = () => flushSync(() => root.render(createElement(BotEditorStore, { value: storeOf(ada), children: createElement(PhoneCallOnHome, { top: "0", onOpenChat: dispatch }) })));

beforeEach(() => {
  forgetAnswers();
  asked = [];
  answers = { "/api/voice/local": () => json({ available: false, size: 0, model: { phase: "missing" }, models: [], program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "" }) };
  dispatch.mockClear();
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    asked.push({ path, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return await answers[path]?.() ?? json({});
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => { currentLink()?.hangUp(); });
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const codexLacks = (lacks: "sign-in" | "setup") => ({ kind: "engine", why: "ai-not-ready", notReady: { instanceId: "codex", engine: "codex", lacks } });

describe("a call that cannot go on", () => {
  it.each([
    ["nothing-set-up", undefined, "Open Voice settings"],
    ["key", "deepgram", "Check the key"],
    ["allowance", "deepgram", "Pick another service"],
    ["service", "deepgram", "Try again"],
    ["busy", undefined, "Try again"],
  ] as const)("says why and offers one thing to do: %s", async (trouble, service, remedy) => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble, service }, 409);
    chat(ada);
    press("Call Ada");
    expect(sent("/api/voice/call/start")).toEqual([{ botId: "ada", threadId: "thread-ada", client: "web" }]);
    await vi.waitFor(() => expect(named(remedy)).toBeDefined());
    expect(text()).not.toMatch(/[{}]/);
    if (service) expect(text()).toContain("Deepgram");
    press(remedy);
    if (remedy === "Try again") await vi.waitFor(() => expect(sent("/api/voice/call/start")).toHaveLength(2));
    else expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true }));
  });

  it.each([
    ["gone", 404, {}, "This chat with Ada doesn't exist any more.", false],
    ["bot-away", 503, { device: "Workshop PC" }, "Ada lives on Workshop PC, which can't be reached right now.", true],
    ["key-away", 503, {}, "Home has the voice service's key and can't be reached.", true],
    ["home-away", 503, {}, "Home can't be reached, so Tako can't tell where Ada lives.", true],
    ["not-ready", 503, {}, "Tako can't take calls right now. Try again in a moment.", true],
    ["signed-out", 401, {}, "This device was signed out of Tako.", false],
    ["app-failed", 400, {}, "Something went wrong in Tako. The call didn't start.", false],
    [undefined, 503, {}, "Tako can't take calls right now. Try again in a moment.", true],
    [undefined, 502, {}, "Tako can't take calls right now. Try again in a moment.", true],
    [undefined, 504, {}, "Tako can't take calls right now. Try again in a moment.", true],
    [undefined, 409, { code: "moved" }, "Ada is moving to another computer. Try again in a moment.", true],
    [undefined, 500, {}, "Something went wrong in Tako. The call didn't start.", false],
  ] as const)("names the real reason and offers to try again only where that can help: %s", async (trouble, status, details, says, canTryAgain) => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble, ...details }, status);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(text()).toContain(says));
    expect(text()).not.toContain("voice service had a problem");
    expect(named("Try again") !== undefined).toBe(canTryAgain);
    expect(named("Close")).toBeDefined();
  });

  it("says it is the chat that runs on the computer that can't be reached, when the bot lives on another one", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "bot-away", device: "Workshop PC" }, 503);
    chat({ ...ada, tasks: [{ threadId: "thread-ada", title: "Sums", createdAt: 1, hostedOn: "workshop" }] });
    press("Call Ada");
    await vi.waitFor(() => expect(text()).toContain("This chat with Ada runs on Workshop PC, which can't be reached right now."));
    expect(named("Try again")).toBeDefined();
  });

  it("leads to the AI apps of the computer the bot lives on, or the chat runs on, when no AI there can answer", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "nothing-set-up", need: { kind: "engine", why: "none-signed-in" }, device: "Workshop PC" }, 409);
    const workshop = { id: "workshop", name: "Workshop PC" };
    answers["/api/devices"] = () => json({ devices: [] });
    for (const elsewhere of [{ ...ada, device: workshop }, { ...ada, tasks: [{ threadId: "thread-ada", title: "Sums", createdAt: 1, hostedOn: "workshop" }] }]) {
      dispatch.mockClear();
      chat(elsewhere);
      press("Call Ada");
      await vi.waitFor(() => expect(said().textContent).toContain("No AI on Workshop PC can answer the call."));
      press("Sign in");
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "engines", device: workshop }));
    }
  });

  it("leads from a refused key to Voice settings on the phone, which has no page of keys", async () => {
    document.documentElement.dataset.mobileApp = "android";
    try {
      answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "key", service: "deepgram" }, 409);
      chat(ada);
      press("Call Ada");
      await vi.waitFor(() => expect(named("Check the key")).toBeDefined());
      press("Check the key");
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("names the service and the language when the service holds no call in the chosen language, and leads to where both are chosen", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "service", service: "deepgram", language: "ar-EG" }, 409);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Open Voice settings")).toBeDefined());
    expect(said().textContent).toContain("Deepgram can't speak Arabic (Egypt).");
    expect(named("Try again")).toBeUndefined();
    press("Open Voice settings");
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
  });

  it("leads to the bot's own language when that is the one the service cannot speak", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "service", service: "deepgram", language: "ar-EG" }, 409);
    chat({ ...ada, voiceLanguage: "ar-EG" });
    press("Call Ada");
    await vi.waitFor(() => expect(named("Change the language")).toBeDefined());
    expect(said().textContent).toContain("Deepgram can't speak Arabic (Egypt).");
    expect(named("Open Voice settings")).toBeUndefined();
    press("Change the language");
    expect(dispatch).toHaveBeenCalledWith({ type: "toggleSettings", open: true, section: "voice", botId: "ada" });
    expect(currentLink()).toBeNull();
  });

  it("says the voice on this computer hears English only when the refused language comes without a service", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "service", language: "es-ES" }, 502);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Open Voice settings")).toBeDefined());
    expect(said().textContent).toContain("The voice on this computer hears English only.");
    expect(named("Try again")).toBeUndefined();
  });

  it("names the service and the model when the service would not start with the chosen model, and leads to where the model is chosen", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "service", service: "deepgram", refusedModel: { service: "deepgram", use: "answering", id: "gpt-4o-mini", name: "GPT-4o Mini" } }, 502);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Change the model")).toBeDefined());
    expect(said().textContent).toContain("Deepgram wouldn't start with GPT-4o Mini.");
    expect(named("Try again")).toBeUndefined();
    press("Change the model");
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
    expect(servicePageAskedFor()).toBe("deepgram");
  });

  it.each([
    [{ trouble: "nothing-set-up", need: { kind: "key", service: "elevenlabs" } }, "ElevenLabs needs a key.", "Add key", { section: "voice" }],
    [{ trouble: "nothing-set-up", need: { kind: "key", service: "groq" } }, "Groq needs a key.", "Add key", { section: "voice" }],
    [{ trouble: "nothing-set-up", need: { kind: "cannot-run", model: "moonshine" }, device: "Workshop PC" }, "The voice can't run on Workshop PC.", "Open Voice settings", { section: "voice" }],
    [{ trouble: "service", service: "elevenlabs", need: { kind: "engine", why: "none-signed-in" } }, "No AI is signed in to answer the call.", "Sign in", {}],
    [{ trouble: "service", service: "elevenlabs", need: { kind: "engine", why: "model-gone" } }, "Pick a model to think with.", "Open Voice settings", { section: "voice" }],
    [{ trouble: "service", service: "elevenlabs", need: { kind: "engine", why: "none-signed-in" }, device: "Workshop PC" }, "No AI on Workshop PC can answer the call.", "Sign in", { section: "engines" }],
    [{ trouble: "service", need: codexLacks("sign-in"), device: "Workshop PC" }, "Codex isn't signed in on Workshop PC.", "Sign in", { section: "engines" }],
    [{ trouble: "service", need: codexLacks("setup"), device: "Workshop PC" }, "Codex isn't set up on Workshop PC.", "Set up", { section: "engines" }],
    [{ trouble: "service", need: codexLacks("sign-in") }, "Codex isn't signed in.", "Sign in", {}],
    [{ trouble: "service", need: codexLacks("setup") }, "Codex isn't set up.", "Set up", {}],
    [{ trouble: "nothing-set-up", need: { kind: "engine", why: "model-gone" }, device: "Workshop PC" }, "Pick a model to think with.", "Open Voice settings", { section: "voice" }],
    [{ trouble: "key", service: "elevenlabs", failedService: "groq" }, "Groq stopped accepting your key.", "Check the key", {}],
    [{ trouble: "key-away", need: { kind: "key", service: "groq" } }, "Home has the voice service's key and can't be reached.", "Try again", null],
    [{ trouble: "service", service: "elevenlabs", failedThinker: { said: "Codex kept tools of its own on." } }, "Codex kept tools of its own on.", "Try again", null],
    [{ trouble: "service", service: "elevenlabs", failedThinker: { why: "signed-out" } }, "The AI that answers the call isn't signed in.", "Sign in", {}],
    [{ trouble: "service", service: "elevenlabs", failedThinker: { why: "used-up" } }, "The AI that answers the call has reached its limit.", "Open Voice settings", { section: "voice" }],
    [{ trouble: "service", service: "elevenlabs", failedThinker: {} }, "The AI that answers the call had a problem. Try the call again.", "Try again", null],
  ])("names the part of a mixed call that is missing or failed: %j", async (refusal, says, remedy, opens) => {
    answers["/api/voice/call/start"] = () => json({ error: "no", ...refusal }, 409);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(said().textContent).toContain(says));
    expect(named(remedy)).toBeDefined();
    if (!opens) return;
    press(remedy);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, ...opens }));
  });

  function voiceOnWorkshopPc(first: object) {
    let voice = { device: "Workshop PC", phase: "missing", received: 0, bytes: 190_000_000, ...first };
    const methods: string[] = [];
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "nothing-set-up", need: { kind: "download", model: "kokoro", bytes: 106_000_000 }, device: "Workshop PC" }, 409);
    answers["/api/threads/thread-ada/call-voice"] = () => {
      const { method } = asked.at(-1)!;
      methods.push(method);
      if (method === "POST") voice = { ...voice, phase: "downloading", received: 40_000_000 };
      if (method === "DELETE") voice = { ...voice, phase: "missing", received: 0 };
      return json(voice);
    };
    return { methods, becomes: (next: object) => { voice = { ...voice, ...next }; } };
  }

  it("downloads the voice to the bot's computer only when asked, shows how far it is, and calls again once it is there", async () => {
    const there = voiceOnWorkshopPc({});
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(said().textContent).toContain("The voice isn't on Workshop PC yet.190 MB to download"));
    expect(there.methods).not.toContain("POST");
    press("Download");
    await vi.waitFor(() => expect(said().textContent).toContain("Downloading the voice to Workshop PC40 of 190 MB"));
    press("Cancel");
    await vi.waitFor(() => expect(named("Download")).toBeDefined());
    press("Download");
    await vi.waitFor(() => expect(named("Cancel")).toBeDefined());
    there.becomes({ phase: "ready", received: 190_000_000 });
    await vi.waitFor(() => expect(said().textContent).toContain("The voice is on Workshop PC now."), { timeout: 5_000 });
    const calls = sent("/api/voice/call/start").length;
    press("Call Ada", said());
    await vi.waitFor(() => expect(sent("/api/voice/call/start")).toHaveLength(calls + 1));
  });

  it("offers no Download for a voice the bot's computer cannot run", async () => {
    voiceOnWorkshopPc({ phase: "cannot-run" });
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(said().textContent).toContain("The voice can't run on Workshop PC."));
    expect(named("Download")).toBeUndefined();
  });

  it("asks only for what is still missing when a part of the voice is there already", async () => {
    voiceOnWorkshopPc({ received: 158_000_000 });
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(said().textContent).toContain("32 MB to download"));
    expect(named("Download")).toBeDefined();
  });

  it("carries a stopped download on, and says so when that computer had no internet", async () => {
    voiceOnWorkshopPc({ phase: "failed", received: 40_000_000, offline: true });
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(said().textContent).toContain("No internet connection. The download stopped at 40 of 190 MB."));
    press("Try again");
    await vi.waitFor(() => expect(named("Cancel")).toBeDefined());
  });

  it("tells the phone app where to download the voice and how far it is, with no button to start or stop it", async () => {
    document.documentElement.dataset.mobileApp = "1";
    try {
      const there = voiceOnWorkshopPc({});
      chat(ada);
      press("Call Ada");
      await vi.waitFor(() => expect(said().textContent).toContain("The voice isn't on Workshop PC yet. Download it in Tako there.190 MB to download"));
      expect(named("Download")).toBeUndefined();
      there.becomes({ phase: "downloading", received: 40_000_000 });
      await vi.waitFor(() => expect(said().textContent).toContain("40 of 190 MB"), { timeout: 5_000 });
      expect(named("Cancel")).toBeUndefined();
      expect(named("Close")).toBeDefined();
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it.each([["another chat", () => chat(bea)], ["the phone's home screen", phoneHome]])("offers no way back to it from %s once it is over, only while it is on hold", (_where, look) => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    look();
    flushSync(() => call.show({ callId: "c1", phase: "trouble", trouble: "network", startedAt: Date.now() }));
    expect(named("Back to the call with Ada")).toBeDefined();
    flushSync(() => call.show({ trouble: "service" }));
    expect(named("Back to the call with Ada")).toBeUndefined();
    flushSync(() => call.show({ callId: undefined, trouble: "network" }));
    expect(named("Back to the call with Ada")).toBeUndefined();
  });

  it("closes by its own button and frees the line", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "nothing-set-up" }, 409);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Close")).toBeDefined());
    press("Close");
    expect(currentLink()).toBeNull();
    await vi.waitFor(() => expect(text()).not.toContain("No voice service set up yet."));
  });

  it("says the computer cannot be reached when the start gets no answer, and the call button tries once more", async () => {
    answers["/api/voice/call/start"] = () => Promise.reject(new TypeError("Failed to fetch"));
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Try again")).toBeDefined());
    expect(currentLink()?.view().trouble).toBe("network");
    press("Call Ada");
    await vi.waitFor(() => expect(sent("/api/voice/call/start")).toHaveLength(2));
  });

  it("says a call that never began did not start, and leaves it alone when the network comes back until the person tries again", async () => {
    answers["/api/voice/call/start"] = () => Promise.reject(new TypeError("Failed to fetch"));
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(named("Try again")).toBeDefined());
    expect(text()).toContain("No internet connection. The call didn't start.");
    window.dispatchEvent(new Event("online"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent("/api/voice/call/start")).toHaveLength(1);
    press("Try again");
    await vi.waitFor(() => expect(sent("/api/voice/call/start")).toHaveLength(2));
  });

  it("names the voice service, not this computer's internet, when the computer answers that it can't reach that service", async () => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble: "network", service: "elevenlabs", failedService: "deepgram" }, 502);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(text()).toContain("Can't reach Deepgram. The call didn't start."));
    expect(named("Try again")).toBeDefined();
  });

  it("frees the line when this page has no microphone to give the call", async () => {
    answers["/api/voice/call/start"] = () => json({ call: { ...CALL, status: "connecting" }, sound: { kind: "relay", outputRate: 24_000 } }, 201);
    chat(ada);
    press("Call Ada");
    await vi.waitFor(() => expect(currentLink()?.view().trouble).toBe("mic-refused"));
    expect(sent("/api/voice/call/end")).toEqual([{ callId: "c1" }]);
  });
});

describe("a running call", () => {
  it("takes the place of the bot's name without the call's time, shows what was said only on request, mutes, and gives the name back on hang-up", async () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat(ada);
    flushSync(() => call.show({ phase: "bot", startedAt: Date.now() - 65_000, turns: SAID }));
    expect(named("Ada")).toBeUndefined();
    expect(text()).not.toContain("1:05");
    expect(named("On a call")).toHaveProperty("disabled", true);
    expect(text()).not.toContain("Two meetings.");
    press("What was said");
    expect(text()).toContain("What is on today?Two meetings.");
    press("Mute");
    expect(call.view().muted).toBe(true);
    press("Unmute");
    expect(call.view().muted).toBe(false);
    press("Hang up");
    expect(currentLink()).toBeNull();
    expect(named("Mute")).toBeUndefined();
    await vi.waitFor(() => expect(named("Ada")).toBeDefined());
    expect(named("Call Ada")).toHaveProperty("disabled", false);
  });

  it("moves onto the message box with the call's time while a tab is open beside the chat, and the name stays", () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat(ada);
    flushSync(() => call.show({ phase: "quiet", startedAt: Date.now() - 65_000 }));
    expect(text()).not.toContain("1:05");
    chat(ada, { sideOpen: true });
    expect(text()).toContain("1:05");
    expect(named("Ada")).toBeDefined();
    expect(named("Hang up")).toBeDefined();
  });

  it("shows no time in the phone app's bar", () => {
    document.documentElement.dataset.mobileApp = "android";
    try {
      const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
      chat(ada, { sideOpen: true });
      flushSync(() => call.show({ phase: "quiet", startedAt: Date.now() - 65_000 }));
      expect(named("Hang up")).toBeDefined();
      expect(text()).not.toContain("1:05");
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("on the message box opens what was said inside the bar, keeps it open beside the call's settings and through a press elsewhere, and closes it by its own button", () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat(ada, { sideOpen: true });
    flushSync(() => call.show({ phase: "bot", startedAt: Date.now() - 65_000, turns: SAID }));
    const words = () => host.querySelector("[role=group][aria-label='What was said']")!;
    expect(words().closest("[role=region]")).toBe(named("Hang up")!.closest("[role=region]"));
    expect(words().hasAttribute("inert")).toBe(true);
    press("What was said");
    expect(words().hasAttribute("inert")).toBe(false);
    expect(words().textContent).toBe("What is on today?Two meetings.");
    press("Call settings");
    flushSync(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(words().hasAttribute("inert")).toBe(false);
    expect(named("What was said")?.getAttribute("aria-expanded")).toBe("true");
    expect(named("Call settings")?.getAttribute("aria-expanded")).toBe("false");
    press("What was said");
    expect(words().hasAttribute("inert")).toBe(true);
  });

  it("is a way back with the call's time in another bot's chat", () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat(bea);
    flushSync(() => call.show({ phase: "quiet", startedAt: Date.now() - 65_000 }));
    expect(named("Bea")).toBeDefined();
    expect(named("Mute")).toBeUndefined();
    expect(named("Back to the call with Ada")?.textContent).toBe("1:05");
    press("Back to the call with Ada");
    expect(dispatch).toHaveBeenCalledWith({ type: "revealThread", threadId: "thread-ada" });
  });

  it.each([["another chat", () => chat(bea)], ["the phone's home screen", phoneHome], ["the bot's row in the sidebar", sidebarRow]])("stands still at the time it was put on hold, in %s", (_where, look) => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" }), now = Date.now();
    look();
    flushSync(() => call.show({ callId: "c1", phase: "quiet", startedAt: now - 65_000 }));
    expect(text()).toContain("1:05");
    flushSync(() => call.show({ phase: "trouble", trouble: "network", heldAt: now - 60_000 }));
    expect(text()).toContain("0:05");
  });

  it("asks before another bot's call button ends it, and only calls the other bot on a yes", async () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat(bea);
    flushSync(() => call.show({ phase: "quiet", startedAt: Date.now() }));
    press("Call Bea");
    expect(said().textContent).toContain("End the call with Ada and call Bea?");
    expect(currentLink()).toBe(call);
    press("Close", said());
    expect(text()).not.toContain("End the call with Ada");
    expect(currentLink()).toBe(call);
    expect(sent("/api/voice/call/start")).toEqual([]);

    press("Call Bea");
    press("Call Bea", said());
    expect(currentLink()).not.toBe(call);
    expect(sent("/api/voice/call/start")).toEqual([{ botId: "bea", threadId: "thread-bea", client: "web" }]);
  });

  it("names the computer a call was made on, when that is not this one", () => {
    chat(ada, { liveCall: { ...CALL, client: "desktop", calledFrom: { id: "studio", name: "Studio PC" } } });
    expect(text()).toContain("Ada is on a live call from Studio PC");
  });

  it("says that a call made on another computer is on hold", () => {
    chat(ada, { liveCall: { ...CALL, client: "desktop", calledFrom: { id: "studio", name: "Studio PC" }, paused: true, heldAt: 1 } });
    expect(text()).toContain("The call with Ada from Studio PC is on hold");
  });

  it.each(["android", "ios"] as const)("tells the server that a call from the phone app runs on that phone: %s", async (phone) => {
    document.documentElement.dataset.mobileApp = phone;
    try {
      chat(ada);
      press("Call Ada");
      await vi.waitFor(() => expect(sent("/api/voice/call/start")).toEqual([{ botId: "ada", threadId: "thread-ada", client: phone }]));
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("names the device another call runs on and hangs it up from here", () => {
    chat(ada, { liveCall: { ...CALL, client: "desktop" } });
    expect(text()).toContain("Ada is on a live call from another window");
    press("Hang up");
    expect(sent("/api/voice/call/end")).toEqual([{ callId: "c1" }]);
  });

  it("asks which call runs when the other device's call could not be hung up", async () => {
    const goesOn = { ...CALL, client: "ios" } as LiveCallState;
    answers["/api/voice/call/end"] = () => json({ error: "no" }, 500);
    answers["/api/voice/call"] = () => json({ call: goesOn });
    chat(ada, { liveCall: goesOn });
    press("Hang up");
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "liveCallLookup", call: goesOn })));
  });
});
