import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { BotDialogs, dialogAnswerOf, dialogNote, DialogWatch, localDevToolsUrl, stoppedLoad, withoutDialogAnswer, withoutDialogWarning } from "./browser-dialogs.ts";
import type { Cdp, CdpListeners } from "./browser-sites.ts";

async function watching() {
  let listeners: CdpListeners = {};
  const cdp: Cdp = { send: vi.fn(async () => ({})), close: vi.fn() };
  const changes: unknown[] = [];
  const watch = new DialogWatch((dialog) => changes.push(dialog));
  await watch.start("ws://127.0.0.1:9222/devtools/browser/x", async (_url, _timeout, given) => { listeners = given; return cdp; });
  const emit = (method: string, params: Record<string, unknown>, sessionId?: string) => listeners.event?.({ method, params, sessionId });
  return { watch, cdp, changes, emit, closed: () => listeners.closed?.() };
}

describe("a browser's page dialogs", () => {
  it("connects only through this machine", () => {
    for (const url of ["ws://127.0.0.1:9222/devtools/browser/ab-12", "ws://127.0.0.1:41234/chat-1/0a1b/Ada"]) expect(localDevToolsUrl(url)).toBe(url);
    for (const url of ["ws://browser.example.net:9222/devtools/browser/x", "ws://127.0.0.1.example.net:9222/x", "http://127.0.0.1:9222/json", 9222, null]) {
      expect(localDevToolsUrl(url)).toBeNull();
    }
  });

  it("tracks a confirm or prompt, never the alerts the engine answers itself, until it closes or its page goes", async () => {
    const { watch, changes, emit } = await watching();
    emit("Page.javascriptDialogOpening", { type: "alert", message: "Hi" }, "page-1");
    emit("Page.javascriptDialogOpening", { type: "beforeunload", message: "" }, "page-1");
    expect(watch.dialog).toBeNull();
    emit("Page.javascriptDialogOpening", { type: "prompt", message: "Name?", defaultPrompt: "Ada" }, "page-1");
    expect(watch.dialog).toEqual({ type: "prompt", message: "Name?", defaultValue: "Ada" });
    emit("Page.javascriptDialogClosed", {}, "page-2");
    expect(watch.dialog).not.toBeNull();
    emit("Target.detachedFromTarget", { sessionId: "page-1" });
    expect(watch.dialog).toBeNull();
    expect(changes).toEqual([{ type: "prompt", message: "Name?", defaultValue: "Ada" }, null]);
    expect(watch.opened).toBe(1);
  });

  it("answers on the page that asked, and only while it asks", async () => {
    const { watch, cdp, emit } = await watching();
    expect(await watch.answer(true)).toBe(false);
    emit("Page.javascriptDialogOpening", { type: "confirm", message: "Leave?" }, "page-1");
    const settled = watch.settled();
    expect(await watch.answer(true, "ignored for a confirm")).toBe(true);
    expect(cdp.send).toHaveBeenLastCalledWith("Page.handleJavaScriptDialog", { accept: true }, "page-1");
    await settled;
    expect(watch.dialog).toBeNull();
  });

  it("stops waiting when its view goes or its connection closes", async () => {
    const { watch, emit, closed } = await watching();
    emit("Page.javascriptDialogOpening", { type: "confirm", message: "Leave?" }, "page-1");
    const view = new AbortController();
    const waiting = watch.settled(view.signal);
    view.abort();
    await waiting;
    const pending = watch.settled();
    closed();
    await pending;
    expect(watch.closed).toBe(true);
  });
});

describe("a page question a bot call brought up", () => {
  it("is answered Cancel unless the call said accept, and the answer never reaches the engine", () => {
    expect(dialogAnswerOf({ name: "agent_browser_click", arguments: { selector: "#delete" } })).toEqual({ accept: false });
    expect(dialogAnswerOf({ arguments: { selector: "#name", dialog: "accept", promptText: "Ada" } })).toEqual({ accept: true, promptText: "Ada" });
    expect(withoutDialogAnswer({ name: "agent_browser_click", arguments: { selector: "#c", dialog: "accept" } })).toEqual({ name: "agent_browser_click", arguments: { selector: "#c" } });
  });

  it("tells the bot what was asked and how to say yes, without agent-browser's warning that the dialog is open", () => {
    const dialog = { type: "confirm" as const, message: "sure?", defaultValue: "" };
    expect(dialogNote(dialog, { accept: false })).toBe('The page asked "sure?" (a confirm dialog) and Tako answered Cancel so the page would not stay stuck, so it did not get a yes. To answer OK instead, make this same call again with "dialog": "accept".');
    expect(dialogNote(dialog, { accept: true })).toBe('The page asked "sure?" (a confirm dialog) and Tako answered OK, as this call asked.');
    const warning = 'A JavaScript confirm dialog is blocking the page: "sure?" — use `dialog accept` or `dialog dismiss` to resolve it';
    const without = (text: string) => (withoutDialogWarning({ content: [{ type: "text", text }] }) as { content: Array<{ text: string }> }).content[0]!.text;
    expect(without(`Clicked #c (dialog opened)\n\nwarning: ${warning}`)).toBe("Clicked #c (dialog opened)");
    const answer = { data: { clicked: "#c", dialogOpened: true }, success: true };
    expect(JSON.parse(without(`${JSON.stringify({ ...answer, warning }, null, 2)}\n\nwarning: ${warning}`))).toEqual(answer);
    expect(without("Clicked #c\n\nwarning: the field is empty")).toBe("Clicked #c\n\nwarning: the field is empty");
  });
});

describe("a navigation to a site that never answers", () => {
  afterEach(() => { vi.useRealTimers(); });

  function browser() {
    let emit: (method: string, params: Record<string, unknown>) => void = () => {};
    const sent: string[] = [];
    const connect = async (_url: string, _timeout: number, listeners: CdpListeners): Promise<Cdp> => {
      emit = (method, params) => listeners.event?.({ method, params, sessionId: "page-1" });
      return { send: vi.fn(async (method: string) => {
        sent.push(method);
        if (method === "Target.setAutoAttach") listeners.event?.({ method: "Target.attachedToTarget", params: { sessionId: "page-1", targetInfo: { type: "page", targetId: "tab-1" } } });
        return {};
      }), close: vi.fn() } as unknown as Cdp;
    };
    const dialogs = new BotDialogs(() => false, connect);
    const call = (tool: string, run: () => Promise<unknown>) => dialogs.during("s", { name: `agent_browser_${tool}`, arguments: {} }, async () => "ws://127.0.0.1:9222/devtools/browser/x", run);
    return { call, sent, emit: (method: string, params: Record<string, unknown>) => emit(method, params) };
  }
  const page = { content: [{ type: "text", text: "http://before.test/" }] };

  it("is stopped once agent-browser gave up on the address, and answered plainly", async () => {
    const { call, sent } = browser();
    const answer = await call("open", async () => ({ isError: true, content: [{ type: "text", text: "Timed out after 25000ms waiting for the page to start navigating" }] }));
    expect(sent).toContain("Page.stopLoading");
    expect(stoppedLoad(answer)).toBe(true);
    expect(answer).toEqual({ isError: true, content: [{ type: "text", text: "The site did not answer within 25 s, so Tako stopped loading it; the browser is free for your next call. The site may be down or very slow: check it once more in a while, or use another source." }] });
  });

  it.each(["back", "forward", "reload"])("is stopped after a %s that agent-browser answers as if it had arrived", async (tool) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, sent, emit } = browser();
    const answer = await call(tool, async () => {
      emit("Page.frameStartedNavigating", { frameId: "tab-1" });
      emit("Page.frameNavigated", { frame: { id: "an-ad", parentId: "tab-1" } });
      vi.setSystemTime(Date.now() + 10_000);
      return page;
    });
    expect(sent).toContain("Page.stopLoading");
    expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^The site did not answer within 10 s, so Tako stopped loading it/) }] });
  });

  it("leaves a page that came but is still loading, and calls that do not navigate, alone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, sent, emit } = browser();
    await expect(call("back", async () => {
      emit("Page.frameStartedNavigating", { frameId: "tab-1" });
      emit("Page.frameNavigated", { frame: { id: "tab-1" } });
      vi.setSystemTime(Date.now() + 10_000);
      return page;
    })).resolves.toBe(page);
    await expect(call("eval", async () => {
      emit("Page.frameStartedNavigating", { frameId: "tab-1" });
      vi.setSystemTime(Date.now() + 40_000);
      return page;
    })).resolves.toBe(page);
    expect(sent).not.toContain("Page.stopLoading");
  });
});
