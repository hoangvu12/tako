// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MobileApp } from "./MobileApp";
import "./sheets/SettingsSheet";
import { PlatformContext, webPlatform, type MobilePlatform } from "./platform";
import type { MobileOpenTarget } from "../../../../packages/shared/mobile-link";
import { ActiveConnection } from "./connection/active";
import { rememberOpenChat } from "./open-chat-restore";
import { TranscriptShelfScope } from "@/state/transcript-scope";
import { cacheEntry, preloadSavedStart } from "@/state/transcript-cache";
import { t } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class QuietEventSource { onopen = null; onerror = null; onmessage = null; close() {} }
const line = (id: string, role: Message["role"], text: string, at: number) => ({ id, role, kind: "text", text, at }) as Message;
const botNamed = (id: string, name: string): Bot => ({ id, threadId: `${id}-thread`, name, title: "", description: "", color: "green", notifications: true, unread: false,
  modelSelection: { instanceId: "fake", model: "fake" }, messages: [], transcriptLoaded: false, tasks: [{ threadId: `${id}-thread`, title: name, createdAt: 1 }] } as unknown as Bot);
const nova = botNamed("nova", "Nova"), moss = botNamed("moss", "Moss");
const transcripts = {
  [nova.threadId]: cacheEntry(nova.threadId, [line("n1", "user", "hi Nova", 1), line("n2", "bot", "Nova's last reply", 2)], false, "n2", 2),
  [moss.threadId]: cacheEntry(moss.threadId, [line("m1", "user", "hi Moss", 1), line("m2", "bot", "Moss's last reply", 2)], false, "m2", 2),
};
let host: HTMLDivElement, root: Root, stored: Map<string, string>, answers: Array<(response: Response) => void>, place = 0;

beforeEach(() => {
  stored = new Map();
  answers = [];
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key), clear: () => stored.clear() });
  vi.stubGlobal("EventSource", QuietEventSource);
  vi.stubGlobal("fetch", vi.fn((path: string) => new Promise<Response>((done) => { if (String(path).startsWith("/api/boot?")) answers.push(done); })));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  document.documentElement.dataset.mobileApp = "android";
});
afterEach(() => { act(() => root.unmount()); host.remove(); delete document.documentElement.dataset.mobileApp; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function launch(id: string, kept: string | null, platform: Partial<MobilePlatform> = {}, saved = transcripts, bots = [nova, moss]) {
  if (kept) rememberOpenChat(kept, id);
  await preloadSavedStart(id, (list) => (kept && list.bots.some((bot) => bot.id === kept) ? kept : list.bots[0]!.id), {
    read: async () => Object.values(saved), readList: async () => ({ bots, sections: [] }),
    readOne: async (threadId) => saved[threadId], write: async () => {},
  })!.started;
  await act(async () => {
    root.render(createElement(PlatformContext, { value: { ...webPlatform(), ...platform } },
      createElement(ActiveConnection, { value: id }, createElement(TranscriptShelfScope, { value: id }, createElement(MobileApp)))));
  });
}
const shown = () => [...host.querySelectorAll("[data-mid]")].map((row) => row.getAttribute("data-mid"));
const listRows = () => host.querySelectorAll("[data-flip-key]").length;
const nextPlace = () => `place-${++place}`;

it("reopens the chat left open, with its last message, before any answer", async () => {
  await launch(nextPlace(), "moss");
  expect(shown()).toContain("m2");
});

it("never draws the chat left open when a notification tap opened the app, and opens the tapped chat", async () => {
  let deliver: ((action: { actionId: string; data: Record<string, unknown> }) => void) | undefined;
  await launch(nextPlace(), "moss", {
    launchOpens: () => true,
    onPhoneAction: (listener) => { deliver = listener; return () => {}; },
  });
  expect(shown()).not.toContain("m2");
  await act(async () => deliver?.({ actionId: "tap", data: { kind: "done", botId: "nova", threadId: nova.threadId, id: "n-1" } }));
  expect(shown()).toContain("n2");
  expect(shown()).not.toContain("m2");
});

it("closes a chat it reopened from the device once the server says it is gone", async () => {
  await launch(nextPlace(), "moss");
  expect(shown()).toContain("m2");
  const sent = { ...nova, transcriptLoaded: undefined, messages: [line("n1", "user", "hi Nova", 1), line("n2", "bot", "Nova's last reply", 2)] };
  await act(async () => { for (const answer of answers) answer(new Response(JSON.stringify({ chat: { bots: [sent], loadedThreads: [nova.threadId], cursor: "c-1" }, instances: { instances: [] }, config: {}, routines: { routines: [], runs: [] }, notifications: { notifications: [] }, webhooks: { webhooks: [] } }))); });
  expect(stored.get("tako.mobile.openChat") ?? null, "the chat is no longer kept").toBeNull();
  await vi.waitFor(() => expect(shown()).not.toContain("m2"), { timeout: 3_000 });
  expect(stored.get("tako.mobile.openChat") ?? null).toBeNull();
});

it("opens on the list, not on a chat kept for a place it has been unpaired from and paired again as a new one", async () => {
  rememberOpenChat("moss", "place-before-sign-out");
  await launch(nextPlace(), null);
  expect(shown()).toEqual([]);
  expect(listRows()).toBeGreaterThan(0);
});

it("opens the bot's page from the chat line that says its model was switched", async () => {
  const [asked, answered] = transcripts[moss.threadId].messages;
  const switched = { id: "m-switched", parentId: "m1", role: "bot", kind: "activity", at: 1, tool: { name: "notice: switched", ok: true, pickModel: true }, event: { kind: "ai", state: "switched", name: "Sonnet", pickModel: true } } as unknown as Message;
  const withLine = { ...transcripts, [moss.threadId]: cacheEntry(moss.threadId, [asked!, switched, { ...answered!, parentId: "m-switched" }], false, "m2", 2) };
  await launch(nextPlace(), "moss", {}, withLine);
  const pick = [...host.querySelectorAll("button")].find((one) => one.textContent === t("chat.refused.pickModel"))!;
  await act(async () => { pick.click(); });
  expect(sheet()?.getAttribute("aria-label")).toBe("Moss");
});

const sheet = () => host.querySelector('[aria-modal="true"]');
const press = async (label: string) => {
  const button = [...document.querySelectorAll("button")].findLast((one) => one.textContent?.includes(label) || one.getAttribute("aria-label") === label);
  await act(async () => { button!.click(); });
};
const finishAnimationsAtOnce = () => {
  vi.spyOn(Element.prototype, "animate").mockImplementation(() => {
    const run = { onfinish: null as (() => void) | null, finished: Promise.resolve(), commitStyles() {}, cancel() {} };
    setTimeout(() => run.onfinish?.());
    return run as unknown as Animation;
  });
};

it("closes a bot's page when a chat with another bot is opened from it", async () => {
  finishAnimationsAtOnce();
  const withMoss = { threadId: "nova-with-moss", title: "The ferry", createdAt: 1, openedBy: { kind: "ask", botId: "moss", name: "Moss", threadId: moss.threadId } };
  await launch(nextPlace(), "moss", {}, transcripts, [{ ...nova, tasks: [...nova.tasks!, withMoss] } as unknown as Bot, moss]);
  await press(t("mobile.chat.openProfile", { name: "Moss" }));
  const row = await vi.waitFor(() => { const found = sheet()!.querySelector<HTMLButtonElement>('[data-bot-dm="nova"] button'); expect(found).not.toBeNull(); return found!; }, { timeout: 10_000 });
  await act(async () => { row.click(); });
  expect(host.textContent).toContain(t("dm.title", { a: "Moss", b: "Nova" }));
  await vi.waitFor(() => expect(sheet()).toBeNull(), { timeout: 3_000 });
});

describe("a notification for another chat, tapped over an open sheet", () => {
  beforeEach(finishAnimationsAtOnce);
  const openSettingsOverMoss = async () => {
    let tap: ((target: MobileOpenTarget) => void) | undefined;
    await launch(nextPlace(), "moss", { onNotificationOpen: (listener) => { tap = listener; return () => {}; } });
    await press(t("mobile.home.you"));
    await vi.waitFor(() => expect(host.querySelector("[data-settings-identity]")).not.toBeNull());
    await act(async () => {});
    return () => act(async () => tap!({ botId: "nova", threadId: nova.threadId }));
  };
  const endsUpInNova = () => vi.waitFor(() => { expect(shown()).toContain("n2"); expect(sheet()).toBeNull(); }, { timeout: 3_000 });

  it("closes the sheet and shows that chat", async () => {
    const tapNova = await openSettingsOverMoss();
    await tapNova();
    await endsUpInNova();
  });

  it("asks about unsaved text first, and shows that chat once the text may go", async () => {
    const tapNova = await openSettingsOverMoss();
    await act(async () => { host.querySelector("[data-settings-identity]")!.closest("button")!.click(); });
    const name = await vi.waitFor(() => host.querySelector<HTMLInputElement>('input[autocomplete="name"]')!);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Alex W");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await tapNova();
    await press(t("side.unsaved.keep"));
    expect(name.value).toBe("Alex W");
    expect(shown()).not.toContain("n2");
    await tapNova();
    await press(t("settings.profile.discard.confirm"));
    await endsUpInNova();
  });
});
