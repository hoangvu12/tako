// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { standInDictation, type StandInDictation } from "@/lib/dictation/stand-in";
import { restoreComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  return { dispatch: vi.fn(), busy: false, service: "deepgram" as string | null };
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

describe("dictation in a computer's message box", () => {
  let root: Root;
  let container: HTMLDivElement;
  let dictation: StandInDictation;

  const input = () => container.querySelector("textarea")!;
  const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const click = (label: string) => flushSync(() => button(label)!.click());
  const take = () => dictation.take()!;
  const faint = () => container.querySelector("[data-dictation-loose]")?.textContent ?? null;
  const trouble = () => container.querySelector('[role="alert"]');
  const sent = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "send");
  const mount = (draft = "") => {
    restoreComposerDraft(draftId, { text: draft, attachments: [] });
    flushSync(() => root.render(createElement(Composer, { bot: { ...bot, busy: fixture.busy } })));
  };
  const listen = () => {
    click(t("dictation.hint"));
    flushSync(() => take().microphoneLive());
  };
  const hear = (settled: string, loose = "") => flushSync(() => take().words(settled, loose));

  beforeEach(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    fixture.busy = false;
    fixture.service = "deepgram";
    dictation = standInDictation();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    flushSync(() => root.unmount());
    container.remove();
    dictation.remove();
    restoreComposerDraft(draftId, { text: "", attachments: [] });
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("writes the words into the box while they come, the newest marked as not settled, and sends nothing by itself", () => {
    mount();
    listen();
    expect(input().placeholder).toBe(t("dictation.listening"));
    expect(button(t("composer.send.message"))?.disabled).toBe(true);
    hear("Can you look into", "why the build");
    expect(input().value).toBe("Can you look into why the build");
    expect(faint()).toBe("why the build");
    click(t("dictation.stop"));
    expect(take().lastAsked()).toBe("finish");
    expect(button(t("composer.voice.transcribing"))).not.toBeNull();
    flushSync(() => take().done("Can you look into why the build was slow?"));
    expect(input().value).toBe("Can you look into why the build was slow?");
    expect(faint()).toBeNull();
    expect(button(t("dictation.hint"))).not.toBeNull();
    expect(sent()).toEqual([]);
  });

  it("puts the words in place of what was selected, and Esc brings back exactly what was there", () => {
    mount("typed first and last");
    input().setSelectionRange(12, 15);
    listen();
    hear("then said this");
    expect(input().value).toBe("typed first then said this last");
    flushSync(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(take().lastAsked()).toBe("cancel");
    expect(input().value).toBe("typed first and last");
    expect(button(t("dictation.hint"))).not.toBeNull();
  });

  it("brings back what was selected when the language turns out to be missing, before and after wrong words came", () => {
    mount("at nine today");
    for (const wrong of ["", "goy show"]) {
      input().setSelectionRange(3, 7);
      listen();
      if (wrong) hear("", wrong);
      flushSync(() => take().failed("nothing-set-up", { missingLanguage: "vi" }));
      expect(input().value).toBe("at nine today");
      expect(trouble()?.textContent).toContain(t("voice.local.languageMissing", { language: "Vietnamese" }));
    }
  });

  it("takes only the wrong words out when the person typed in between and the language turns out to be missing", () => {
    mount();
    listen();
    hear("goy show");
    flushSync(() => restoreComposerDraft(draftId, { text: "typed by hand", attachments: [] }));
    hear("goy show", "toy look");
    expect(input().value).toBe("typed by hand toy look");
    flushSync(() => take().failed("nothing-set-up", { missingLanguage: "vi" }));
    expect(input().value).toBe("typed by hand");
  });

  it("keeps what the person types while it listens and adds the later words after it", () => {
    mount();
    listen();
    hear("first words");
    flushSync(() => restoreComposerDraft(draftId, { text: "first words, typed", attachments: [] }));
    hear("first words", "and more");
    expect(input().value).toBe("first words, typed and more");
  });

  it("on Send while it listens stops, waits for the last words and sends them as the follow-up Enter gives while the bot works", () => {
    fixture.busy = true;
    mount();
    listen();
    hear("also check", "the footer");
    flushSync(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(take().lastAsked()).toBe("finish");
    expect(sent()).toEqual([]);
    flushSync(() => take().done("Also check the footer."));
    expect(sent()).toEqual([expect.objectContaining({ text: "Also check the footer.", followUp: "steer" })]);
    expect(input().value).toBe("");
  });

  it("shows every word settled once it stops listening, and keeps them when the last ones do not come within the wait", () => {
    vi.useFakeTimers();
    mount();
    listen();
    hear("these came", "these too");
    vi.advanceTimersByTime(1_000);
    click(t("dictation.stop"));
    expect(faint()).toBeNull();
    expect(input().value).toBe("these came these too");
    flushSync(() => vi.advanceTimersByTime(8_000));
    expect(take().lastAsked()).toBe("cancel");
    expect(input().value).toBe("these came these too");
    expect(button(t("dictation.hint"))).not.toBeNull();
  });

  it("waits on after stop for as long as words still come", () => {
    vi.useFakeTimers();
    mount();
    listen();
    hear("goy show toy");
    vi.advanceTimersByTime(1_000);
    click(t("dictation.stop"));
    for (const soFar of ["Gọi", "Gọi cho", "Gọi cho tôi"]) {
      flushSync(() => vi.advanceTimersByTime(6_000));
      hear("", soFar);
    }
    expect(take().lastAsked()).toBe("finish");
    flushSync(() => take().done("Gọi cho tôi lúc chín giờ."));
    expect(input().value).toBe("Gọi cho tôi lúc chín giờ.");
  });

  it("takes a stop right after the start, with nothing heard, as a slip", () => {
    mount("typed");
    listen();
    click(t("dictation.stop"));
    expect(take().lastAsked()).toBe("cancel");
    expect(input().value).toBe("typed");
  });

  it("says in one line in the box why it could not go on, and keeps what was typed", () => {
    mount("typed before");
    listen();
    flushSync(() => take().failed("network"));
    expect(trouble()?.textContent).toBe(t("voice.key.unreachable", { service: "Deepgram" }));
    expect(input().value).toBe("typed before");
    expect(button(t("dictation.hint"))).not.toBeNull();
  });

  it("with no voice service set up says so, with the way to Voice settings, and opens no take", () => {
    fixture.service = null;
    mount();
    click(t("dictation.hint"));
    expect(dictation.take()).toBeNull();
    expect(trouble()?.textContent).toContain(t("dictation.needsVoice"));
    flushSync(() => trouble()!.querySelector("button")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true, section: "voice" }));
    expect(trouble()).toBeNull();
  });
});
