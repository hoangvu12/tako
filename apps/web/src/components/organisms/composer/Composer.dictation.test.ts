// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { standInDictation, type StandInDictation } from "@/lib/dictation/stand-in";
import { restoreComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { createVoiceEvents, type VoiceBridge, type VoiceEnd } from "@/lib/voice-input/bridge";
import { registerPhoneVoice } from "@/lib/voice-input/device";
import { DEFAULT_VOICE_PREFS, setVoicePrefs, voicePrefs } from "@/lib/voice-input/prefs";
import { closeTopLayer } from "@/mobile/back-layers";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  return { dispatch: vi.fn(), service: "deepgram" as string | null };
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, config: { voice: { dictationThrough: fixture.service } }, bots: [bot], instances: [{
      instanceId: "fake", driverKind: "claude", displayName: "Fake", capabilities: {},
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/use-slash-skills", () => ({ useSlashSkills: () => ({ skills: [], failed: false, askAgain: async () => {} }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));

import { Composer } from "./Composer";

const bot: Bot = {
  id: "dictation-bot", threadId: "dictation-thread", name: "Fixture", title: "", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "fake", model: "fake" },
};
const draftId = `bot:${bot.id}:${bot.threadId}`;

function phoneRecogniser() {
  const events = createVoiceEvents();
  const asked: string[] = [];
  const bridge: VoiceBridge = {
    speechStart: async () => { asked.push("start"); },
    speechStop: async () => { asked.push("stop"); },
    speechFinish: async () => { asked.push("finish"); },
    onSpeechTranscript: events.onSpeechTranscript,
    onSpeechEnd: events.onSpeechEnd,
    onSpeechLevel: events.onSpeechLevel,
  };
  return { bridge, asked, hears: (text: string) => flushSync(() => events.transcript({ text, partial: true })), ends: (info: VoiceEnd) => flushSync(() => events.end(info)) };
}

describe("dictation in the phone app's message box", () => {
  let root: Root;
  let container: HTMLDivElement;
  let service: StandInDictation;
  let phone: ReturnType<typeof phoneRecogniser>;
  let settingsOpened: number;

  const input = () => container.querySelector("textarea")!;
  const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const named = (words: string) => [...container.querySelectorAll("button")].find((one) => one.textContent === words);
  const click = (element: HTMLElement | null | undefined) => flushSync(() => element!.click());
  const faint = () => container.querySelector("[data-dictation-loose]")?.textContent ?? null;
  const trouble = () => container.querySelector('[role="alert"]');
  const plus = () => container.querySelector("[data-composer-plus]");
  const sent = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "send");
  const mount = (draft = "") => {
    restoreComposerDraft(draftId, { text: draft, attachments: [] });
    flushSync(() => root.render(createElement(Composer, { bot })));
  };
  const listening = () => expect.poll(() => button(t("dictation.stop"))).not.toBeNull();
  const listenWithThePhone = async () => {
    click(button(t("dictation.hint")));
    await listening();
  };

  beforeEach(() => {
    document.documentElement.dataset.mobileApp = "android";
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    fixture.service = "deepgram";
    settingsOpened = 0;
    phone = phoneRecogniser();
    registerPhoneVoice({ os: "android", speech: phone.bridge, secrets: { get: async () => null, set: async () => {}, remove: async () => {} }, openSettings: async () => { settingsOpened += 1; } });
    service = standInDictation();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    service.remove();
    registerPhoneVoice(null);
    setVoicePrefs(DEFAULT_VOICE_PREFS);
    restoreComposerDraft(draftId, { text: "", attachments: [] });
    delete document.documentElement.dataset.mobileApp;
    vi.clearAllMocks();
  });

  it("before anyone chooses, listens through the home computer's service when it has one", () => {
    mount();
    click(button(t("dictation.hint")));
    expect(service.take()).not.toBeNull();
    expect(phone.asked).toEqual([]);
  });

  it("before anyone chooses, listens with the phone when the home computer has no service", async () => {
    fixture.service = null;
    mount();
    await listenWithThePhone();
    expect(service.take()).toBeNull();
    expect(phone.asked).toEqual(["start"]);
    expect(trouble()).toBeNull();
  });

  it("listens with the phone once this phone is set to, whatever the home computer has", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount();
    await listenWithThePhone();
    expect(service.take()).toBeNull();
    expect(phone.asked).toEqual(["start"]);
  });

  it("writes what the phone hears into the box, the newest words faint, and sends nothing by itself", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount();
    await listenWithThePhone();
    expect(input().placeholder).toBe(t("dictation.listening"));
    expect(button(t("composer.send.message"))?.disabled).toBe(true);
    phone.hears("can you look into");
    phone.hears("can you look into why the build");
    expect(input().value).toBe("can you look into why the build");
    expect(faint()).toBe("why the build");
    click(button(t("dictation.stop")));
    expect(phone.asked).toEqual(["start", "finish"]);
    phone.hears("Can you look into why the build was slow?");
    phone.ends({ code: 0, reason: "completed" });
    expect(input().value).toBe("Can you look into why the build was slow?");
    expect(faint()).toBeNull();
    expect(button(t("dictation.hint"))).not.toBeNull();
    expect(sent()).toEqual([]);
  });

  it("puts an X where the plus is while it listens, and the X takes this take's words out again", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount("typed first");
    expect(plus()).not.toBeNull();
    await listenWithThePhone();
    phone.hears("then said this");
    expect(input().value).toBe("typed first then said this");
    expect(plus()).toBeNull();
    click(button(t("composer.dictation.discard")));
    expect(phone.asked).toEqual(["start", "stop"]);
    expect(input().value).toBe("typed first");
    expect(plus()).not.toBeNull();
    expect(button(t("composer.dictation.discard"))).toBeNull();
  });

  it("takes the words out again on the phone's back press", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount("typed first");
    await listenWithThePhone();
    phone.hears("then said this");
    let taken = false;
    flushSync(() => { taken = closeTopLayer(); });
    expect(taken).toBe(true);
    expect(input().value).toBe("typed first");
    expect(closeTopLayer()).toBe(false);
  });

  it("with the home computer out of reach offers the phone for this once, and leaves this phone's choice as it was", async () => {
    mount("typed before");
    click(button(t("dictation.hint")));
    flushSync(() => service.take()!.failed("home-computer"));
    expect(trouble()?.textContent).toContain(t("dictation.trouble.homeComputer"));
    expect(input().value).toBe("typed before");
    click(named(t("dictation.useThisPhone")));
    await listening();
    expect(phone.asked).toEqual(["start"]);
    expect(trouble()).toBeNull();
    expect(voicePrefs().dictateThrough).toBe("service");
  });

  it("with the home computer out of reach tries the service again on Try again", () => {
    mount();
    click(button(t("dictation.hint")));
    const first = service.take();
    flushSync(() => first!.failed("home-computer"));
    click(named(t("common.tryAgain")));
    expect(service.take()).not.toBe(first);
    expect(phone.asked).toEqual([]);
    expect(trouble()).toBeNull();
  });

  it("says when the service's key is refused, with the way to Voice settings", () => {
    mount();
    click(button(t("dictation.hint")));
    flushSync(() => service.take()!.failed("refused"));
    expect(trouble()?.textContent).toContain(t("call.trouble.key", { service: "Deepgram" }));
    click(named(t("call.trouble.checkKey")));
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
  });

  it("says that the service needs a key when none was ever given, with the way to add it, and the line leaves with that step", () => {
    mount();
    click(button(t("dictation.hint")));
    flushSync(() => service.take()!.failed("no-key"));
    expect(trouble()?.textContent).toBe(`${t("voice.parts.needsKeyToHear", { service: "Deepgram" })}${t("voice.key.add")}`);
    click(named(t("voice.key.add")));
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
    expect(trouble()).toBeNull();
  });

  it("gives the focus back to the message box after a refused take, unless it has moved on to Check the key", async () => {
    const aFrame = () => new Promise((done) => requestAnimationFrame(done));
    const refusedTake = () => {
      const mic = button(t("dictation.hint"));
      mic!.focus();
      click(mic);
      flushSync(() => service.take()!.failed("refused"));
    };
    mount();
    refusedTake();
    await aFrame();
    expect(document.activeElement).toBe(input());

    refusedTake();
    const checkTheKey = named(t("call.trouble.checkKey"))!;
    checkTheKey.focus();
    await aFrame();
    expect(document.activeElement).toBe(checkTheKey);
  });

  it("says when the voice on the home computer hears English only, with the way to Voice settings", () => {
    mount();
    click(button(t("dictation.hint")));
    flushSync(() => service.take()!.failed("english-only"));
    expect(trouble()?.textContent).toContain("The voice on this computer hears English only.");
    click(named(t("call.trouble.openVoiceSettings")));
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
  });

  it("opens the phone's settings from the line that says the microphone is off", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount();
    await listenWithThePhone();
    phone.ends({ code: 1, reason: "microphone-blocked" });
    expect(trouble()?.textContent).toContain(t("call.trouble.micRefused"));
    click(named(t("settings.voice.mic.openSettings")));
    expect(settingsOpened).toBe(1);
  });

  it("says when the phone cannot listen in the chosen language, and keeps what was typed", async () => {
    setVoicePrefs({ dictateThrough: "this-device" });
    mount("typed before");
    await listenWithThePhone();
    phone.ends({ code: 2, reason: "unsupported-locale" });
    expect(trouble()?.textContent).toBe(t("composer.dictation.language"));
    expect(input().value).toBe("typed before");
    expect(button(t("dictation.hint"))).not.toBeNull();
  });
});
