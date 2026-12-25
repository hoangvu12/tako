import { describe, expect, it, vi } from "vite-plus/test";
import { failedComposerSends } from "@/lib/drafts";
import type { Action } from "./store";
import { createOutbox } from "./outbox-queue";
import { desktopOutboxKey, storagePrefs } from "./desktop-outbox";

function memoryStorage() {
  const map = new Map<string, string>();
  return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key) };
}

const send = { kind: "bot" as const, ownerId: "echo", threadId: "main", sendId: "s1", text: "plan my week", at: 1_000 };

describe("the desktop's unsent messages", () => {
  it("keep a send whose answer never came, and send it again once with the same sendId when the connection is back", async () => {
    const storage = memoryStorage();
    const outbox = createOutbox(storagePrefs(storage), desktopOutboxKey("http://127.0.0.1:5199"), () => 2_000);
    await outbox.ready;
    outbox.hold(send);
    expect(outbox.keep("s1"), "the bubble stays as sending").toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(storage.map.get("tako.outbox.v1:http://127.0.0.1:5199"), "and survives a restart").toContain("\"sendId\":\"s1\"");

    const sent: Action[] = [];
    await outbox.flush((action) => { sent.push(action); outbox.hold(send); });
    expect(sent).toEqual([{ type: "send", botId: "echo", threadId: "main", text: "plan my week", sendId: "s1" }]);
    outbox.release("s1");
    expect(outbox.pending()).toEqual([]);
  });

  it("are kept per server, so one workspace's messages never go to another", () => {
    expect(desktopOutboxKey("http://127.0.0.1:5199")).not.toBe(desktopOutboxKey("https://preview.tako.example"));
  });

  it("show as not sent in their chat when storage refuses", async () => {
    const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("denied"); } };
    const outbox = createOutbox(storagePrefs(refusing), desktopOutboxKey("http://127.0.0.1:5199"), () => 2_000);
    await outbox.ready;
    outbox.hold({ ...send, threadId: "refused" });
    outbox.keep("s1");
    await vi.waitFor(() => expect(failedComposerSends("bot:echo:refused")).toMatchObject([{ text: "plan my week" }]));
  });

  it("start empty when the browser refuses to hand out storage at all", async () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("denied", "SecurityError"); } });
    try {
      await expect(storagePrefs().get("tako.mobile.outbox.k")).resolves.toBeNull();
    } finally {
      if (real) Object.defineProperty(globalThis, "localStorage", real);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });
});
