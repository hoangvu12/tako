// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { StoreProvider, useStore, type Bot } from "@/state/store";
import { BotConversations } from "./Conversations";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class Stream {
  static current: Stream;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor() { Stream.current = this; }
  close() {}
}

const now = Date.now();
let research: Bot;
let host: HTMLDivElement;
let root: Root;

function Panel() {
  const bot = useStore().state.bots[0];
  return bot ? createElement(BotConversations, { bot }) : null;
}
const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const titles = () => [...host.querySelectorAll("[data-conversation]")].map((row) => row.textContent);
const press = (within: string, words: string) => act(async () => {
  [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((button) => button.textContent === words)!.click();
});
const openMenu = (title: string) => act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="Actions for ${title}"]`)!.click());

beforeEach(async () => {
  research = {
    id: "research", threadId: "who", name: "Research", title: "", description: "", notifications: true, color: "green", unread: false,
    modelSelection: { instanceId: "fake", model: "fake" }, messages: [],
    tasks: [["who", "Who am I?"], ["launch", "Translate the launch post"], ["pricing", "Competitor pricing"]]
      .map(([threadId, title], index) => ({ threadId: threadId!, title: title!, createdAt: now - 86_400_000, updatedAt: now - index * 60_000 })),
  };
  document.documentElement.dataset.reducedMotion = "true";
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const threadId = /^\/api\/bots\/research\/tasks\/([a-z]+)$/.exec(path)?.[1];
    if (threadId && init?.method === "PATCH") {
      research = { ...research, tasks: research.tasks!.map((task) => task.threadId === threadId ? { ...task, ...JSON.parse(String(init.body)) } : task) };
      return json({ bot: research });
    }
    if (threadId && init?.method === "DELETE") {
      research = { ...research, tasks: research.tasks!.filter((task) => task.threadId !== threadId) };
      return json({ bot: research });
    }
    if (path.startsWith("/api/bots?")) return json({ bots: [research] });
    if (path === "/api/instances") return json({ instances: [] });
    if (path.startsWith("/api/routines?")) return json({ routines: [], runs: [] });
    if (path === "/api/webhooks") return json({ webhooks: [], attempts: [] });
    return json({});
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const before = Stream.current;
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Panel))));
  await see(() => expect(Stream.current).not.toBe(before));
  await act(async () => Stream.current.onmessage!({ data: JSON.stringify({ kind: "hello", resumed: false, cursor: "fixture:0" }) }));
  await see(() => expect(titles()).toHaveLength(3));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete document.documentElement.dataset.reducedMotion;
  vi.unstubAllGlobals();
});

it("shows a conversation's new name after a rename from its menu", async () => {
  await openMenu("Translate the launch post");
  await press("[data-thread-overlay]", "Rename thread");
  const field = host.querySelector<HTMLInputElement>('input[aria-label="Rename thread"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Launch post in French");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
  await see(() => expect(host.textContent).toContain("Launch post in French"));
  expect(host.textContent).not.toContain("Translate the launch post");
  expect(research.tasks!.map((task) => task.title)).toContain("Launch post in French");
});

it("takes a conversation away only after the delete is confirmed", async () => {
  await openMenu("Translate the launch post");
  await press("[data-thread-overlay]", "Delete thread");
  expect(host.textContent).toContain("Translate the launch post");
  await press('[role="alertdialog"]', "Delete thread");
  await see(() => expect(host.textContent).not.toContain("Translate the launch post"));
  expect(titles()).toHaveLength(2);
});
