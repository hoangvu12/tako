// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { currentCall } from "@/lib/call";
import { currentLink } from "@/lib/call/link";
import { restoreComposerDraft } from "@/lib/drafts";
import { botButtonTone } from "@/lib/bot-button";

const fixture = vi.hoisted(() => ({
  agentsMcp: true,
  dispatch: vi.fn(),
  liveCall: null as unknown,
}));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [bot, peer], liveCall: fixture.liveCall, instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: fixture.agentsMcp },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

import { Composer } from "./Composer";
import { SEND_HOLD_MAX_MS } from "./use-send-hold";

const bot: Bot = {
  id: "atlas", threadId: "atlas-thread", name: "Atlas", title: "", description: "",
  color: "purple", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: ENGINE, model: "fake" },
};
const peer: Bot = { ...bot, id: "juniper", threadId: "juniper-thread", name: "Juniper", color: "teal" };

let root: Root;
let container: HTMLDivElement;
const render = (props: Parameters<typeof Composer>[0]) => flushSync(() => root.render(createElement(Composer, props)));
const plus = () => container.querySelector<HTMLElement>("[data-composer-plus]")?.closest("button") ?? null;
const menu = () => document.body.querySelector<HTMLElement>("[role=menu]");
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => (element as HTMLElement).click());
};
function expectBotButton(button: HTMLElement | null, color: Bot["color"]) {
  const tone = botButtonTone(color), row = button!.closest<HTMLElement>("[data-composer-row]")!.style;
  expect(button!.dataset.buttonLook).toBe("bot");
  expect(row.getPropertyValue("--bot-button")).toBe(tone.fill);
  expect(row.getPropertyValue("--bot-button-ink")).toBe(tone.ink);
  expect(row.getPropertyValue("--bot-button-hover")).toBe(tone.hover);
  expect(row.getPropertyValue("--bot-button-pressed")).toBe(tone.pressed);
}
const sendButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
const callButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Call Atlas"]');

beforeEach(() => {
  fixture.agentsMcp = true;
  fixture.liveCall = null;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Simple composer in a bot chat", () => {
  it("starts a call with the bot from its round button, which is then off until the call ends", () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    render({ bot });
    try {
      click(callButton());
      expect(currentCall()).toBe("atlas");
      expect(container.querySelector<HTMLButtonElement>('button[aria-label="On a call"]')?.disabled).toBe(true);
      expect(container.querySelector<HTMLButtonElement>('button[aria-label="Dictate"]')?.disabled).toBe(true);
    } finally {
      flushSync(() => { currentLink()?.hangUp(); });
    }
    expect(callButton()?.disabled).toBe(false);
  });

  it("with calls off, offers no call and keeps the microphone", () => {
    vi.stubEnv("VITE_TAKO_VOICE_CALL", "0");
    try {
      render({ bot });
      expect(callButton()).toBeNull();
      expect(container.querySelector<HTMLButtonElement>('button[aria-label="Dictate"]')?.disabled).toBe(false);
    } finally {
      vi.stubEnv("VITE_TAKO_VOICE_CALL", "");
    }
  });

  it("is one pill: a round + that attaches files, the field, and one round button in the bot's tone", () => {
    render({ bot });
    expect(plus()?.getAttribute("aria-label")).toBe("Attach files");
    expect(plus()?.getAttribute("aria-haspopup")).toBeNull();
    expect(container.querySelector('button[aria-label="Attach a file"]')).toBeNull();
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
    expect(container.querySelector("[data-approval-chip]")).toBeNull();
    expect(callButton()).not.toBeNull();
  });

  it("keeps the plain placeholder while the bot works and says what Send does in the bot's terms", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "and this", attachments: [] });
    render({ bot: { ...bot, busy: true } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Atlas");
    const send = container.querySelector<HTMLButtonElement>('button[aria-label="Add this to what Atlas is doing"]')!;
    expect(send.getAttribute("title")).toBe("Add this to what Atlas is doing");
  });

  it("opens up once the message takes a second line", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "one\ntwo", attachments: [] });
    render({ bot });
    const pill = container.querySelector('[data-tour="composer"]')!;
    expect(pill.hasAttribute("data-multiline")).toBe(true);
  });

  it("attaches through the same file picker as the paperclip", () => {
    const picker = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render({ bot });
    click(plus());
    expect(picker).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
  });

  it("turns its round button into Send while there is text, in the bot's colour", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
    render({ bot });
    const send = sendButton()!;
    expectBotButton(send, "purple");
    expect(callButton()).toBeNull();
    render({ bot: { ...bot, color: "yellow" } });
    expectBotButton(sendButton(), "yellow");
  });

  it("hands focus back to the field after a click on Send, holds Send grayed until the server has it, then fades the arrow out over the call glyph", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
    render({ bot });
    const send = sendButton()!;
    send.focus();
    click(send);
    flushSync(() => frames.splice(0).forEach((frame) => frame(0)));
    expect(container.querySelector("textarea")!.value).toBe("");
    expect(document.activeElement).toBe(container.querySelector("textarea"));
    expect(sendButton()).toBe(send);
    expect(send.disabled).toBe(true);
    expect(container.querySelector("[data-composer-glyph-ghost]")).toBeNull();
    const sent = fixture.dispatch.mock.calls.map(([action]) => action).find((action) => action.type === "send")!;
    expect(sent).toMatchObject({ text: "hello", onSettled: expect.any(Function) });
    flushSync(() => sent.onSettled());
    expect(sendButton()).toBeNull();
    const ghost = container.querySelector("[data-composer-glyph-ghost]")!;
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(ghost.querySelector(".composer-glyph-out")).not.toBeNull();
  });

  it("gives the words and a working Send back when the send fails", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
    render({ bot });
    click(sendButton());
    expect(sendButton()!.disabled).toBe(true);
    const sent = fixture.dispatch.mock.calls.map(([action]) => action).find((action) => action.type === "send")!;
    flushSync(() => { sent.onError(); sent.onSettled(); });
    const field = container.querySelector("textarea")!;
    expect(field.value).toBe("hello");
    expect(sendButton()!.disabled).toBe(false);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "");
    flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
    expect(sendButton(), "nothing left to send").toBeNull();
  });

  it("lets go of a held Send on its own after a send the server never answers", () => {
    vi.useFakeTimers();
    try {
      restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
      render({ bot });
      click(sendButton());
      expect(sendButton()!.disabled).toBe(true);
      flushSync(() => { vi.advanceTimersByTime(SEND_HOLD_MAX_MS); });
      expect(sendButton()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("holds no Send for a message sent with no network: it waits in its own bubble and the field is free at once", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
      render({ bot });
      click(sendButton());
      expect(sendButton()).toBeNull();
    } finally {
      online.mockRestore();
    }
  });

  it("never shows Stop while the bot works: only voice and send, typed or not", () => {
    const busy = { ...bot, busy: true };
    render({ bot: busy });
    expect(container.querySelector("[data-composer-stop]")).toBeNull();
    expect(container.querySelector('[data-voice-mic="start"]')).not.toBeNull();

    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "and also this", attachments: [] });
    render({ bot: busy });
    expect(container.querySelector("[data-composer-stop]")).toBeNull();
    expect(container.querySelector('[data-voice-mic="start"]')).not.toBeNull();
  });

  it("shows Work until done as a quiet neutral chip with a × only while it is on, and turns it off from there", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "", attachments: [], channelMode: "goal" });
    render({ bot });
    const chip = container.querySelector<HTMLButtonElement>("[data-goal-chip]")!;
    expect(chip.textContent).toBe("Work until done");
    expect(chip.querySelector(".gi-x")).not.toBeNull();
    expect(chip.getAttribute("aria-label")).toBe("Turn off work until done");
    expect(chip.hasAttribute("aria-pressed")).toBe(false);
    click(chip);
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
  });

  it("keeps a typed /goal as plain coloured text in the field, with no chip", () => {
    render({ bot });
    const field = container.querySelector("textarea")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "/goal ship the release");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
    expect(container.querySelector("textarea")!.value).toBe("/goal ship the release");
    expect(container.querySelector(".slash-command")?.textContent).toBe("/goal");
  });
});

describe("the composer after Set me up", () => {
  it("asks for the job and shows a chip to stop it while the conversation waits, and neither once it does not", () => {
    render({ bot: { ...bot, tasks: [{ threadId: bot.threadId, title: "new thread", createdAt: 1, setupRequest: { at: 2 } }] } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Tell Atlas what you'd like help with");
    expect(container.querySelector("[data-setup-request]")?.textContent).toContain("Atlas is ready to be set up");
    expect(container.querySelector(`[aria-label="Stop setting up Atlas"]`)).not.toBeNull();
    render({ bot: { ...bot, tasks: [{ threadId: bot.threadId, title: "new thread", createdAt: 1 }] } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Atlas");
    expect(container.querySelector("[data-setup-request]")).toBeNull();
  });
});


describe("the composer", () => {
  describe("with a message longer than one line", () => {
    const type = (value: string) => {
      const field = container.querySelector("textarea")!;
      flushSync(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    const stacked = () => container.querySelector('[data-tour="composer"]')!.hasAttribute("data-multiline");
    const wrapPast20 = () => vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get")
      .mockImplementation(function (this: HTMLTextAreaElement) { return this.value.length > 20 ? 48 : 24; });

    it("measures each new message afresh, so a wrap from a narrower composer does not stick", () => {
      const wrap = wrapPast20();
      render({ bot });
      type("a".repeat(25));
      expect(stacked()).toBe(true);
      type("");
      wrap.mockImplementation(function (this: HTMLTextAreaElement) { return this.value.length > 40 ? 48 : 24; });
      type("a".repeat(30));
      expect(stacked()).toBe(false);
    });

    it("never stacks an empty field, even when its placeholder wraps", () => {
      vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(48);
      render({ bot });
      expect(stacked()).toBe(false);
    });

    it("keeps the text on its own row until the field is empty", () => {
      wrapPast20();
      render({ bot });
      type("a".repeat(25) + "\nb");
      expect(stacked()).toBe(true);
      type("short");
      expect(stacked()).toBe(true);
      type("");
      expect(stacked()).toBe(false);
    });
  });
});
