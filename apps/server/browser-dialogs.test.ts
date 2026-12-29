import { describe, expect, it, vi } from "vite-plus/test";

import { BotDialogs, dialogAnswerOf, dialogNote, PageWatch, localDevToolsUrl, stoppedLoad, withoutInlineDialogAnswer, withoutDialogWarning } from "./browser-dialogs.ts";
import type { Cdp, CdpListeners } from "./browser-sites.ts";

async function watching(options?: { onAlert: (message: string) => void; closesAlertsAfterMs: number }) {
  let listeners: CdpListeners = {};
  const cdp: Cdp = { send: vi.fn(async () => ({})), close: vi.fn() };
  const changes: unknown[] = [];
  const watch = new PageWatch((dialog) => changes.push(dialog), options);
  await watch.start("ws://127.0.0.1:9222/devtools/browser/x", async (_url, _timeout, given) => { listeners = given; return cdp; });
  const emit = (method: string, params: Record<string, unknown>, sessionId?: string) => listeners.event?.({ method, params, sessionId });
  return { watch, cdp, changes, emit, closed: () => listeners.closed?.() };
}

describe("a browser's page dialogs", () => {
  it("connects only through this machine", () => {
    for (const url of ["ws://127.0.0.1:9222/devtools/browser/ab-12", "ws://127.0.0.1:41234/chat-1/0a1b/Ada", "ws://0.0.0.0:9222/devtools/browser/ab-12", "ws://localhost.:9222/devtools/browser/ab-12"]) expect(localDevToolsUrl(url)).toBe(url);
    for (const url of ["ws://browser.example.net:9222/devtools/browser/x", "ws://127.0.0.1.example.net:9222/x", "ws://localhost.example.net:9222/x", "http://127.0.0.1:9222/json", 9222, null]) {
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

  it("says what an alert said, and closes only one the engine leaves standing", async () => {
    vi.useFakeTimers();
    try {
      const said: string[] = [];
      const { cdp, emit } = await watching({ onAlert: (message) => said.push(message), closesAlertsAfterMs: 500 });
      const closed = () => vi.mocked(cdp.send).mock.calls.filter(([method]) => method === "Page.handleJavaScriptDialog").map(([, , session]) => session);
      emit("Page.javascriptDialogOpening", { type: "alert", message: "Saved" }, "page-1");
      emit("Page.javascriptDialogClosed", {}, "page-1");
      emit("Page.javascriptDialogOpening", { type: "confirm", message: "Delete it?" }, "page-1");
      emit("Page.javascriptDialogOpening", { type: "alert", message: "Welcome" }, "page-2");
      vi.advanceTimersByTime(499);
      expect(closed()).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(closed()).toEqual(["page-2"]);
      expect(said).toEqual(["Saved", "Welcome"]);
    } finally { vi.useRealTimers(); }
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
    expect(withoutInlineDialogAnswer({ name: "agent_browser_click", arguments: { selector: "#c", dialog: "accept" } })).toEqual({ name: "agent_browser_click", arguments: { selector: "#c" } });
  });

  function page() {
    let listeners: CdpListeners = {};
    const sent: string[] = [];
    const connect = async (_url: string, _timeout: number, given: CdpListeners): Promise<Cdp> => {
      listeners = given;
      return { send: async (method: string) => {
        sent.push(method);
        if (method === "Target.setAutoAttach") given.event?.({ method: "Target.attachedToTarget", params: { sessionId: "page-1", targetInfo: { type: "page" } } });
        if (method === "Page.handleJavaScriptDialog") {
          given.event?.({ method: "Page.javascriptDialogClosed", sessionId: "page-1", params: {} });
          closed();
        }
        return {};
      }, close: () => {} } as unknown as Cdp;
    };
    let closed = () => {};
    const asksAndIsAnswered = (type: string, message: string) => new Promise<void>((resolve) => {
      closed = resolve;
      listeners.event?.({ method: "Page.javascriptDialogOpening", sessionId: "page-1", params: { type, message, defaultPrompt: "" } });
    });
    return { dialogs: new BotDialogs(() => false, () => true, connect), devTools: async () => "ws://127.0.0.1:9222/devtools/browser/x", sent, asksAndIsAnswered };
  }

  it("is left to agent_browser_dialog when the bot answers with that, its text included", async () => {
    const { dialogs, devTools, sent, asksAndIsAnswered } = page();
    const done = { content: [{ type: "text", text: "ok" }] };
    await dialogs.during("s", { name: "agent_browser_snapshot", arguments: {} }, devTools, async () => done);
    void asksAndIsAnswered("prompt", "Your name?");
    const answer = { name: "agent_browser_dialog", arguments: { accept: true, promptText: "Ada" } };
    await expect(dialogs.during("s", answer, devTools, async () => done)).resolves.toBe(done);
    expect(sent).not.toContain("Page.handleJavaScriptDialog");
    expect(withoutInlineDialogAnswer(answer)).toEqual(answer);
  });

  it("is told to the bot for each question one click brought up", async () => {
    const { dialogs, devTools, asksAndIsAnswered } = page();
    const result = await dialogs.during("s", { name: "agent_browser_click", arguments: { selector: "#go" } }, devTools, async () => {
      for (const message of ["Delete it?", "Really?"]) await asksAndIsAnswered("confirm", message);
      return { content: [{ type: "text", text: "Clicked #go" }] };
    }) as { content: Array<{ text: string }> };
    expect(result.content[1]!.text).toContain('The page asked "Delete it?"');
    expect(result.content[1]!.text).toContain('The page asked "Really?"');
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
  function browser() {
    let stop: () => void = () => {};
    const stopped = new Promise<void>((resolve) => { stop = resolve; });
    const sent: string[] = [];
    const connect = async (_url: string, _timeout: number, listeners: CdpListeners): Promise<Cdp> => {
      return { send: vi.fn(async (method: string) => {
        sent.push(method);
        if (method === "Target.setAutoAttach") listeners.event?.({ method: "Target.attachedToTarget", params: { sessionId: "page-1", targetInfo: { type: "page" } } });
        if (method === "Page.stopLoading") stop();
        return {};
      }), close: vi.fn() } as unknown as Cdp;
    };
    const dialogs = new BotDialogs(() => false, () => true, connect);
    const devTools = async () => "ws://127.0.0.1:9222/devtools/browser/x";
    return { dialogs, devTools, stopped, sent };
  }

  it("is stopped, which frees the engine, and answered plainly", async () => {
    const { dialogs, devTools, stopped, sent } = browser();
    const navigation = () => stopped.then(() => ({ isError: true, content: [{ type: "text", text: "Navigation failed: net::ERR_ABORTED" }] }));
    const result = await dialogs.during("s", { name: "agent_browser_open", arguments: { url: "http://hang.test" } }, devTools, navigation, 50);
    expect(sent).toContain("Page.stopLoading");
    expect(stoppedLoad(result)).toBe(true);
    expect(result).toEqual({ isError: true, content: [{ type: "text", text: "The site did not answer within 0 s, so Tako stopped loading it; the browser is free for your next call. The site may be down or very slow: check it once more in a while, or use another source." }] });
    // agent-browser 0.45.1 gives up on an address itself, while the page goes on loading it and answers nothing
    const gaveUp = browser();
    const open = await gaveUp.dialogs.during("s", { name: "agent_browser_open", arguments: { url: "http://hang.test" } }, gaveUp.devTools, async () => ({ isError: true, content: [{ type: "text", text: "Timed out after 25000ms waiting for the page to start navigating" }] }));
    expect(gaveUp.sent).toContain("Page.stopLoading");
    expect(open).toMatchObject({ isError: true, content: [{ text: expect.stringMatching(/^The site did not answer within 25 s, so Tako stopped loading it/) }] });
    // a stopped back reads as if it had gone back: it is answered as stopped all the same
    const again = browser();
    const back = await again.dialogs.during("s", { name: "agent_browser_back", arguments: {} }, again.devTools, () => again.stopped.then(() => ({ content: [{ type: "text", text: "http://before.test/" }] })), 50);
    expect(stoppedLoad(back)).toBe(true);
  });

  it("is not stopped once its call has ended while the browser was still being reached", async () => {
    const { dialogs, sent } = browser();
    let reached: (url: string) => void = () => {};
    let lookedAgain: () => void = () => {};
    const looking = new Promise<void>((resolve) => { lookedAgain = resolve; });
    let looks = 0;
    const devTools = async () => {
      if (looks++ === 0) return null;
      lookedAgain();
      return new Promise<string>((resolve) => { reached = resolve; });
    };
    const page = { content: [{ type: "text", text: "Example" }] };
    await expect(dialogs.during("s", { name: "agent_browser_open", arguments: {} }, devTools, () => looking.then(() => page), 10)).resolves.toBe(page);
    dialogs.forget("s");
    reached("ws://127.0.0.1:9222/devtools/browser/x");
    await new Promise((resolve) => setImmediate(resolve));
    expect(sent).toEqual([]);
  });

  it("leaves a site that answers in time, and calls that do not navigate, alone", async () => {
    const { dialogs, devTools, sent } = browser();
    const page = { content: [{ type: "text", text: "Example" }] };
    await expect(dialogs.during("s", { name: "agent_browser_open", arguments: {} }, devTools, async () => page, 50)).resolves.toBe(page);
    await expect(dialogs.during("s", { name: "agent_browser_eval", arguments: {} }, devTools, () => new Promise((resolve) => setTimeout(() => resolve(page), 120)), 50)).resolves.toBe(page);
    expect(sent).not.toContain("Page.stopLoading");
  });
});
