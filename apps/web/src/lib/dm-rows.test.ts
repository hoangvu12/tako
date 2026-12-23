import { describe, expect, it } from "vite-plus/test";
import type { Message } from "@/state/store";
import { dmView, rowAt, threadToLoadFor, withFrame, withLoadedPage, type DmLoaded, type DmThread } from "./dm-rows";

const row = (id: string, at: number, more: Partial<Message> = {}): Message => ({ id, role: "bot", kind: "text", at, text: id, ...more }) as Message;
const NEW: DmThread = { botId: "juno", threadId: "new", updatedAt: 60 };
const OTHER: DmThread = { botId: "otto", threadId: "other", updatedAt: 45 };
const OLD: DmThread = { botId: "juno", threadId: "old", updatedAt: 12 };
const threads = [NEW, OTHER, OLD];
const ids = (loaded: DmLoaded) => dmView(threads, loaded).rows.map((one) => one.message.id);

describe("several threads shown as one conversation by time", () => {
  it("shows nothing below the newest time some thread is not loaded down to, and names the thread to load next", () => {
    const first = withLoadedPage({}, "new", { messages: [row("n50", 50), row("n60", 60)], hasMore: true });
    expect(ids(first)).toEqual(["n50", "n60"]);
    expect(dmView(threads, first).nextThreadToLoad).toBe(NEW);

    const older = withLoadedPage(first, "new", { messages: [row("n20", 20), row("n40", 40)], hasMore: true });
    expect(ids(older)).toEqual(["n50", "n60"]);
    expect(dmView(threads, older).nextThreadToLoad).toBe(OTHER);

    const both = withLoadedPage(older, "other", { messages: [row("o30", 30), row("o45", 45)], hasMore: false });
    expect(ids(both)).toEqual(["n20", "o30", "n40", "o45", "n50", "n60"]);
    expect(dmView(threads, both).nextThreadToLoad).toBe(NEW);

    const whole = withLoadedPage(both, "new", { messages: [row("n15", 15)], hasMore: false });
    expect(ids(whole)).toEqual(["n15", "n20", "o30", "n40", "o45", "n50", "n60"]);
    expect(dmView(threads, whole).nextThreadToLoad).toBe(OLD);

    const all = withLoadedPage(whole, "old", { messages: [row("d5", 5), row("d12", 12)], hasMore: false });
    expect(ids(all)).toEqual(["d5", "d12", "n15", "n20", "o30", "n40", "o45", "n50", "n60"]);
    expect(dmView(threads, all).nextThreadToLoad).toBeNull();
  });

  it("loads towards a request until its row is there, and towards a time until the rows reach it", () => {
    const first = withLoadedPage({}, "new", { messages: [row("n50", 50), row("n60", 60)], hasMore: false });
    const view = dmView(threads, first);
    expect(threadToLoadFor(view, { jobId: "job-1" }, threads, first)).toBe(OTHER);
    expect(rowAt(view, { time: 10 })).toBeUndefined();

    const all = withLoadedPage(withLoadedPage(first, "other", { messages: [row("o30", 30, { jobPart: { id: "job-1", part: "request" } })], hasMore: false }),
      "old", { messages: [row("d5", 5), row("d12", 12)], hasMore: false });
    const whole = dmView(threads, all);
    expect(threadToLoadFor(whole, { jobId: "job-1" }, threads, all)).toBeNull();
    expect(rowAt(whole, { jobId: "job-1" })?.message.id).toBe("o30");
    expect(rowAt(whole, { time: 10 })?.message.id).toBe("d12");
    expect(rowAt(whole, { time: 13 })?.message.id).toBe("d12");
    expect(rowAt(dmView([OLD], withFrame(all, "old", row("line", 13, { kind: "activity" }))), { time: 13 })?.message.id).toBe("d12");
    expect(rowAt(whole, { threadId: "new", messageId: "n60" })?.threadId).toBe("new");
  });

  it("loads a message's own thread first when a search hit names it", () => {
    const first = withLoadedPage({}, "new", { messages: [row("n60", 60)], hasMore: false });
    expect(threadToLoadFor(dmView(threads, first), { threadId: "old", messageId: "d5" }, threads, first)).toBe(OLD);
  });

  it("changes a row in place and adds a new one at the end, and leaves a thread that isn't loaded alone", () => {
    const first = withLoadedPage({}, "new", { messages: [row("n50", 50), row("n60", 60)], hasMore: false });
    const changed = withFrame(withFrame(first, "new", row("n50", 50, { text: "changed" })), "new", row("n70", 70));
    expect(changed.new?.rows.map((one) => one.text)).toEqual(["changed", "n60", "n70"]);
    expect(withFrame(first, "other", row("o1", 61))).toBe(first);
  });
});
