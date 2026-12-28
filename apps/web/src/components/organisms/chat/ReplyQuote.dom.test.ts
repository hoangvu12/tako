// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", async (original) => ({
  ...await original<typeof import("@/state/api")>(),
  api: (...args: unknown[]) => fixture.api(...args),
}));

const { ApiError } = await import("@/state/api");
const { ReplyQuote } = await import("./ReplyQuote");
const { useQuotedMessage } = await import("@/state/server-data/quoted-messages");

function Quoted({ threadId, replyToId, loaded, onJump }: { threadId: string; replyToId: string; loaded: Message | undefined; onJump: (target: Message) => void }) {
  const target = useQuotedMessage(threadId, replyToId, loaded);
  return target ? createElement(ReplyQuote, { message: target, isFarBack: !loaded, onJump }) : null;
}

setLocale("en");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IMAGE = "/data/attachments/123e4567-e89b-42d3-a456-426614174000.png";
const old: Message = { id: "old-1", role: "user", kind: "text", at: 1, text: `My receipt\n\n<attached-image path="${IMAGE}" name="receipt.png" />` };

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; fixture.api.mockReset(); });

async function mount(props: Parameters<typeof Quoted>[0]) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Quoted, props)); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  return host;
}

describe("a sent reply whose quoted message is far back", () => {
  it("reads the quoted message on its own and shows its words and picture", async () => {
    fixture.api.mockResolvedValue({ messages: [old] });
    const onJump = vi.fn();
    const host = await mount({ threadId: "t-far", replyToId: "old-1", loaded: undefined, onJump });
    expect(fixture.api.mock.calls.map(([path]) => path)).toEqual(["/api/threads/t-far/messages?around=old-1&limit=1"]);
    expect(host.querySelector("[data-reply-quote]")?.textContent).toContain("My receipt");
    expect(host.querySelector("[data-reply-thumbnail]")?.getAttribute("src")).toBe("/api/attachments/123e4567-e89b-42d3-a456-426614174000.png");
    act(() => host.querySelector<HTMLButtonElement>("[data-reply-quote] button")!.click());
    expect(onJump).toHaveBeenCalledWith(old);
  });

  it("has its place in the message while the quoted one is read, and says who and what once it is there", async () => {
    let answer: (body: { messages: Message[] }) => void = () => {};
    fixture.api.mockReturnValue(new Promise((done) => { answer = done; }));
    const host = await mount({ threadId: "t-slow", replyToId: "old-1", loaded: undefined, onJump: () => {} });
    const place = host.childElementCount;
    expect(place).toBe(1);
    await act(async () => { answer({ messages: [old] }); });
    expect(host.textContent).toContain("My receipt");
    expect(host.childElementCount).toBe(place);
  });

  it("uses the loaded message without asking the server", async () => {
    const host = await mount({ threadId: "t-near", replyToId: "old-1", loaded: old, onJump: () => {} });
    expect(fixture.api).not.toHaveBeenCalled();
    expect(host.querySelector("[data-reply-quote]")).not.toBeNull();
  });

  it("shows nothing when the quoted message is gone", async () => {
    fixture.api.mockRejectedValue(new ApiError("no such message", 404));
    const host = await mount({ threadId: "t-gone", replyToId: "old-1", loaded: undefined, onJump: () => {} });
    expect(host.querySelector("[data-reply-quote]")).toBeNull();
  });
});
