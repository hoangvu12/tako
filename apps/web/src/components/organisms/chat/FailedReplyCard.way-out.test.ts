// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { fixture, rerender, showFailedReply, unmount } from "@/testing/failed-reply-card";
import { FailedReplyCard } from "./FailedReplyCard";
import { trailingRows } from "@/lib/failed-reply";
import type { Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "darwin" } }, ready: true }),
}));

const T0 = Date.now();

fixture.instances = [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true } } as InstanceInfo];
fixture.bots = [{ id: "echo", name: "Echo", modelSelection: { instanceId: "claude", model: "sonnet" } } as Bot];

const ask: Message = { id: "ask", role: "user", kind: "text", at: T0 + 1, text: "hi" };
let seq = 0;
const failed = (cause: string, patch: Partial<NonNullable<Message["tool"]>> = {}): Message => ({
  id: `failed-${++seq}`, role: "bot", kind: "activity", at: T0 + 2, tool: { name: `error: ${cause}`, ok: false, ...patch },
});

const show = (message: Message, onRetry?: () => void) => showFailedReply([ask, message], { onRetry });
const fetched = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) => new Promise<Response>(() => {}));
vi.stubGlobal("fetch", fetched);
const labels = (buttons: HTMLButtonElement[]) => buttons.map((button) => button.textContent);

beforeEach(() => fixture.dispatch.mockClear());
afterEach(unmount);

describe("a failure card always offers a way on", () => {
  it("out of credits: Switch AI, which opens the bot's AI settings", async () => {
    const buttons = await show(failed("Your credit balance is too low: insufficient credits"), vi.fn());
    expect(labels(buttons)).toEqual(["Switch AI"]);
    await act(async () => buttons[0]!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleSettings", open: true, section: "model", botId: "echo" }));
  });

  it("a folder that was moved or deleted: Working folder, which opens the bot's folder setting", async () => {
    const buttons = await show(failed("This bot's folder client-site was moved or deleted. Pick a folder in the bot's settings."), vi.fn());
    expect(labels(buttons)).toEqual(["Working folder", "Try again"]);
    await act(async () => buttons[0]!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleSettings", open: true, section: "access", botId: "echo" }));
  });

  it("a usage limit with no known reset: switch AI", async () => {
    expect(labels(await show(failed("You've hit your usage limit")))).toEqual(["Switch AI"]);
  });

  it("a usage limit with a known reset keeps its continue action", async () => {
    const buttons = await show(failed("You've hit your usage limit", { limitResetsAt: Date.now() + 3_600_000 }));
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).not.toBe("Switch AI");
    await act(async () => buttons[0]!.click());
    expect(fetched.mock.calls.map(([url, init]) => [String(url).replace(/^.*\/api\//, "/api/"), init?.body])).toContainEqual(["/api/limit-resets/continue", JSON.stringify({ botId: "echo", threadId: "main" })]);
  });

  it("a failure nothing can retry: Switch AI instead of nothing", async () => {
    expect(labels(await show(failed("API Error: 529 Overloaded")))).toEqual(["Switch AI"]);
  });

  it("a failure that can be retried keeps Try again alone", async () => {
    expect(labels(await show(failed("API Error: 529 Overloaded"), vi.fn()))).toEqual(["Try again"]);
  });
});

describe("a failure with its own fix", () => {
  it("a Claude Code too old for the model: update it here or by hand, never Try again", async () => {
    const buttons = labels(await show(failed("API Error: 400 Claude Code 2.1.268 does not support this model; version 2.1.280 or newer is required.", { claudeUpdate: true }), vi.fn()));
    expect(buttons.map((label) => label?.trim())).toEqual(["Update Claude for me", "I'll do it myself"]);
  });

  it("a place that couldn't be used: Try again only where the chat can retry", async () => {
    const place = (state: string, source: string) => failed("The place could not be used.", { place: { state, params: { bot: "Echo" }, source } } as Partial<NonNullable<Message["tool"]>>);
    expect(labels(await show(place("cc-unavailable", "works-on"), vi.fn()))).toEqual(["Try again"]);
    expect(labels(await show(place("cc-unavailable", "works-on")))).toEqual([]);
  });
});

describe("a refusal a setting fixes", () => {
  it("offers the setting that fixes it, never the generic sentence", async () => {
    expect(labels(await show(failed("The provider rejected this key. Change it in Settings → API keys.", { reason: "key_rejected" }), vi.fn()))).toEqual(["Update key", "Try again"]);
  });
});

describe("Update key", () => {
  it("opens Models for a server the person added, where its key is, and API keys for the others", async () => {
    const opened = async (patch: Partial<InstanceInfo>) => {
      const claude = fixture.instances[0]!;
      fixture.instances[0] = { ...claude, access: "api", ...patch };
      fixture.dispatch.mockClear();
      const [update] = await show(failed("The provider rejected this key.", { reason: "key_rejected" }), vi.fn());
      await act(async () => update!.click());
      fixture.instances[0] = claude;
      return fixture.dispatch.mock.calls.map(([action]) => action.section);
    };
    expect(await opened({ addedConnection: { key: "saved" } })).toEqual(["engines"]);
    expect(await opened({})).toEqual(["connections"]);
  });
});

describe("the card says what really stopped the reply", () => {
  const text = () => document.querySelector("[data-notice-tone]")?.textContent ?? "";

  it("a turn a restart cut says so, and Try again warns before it can repeat what already ran", async () => {
    const onRetry = vi.fn();
    const buttons = await show(failed("Interrupted by another Tako restart after resuming once; not resumed again. Some of its steps may already have taken effect."), onRetry);
    expect(text()).toContain("Tako restarted while this was running");
    expect(labels(buttons)).toEqual(["Try again"]);
    buttons[0]!.focus();
    await act(async () => buttons[0]!.click());
    expect(onRetry).not.toHaveBeenCalled();
    expect(text()).toContain("could happen twice");
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[data-notice-tone] button:not([aria-label])")];
    expect(labels(confirm)).toEqual(["Try again anyway", "Don't try again"]);
    expect(document.activeElement, "a second Enter does not confirm it").not.toBe(confirm[0]);
    await act(async () => confirm[0]!.click());
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says in everyday words what a cut turn had already done outside, each once", async () => {
    await show(failed("Interrupted by a Tako restart after it already sent an email (GMAIL_SEND_EMAIL), sent an email (GMAIL_SEND_DRAFT), pushed (git push) and 2 more; not resumed, so nothing is done twice."), vi.fn());
    expect(text()).toContain("Already done: Email sent, Code pushed, 2 more");
  });
});

describe("a notice that asks for an AI", () => {
  it("is the card above the composer, short, with Sign in that opens the connect flow", async () => {
    const notice: Message = { id: "paused", role: "bot", kind: "activity", at: T0 + 2, tool: { name: "notice: Routines are paused. Sign in to your AI to turn them back on.", ok: true, signIn: true } };
    const buttons = await show(notice);
    expect(document.querySelector("[data-notice-tone]")!.textContent).toContain("Routines are paused. Sign in to your AI to turn them back on.");
    expect(labels(buttons)).toEqual(["Sign in"]);
    await act(async () => { buttons[0]!.click(); });
    expect(fixture.dispatch, "the connect flow, not Settings").not.toHaveBeenCalled();
    expect(document.querySelector("[role='dialog']"), "the connect flow").not.toBeNull();
  });
});

it("offers to continue again when the same open chat hits a later limit", async () => {
  fetched.mockImplementation((url) => String(url).endsWith("/api/limit-resets/continue") ? Promise.resolve(new Response("{}")) : new Promise(() => {}));
  const limited = (resetsAt: number) => failed("You've hit your usage limit", { limitResetsAt: resetsAt });
  const buttons = await show(limited(Date.now() + 3_600_000));
  expect(labels(buttons)[0]).toMatch(/^Continue at /);
  await act(async () => { buttons[0]!.click(); });
  const now = () => labels([...document.querySelectorAll<HTMLButtonElement>("[data-notice-tone] button:not([aria-label])")]);
  await vi.waitFor(async () => { await act(async () => {}); expect(now().join()).not.toContain("Continue at"); });
  await rerender(createElement(FailedReplyCard, { rows: trailingRows([ask, limited(Date.now() + 7_200_000)]), botId: "echo", threadId: "main" }));
  expect(now().join()).toContain("Continue at");
});
