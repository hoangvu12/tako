// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { useLiveReplyActive } from "./live-reply";
import { StoreProvider, useStore } from "./store";
import { useTurnLive } from "./turn-status";

const bot = (id: string, more: object = {}) => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, unread: false, color: "green",
  modelSelection: { instanceId: "fake", model: "m" }, tasks: [{ threadId: `${id}-thread`, title: "Thread", createdAt: 1 }], ...more,
});
const left = bot("left"), opened = bot("opened");
const voicesAsked: string[] = [], markedRead: string[] = [];
const speaking = (voice: string) => ({ kind: "bot", bot: bot("opened", { speakReplies: true, voice }) });
const answers: Record<string, unknown> = {
  "/api/bots": { bots: [left, opened] }, "/api/instances": { instances: [] }, "/api/routines": { routines: [], runs: [] },
  "/api/tts/prepare": { ready: true, utterances: ["Hello there."] }, "/api/webhooks": { webhooks: [], attempts: [] }, "/api/notifications": { notifications: [] },
};

let store!: ReturnType<typeof useStore>, root: Root, cursor = 0;
function Reader() { store = useStore(); useTurnLive("busy-thread"); useLiveReplyActive("busy-thread"); return createElement("p", null, store.state.notice?.text); }
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const arrive = (...frames: object[]) => { for (const frame of frames) FixtureEventSource.opened.at(-1)!.send(frame, `run:${++cursor}`); };

beforeEach(async () => {
  voicesAsked.length = markedRead.length = cursor = 0;
  localStorage.clear();
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (path === "/api/tts/prepare") voicesAsked.push(JSON.parse(String(init?.body)).voiceId);
    if (path.startsWith("/api/notifications/")) markedRead.push(path);
    return Promise.resolve(new Response(JSON.stringify(answers[path.split("?")[0]] ?? {})));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Reader))));
  await settle();
  arrive({ kind: "hello", resumed: false, cursor: "run:0" });
  await vi.waitFor(() => expect(store.state.hydrated).toBe(true));
});
afterEach(() => { flushSync(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("an update that arrives before the change before it is drawn", () => {
  it("takes the moving note away when the thread has moved", async () => {
    store.dispatch({ type: "notice", notice: { kind: "note", botName: null, movingThread: "left-thread", text: "Moving" } });
    arrive({ kind: "message", threadId: "left-thread", message: { id: "moved", at: 1, role: "bot", kind: "activity", event: { kind: "moved" } } });
    await settle();
    expect(document.body.textContent).toBe("");
  });

  it("asks for a finished reply in the voice the bot was just given", async () => {
    arrive(speaking("new"), { kind: "message", threadId: "opened-thread", message: { id: "said", at: 1, role: "bot", kind: "text", text: "Hello there.", turnId: "turn" } });
    await vi.waitFor(() => expect(voicesAsked).toEqual(["new"]));
  });

  it("asks for the first words of a reply in the voice the bot was just given", async () => {
    arrive(speaking("new"), { kind: "runtime", event: { type: "content.delta", eventId: "e1", provider: "codex", threadId: "opened-thread", turnId: "turn", createdAt: "2026-10-04T00:00:00.000Z", streamKind: "assistant_text", delta: "Hello there. And more. " } });
    await vi.waitFor(() => expect(voicesAsked[0]).toBe("new"));
  });

  const deliver = async (...frames: object[]) => {
    for (const frame of frames) {
      arrive(frame);
      await Promise.resolve();
    }
  };
  const step = (event: object) => ({ kind: "runtime", event: { eventId: `e${cursor}`, provider: "codex", threadId: "busy-thread", turnId: "busy", createdAt: "2026-10-04T00:00:00.000Z", ...event } });
  const words = step({ type: "content.delta", streamKind: "assistant_text", delta: "Words " });
  const question = (botId: string) => ({ kind: "notify", notification: { id: "asked", at: 1, read: false, kind: "question", botId, botName: botId, threadId: `${botId}-thread`, title: "Which one?", body: "" } });
  const asked = question("opened");

  it("marks a question read when its chat opened by itself just before, in the same delivery", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    store.dispatch({ type: "select", id: "left" });
    await settle();
    await deliver({ kind: "bot.deleted", botId: "left" }, step({ type: "turn.started" }), asked);
    await settle();
    expect(markedRead).toEqual(["/api/notifications/asked/read"]);
  });

  it("shows a new bot's picture on its banner when another bot's reply ended and its next one began in between", async () => {
    const pictures: unknown[] = [];
    vi.stubGlobal("Notification", class { static permission = "granted"; constructor(_title: string, options: NotificationOptions) { pictures.push(options.icon); } close() {} });
    await deliver(words);
    await settle();
    const picture = "/api/attachments/new.png";
    await deliver({ kind: "message", threadId: "busy-thread", message: { id: "landed", at: 1, role: "bot", kind: "text", text: "Words", turnId: "busy" } }, { kind: "bot", bot: bot("new", { avatarUrl: picture, avatarCrop: "circle" }) }, words, question("new"));
    await vi.waitFor(() => expect(pictures).toEqual([picture]));
  });

  it("reads the chats again after a load during which a row came that names a thread it does not have", async () => {
    const chats = answers["/api/bots"], usual = fetch;
    let reads = 0;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (!path.startsWith("/api/bots?") || ++reads > 1) return usual(path, init);
      const answer = new Response();
      const body = async () => {
        await deliver({ kind: "bot.threads", bot: bot("opened"), threadIds: ["opened-thread", "never-seen"] }, asked, words);
        return chats;
      };
      return Object.assign(answer, { json: body, text: async () => JSON.stringify(await body()) });
    });
    arrive({ kind: "hello", resumed: false, cursor: "run:0" });
    await vi.waitFor(() => expect(reads).toBe(2));
  });
});
