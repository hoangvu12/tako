// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useChatMessages } from "@/components/organisms/chat/use-chat-messages";
import { TYPING_MIN_MS } from "@/hooks/use-typing-hold";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { missedReply } from "./live-reply";
import { rereadWithoutStream, StoreProvider, useStore, type Bot, type Message } from "./store";

const NOW = 1_800_000_000_000;
const ask: Message = { id: "ask", role: "user", kind: "text", at: NOW - 60_000, text: "keep me posted" };
const reply = (id: string, parentId = ask.id): Message => ({ id, parentId, role: "bot", kind: "text", at: NOW, text: `${id} words` });
const chat = (...ids: string[]) => [ask, ...ids.map((id, at) => reply(id, ids[at - 1]))];
const bot = (id: string, messages: Message[]) => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, unread: false, color: "green", busy: true,
  modelSelection: { instanceId: "fake", model: "m" }, tasks: [{ threadId: `${id}-thread`, title: "Thread", createdAt: 1 }], messages,
});
const lists: Record<string, unknown> = {
  "/api/instances": { instances: [] }, "/api/routines": { routines: [], runs: [] },
  "/api/webhooks": { webhooks: [], attempts: [] }, "/api/notifications": { notifications: [] },
};

let copy: { bots: ReturnType<typeof bot>[] }, whileCopyLoads: () => void, copyFails: boolean, store: ReturnType<typeof useStore>, root: Root;
function Chat({ bot }: { bot: Bot }) {
  const { messages, typing } = useChatMessages(bot);
  return createElement("p", null, [...messages.map((message) => message.id), ...(typing ? ["Writing"] : [])].join(" "));
}
function Page() {
  store = useStore();
  const open = store.state.bots.find((one) => one.id === store.state.selectedId);
  return open ? createElement(Chat, { bot: open }) : null;
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const stream = () => FixtureEventSource.opened.at(-1)!;
const arrive = (frame: object, cursor: string) => { stream().onopen?.(); stream().send(frame, cursor); };
const landsLive = (message: Message, cursor: string) => arrive({ kind: "message", threadId: "open-thread", message }, cursor);
const typingBeatEnds = () => vi.setSystemTime(NOW + TYPING_MIN_MS);
const copyIsNeeded = async () => { arrive({ kind: "hello", resumed: false, cursor: "run:0" }, "run:0"); await settle(); };
const shown = () => document.body.textContent;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  localStorage.clear();
  whileCopyLoads = () => {};
  copyFails = false;
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async (path: string) => {
    const at = path.split("?")[0]!;
    if (at === "/api/bots") whileCopyLoads();
    if (at === "/api/bots" && copyFails) return new Response("{}", { status: 500 });
    return new Response(JSON.stringify(at === "/api/bots" ? copy : lists[at] ?? {}));
  });
  copy = { bots: [bot("open", chat("first-seen")), bot("other", [])] };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Page))));
  await settle();
  await copyIsNeeded();
  await vi.waitFor(() => expect(shown()).toBe("ask first-seen"));
});
afterEach(() => { flushSync(() => root.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

describe("a chat whose page was away too long for the server to send what it missed", () => {
  it("shows every missed reply at once while the bot is still at work, and holds the next live one", async () => {
    copy = { bots: [bot("open", chat("first-seen", "missed-1", "missed-2", "missed-3")), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen missed-1 missed-2 missed-3");
    landsLive(reply("live-after", "missed-3"), "run:1");
    await settle();
    expect(shown()).toBe("ask first-seen missed-1 missed-2 missed-3 Writing");
    typingBeatEnds();
    await vi.waitFor(() => expect(shown()).toBe("ask first-seen missed-1 missed-2 missed-3 live-after"), { timeout: 5_000 });
  });

  it("shows them at once when the phone reads the chat while the line is still down, and holds the next live one", async () => {
    const cut = stream();
    cut.onerror?.();
    copy = { bots: [bot("open", chat("first-seen", "missed-7", "missed-8")), bot("other", [])] };
    rereadWithoutStream();
    await settle();
    expect(shown()).toBe("ask first-seen missed-7 missed-8");
    await vi.waitFor(() => expect(stream()).not.toBe(cut), { timeout: 5_000 });
    arrive({ kind: "hello", resumed: true, cursor: "run:0" }, "run:0");
    landsLive(reply("live-later", "missed-8"), "run:1");
    await settle();
    expect(shown()).toBe("ask first-seen missed-7 missed-8 Writing");
  }, 20_000);

  it("shows the replies to a message sent from another device at once too", async () => {
    const elsewhere: Message = { ...ask, id: "from-the-phone", parentId: "first-seen", at: NOW };
    copy = { bots: [bot("open", [...chat("first-seen"), elsewhere, reply("answer-1", elsewhere.id), reply("answer-2", "answer-1")]), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen from-the-phone answer-1 answer-2");
  });

  it("changes nothing when the bot has finished: its replies come together after one typing beat", async () => {
    copy = { bots: [{ ...bot("open", chat("first-seen", "finished-1", "finished-2")), busy: false }, bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen Writing");
    typingBeatEnds();
    await vi.waitFor(() => expect(shown()).toBe("ask first-seen finished-1 finished-2"), { timeout: 5_000 });
  });

  it("still shows the missed replies at once when the new copy came only on a later try, and holds what an ordinary reload brings after it", async () => {
    copyFails = true;
    copy = { bots: [bot("open", chat("first-seen", "missed-5", "missed-6")), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen");
    copyFails = false;
    await vi.waitFor(() => expect(shown()).toBe("ask first-seen missed-5 missed-6"), { timeout: 10_000 });
    copy = { bots: [bot("open", chat("first-seen", "missed-5", "missed-6", "live-in-reload")), bot("other", [])] };
    arrive({ kind: "lists.stale", chats: true }, "run:2");
    await settle();
    expect(shown()).toBe("ask first-seen missed-5 missed-6 Writing");
  }, 20_000);

  it("holds a live reply that a new copy brings while the connection was never cut", async () => {
    copy = { bots: [bot("open", chat("first-seen", "live-in-copy")), bot("other", [])] };
    arrive({ kind: "lists.stale", chats: true }, "run:1");
    await settle();
    expect(shown()).toBe("ask first-seen Writing");
  });

  it("holds a reply that came live while the new copy was loading, though the copy has it too", async () => {
    whileCopyLoads = () => landsLive(reply("live-meanwhile", "missed-4"), "run:1");
    copy = { bots: [bot("open", chat("first-seen", "missed-4", "live-meanwhile")), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen missed-4 Writing");
    typingBeatEnds();
    await vi.waitFor(() => expect(shown()).toBe("ask first-seen missed-4 live-meanwhile"), { timeout: 5_000 });
  });

  it("counts nothing as missed around a message of the person that already lets everything show, nor a line of an automation", async () => {
    const between: Message = { ...ask, id: "in-between", parentId: "before-it", at: NOW };
    copy = { bots: [bot("open", [...chat("first-seen", "before-it"), between, reply("after-it", between.id)]), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen before-it in-between after-it");
    expect(["before-it", "after-it"].filter(missedReply)).toEqual([]);
    const line: Message = { ...reply("automation-line", "after-it"), automation: { name: "Daily", kind: "routine" } as unknown as Message["automation"] };
    copy = { bots: [bot("open", [...copy.bots[0]!.messages, line, reply("after-line", line.id)]), bot("other", [])] };
    await copyIsNeeded();
    expect(shown()).toBe("ask first-seen before-it in-between after-it automation-line after-line");
    expect(missedReply("automation-line")).toBe(false);
  });

  it("counts nothing as missed in a chat opened for the first time or one that is not on screen", async () => {
    expect(missedReply("first-seen")).toBe(false);
    copy = { bots: [bot("open", chat("first-seen")), bot("other", [reply("elsewhere")])] };
    await copyIsNeeded();
    expect(store.state.bots.find((one) => one.id === "other")!.messages.map((message) => message.id)).toEqual(["elsewhere"]);
    expect(missedReply("elsewhere")).toBe(false);
  });
});
