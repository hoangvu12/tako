// agent-browser 0.45.1 answers a page's alert and beforeunload itself, but a confirm or prompt stays open and unseen in its
// headless Chrome, which holds every input to that page until it is answered. A second DevTools client sees and answers
// it; it must enable the Page domain before the dialog opens, since a page blocked by one answers nothing. On Windows
// alerts stay open too: agent-browser logs each one first, to a pipe nobody reads any more, and that ends its answering.
import { isDeepStrictEqual } from "node:util";
import { connectCdp, type Cdp, type CdpListeners } from "./browser-sites.ts";
import { BROWSER_DIALOG_TOOL } from "./browser-relayed-tools.ts";
import { answerJson } from "./browser-tool-shape.ts";

export interface PageDialog {
  type: "confirm" | "prompt";
  message: string;
  defaultValue: string;
}

interface PageEntry { title: string; url: string; canGoBack: boolean; canGoForward: boolean }

function currentEntry(answer: Record<string, unknown>): PageEntry {
  const { currentIndex, entries } = answer as { currentIndex: number; entries: Array<{ title: string; url: string }> };
  const firstRealPage = entries[0]!.url === "about:blank" ? 1 : 0;
  const { title, url } = entries[currentIndex]!;
  return { title, url, canGoBack: currentIndex > firstRealPage, canGoForward: currentIndex < entries.length - 1 };
}

/** Only what the engine drives through this machine is ever addressed. */
export function localDevToolsUrl(value: unknown): string | null {
  return typeof value === "string" && /^wss?:\/\/(?:127\.0\.0\.1|0\.0\.0\.0|localhost\.?|\[::1\]):\d+\//u.test(value) ? value : null;
}

const MESSAGE_LIMIT = 2_000;
type Open = { session: string; dialog: PageDialog } | null;

export class PageWatch {
  readonly #onChange: (dialog: PageDialog | null) => void;
  readonly #closesAlerts: boolean;
  readonly #onPage: (() => void) | undefined;
  #cdp: Cdp | null = null;
  #open: Open = null;
  #waiters = new Set<() => void>();
  #closed = false;
  #opened = 0;
  readonly #pages = new Map<string, { targetId: unknown; isLoading: boolean; entry?: PageEntry }>();

  constructor(onChange: (dialog: PageDialog | null) => void, { closesAlerts = false, onPage }: { closesAlerts?: boolean; onPage?: () => void } = {}) {
    this.#onChange = onChange;
    this.#closesAlerts = closesAlerts;
    this.#onPage = onPage;
  }

  get dialog(): PageDialog | null { return this.#open?.dialog ?? null; }
  get closed(): boolean { return this.#closed; }
  /** How many dialogs have opened since the watch began. */
  get opened(): number { return this.#opened; }

  async start(url: string, connect: (url: string, timeoutMs: number, listeners: CdpListeners) => Promise<Cdp> = connectCdp): Promise<void> {
    const cdp = await connect(url, 10_000, {
      event: ({ method, params, sessionId }) => {
        if (method === "Target.attachedToTarget" && (params?.targetInfo as { type?: unknown } | undefined)?.type === "page" && typeof params?.sessionId === "string") {
          const session = params.sessionId;
          this.#pages.set(session, { targetId: (params.targetInfo as { targetId?: unknown }).targetId, isLoading: false });
          void cdp.send("Page.enable", {}, session).catch(() => undefined).then(() => this.#readEntry(session));
        } else if ((method === "Page.frameNavigated" || method === "Page.navigatedWithinDocument") && sessionId) {
          void this.#readEntry(sessionId);
        } else if ((method === "Page.frameStartedLoading" || method === "Page.frameStoppedLoading") && sessionId) {
          this.#loads(sessionId, params?.frameId, method === "Page.frameStartedLoading");
        } else if (method === "Target.targetInfoChanged") {
          const { targetId } = params!.targetInfo as { targetId: unknown };
          for (const [session, page] of this.#pages) if (page.targetId === targetId) void this.#readEntry(session);
        } else if (method === "Page.javascriptDialogOpening" && this.#closesAlerts && (params?.type === "alert" || params?.type === "beforeunload")) {
          void cdp.send("Page.handleJavaScriptDialog", { accept: true }, sessionId).catch(() => undefined);
        } else if (method === "Page.javascriptDialogOpening" && sessionId && (params?.type === "confirm" || params?.type === "prompt")) {
          this.#set({ session: sessionId, dialog: {
            type: params.type,
            message: String(params.message ?? "").slice(0, MESSAGE_LIMIT),
            defaultValue: String(params.defaultPrompt ?? "").slice(0, MESSAGE_LIMIT),
          } });
        } else if ((method === "Page.javascriptDialogClosed" || method === "Target.detachedFromTarget") && this.#open && (sessionId ?? params?.sessionId) === this.#open.session) {
          this.#set(null);
        }
        if (method === "Target.detachedFromTarget" && typeof params?.sessionId === "string") this.#pages.delete(params.sessionId);
      },
      closed: () => this.close(),
    });
    if (this.#closed) { cdp.close(); return; }
    this.#cdp = cdp;
    await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  }

  #set(open: Open): void {
    if (open === null && this.#open === null) return;
    if (open) this.#opened += 1;
    this.#open = open;
    if (!open) { for (const done of this.#waiters) done(); this.#waiters.clear(); }
    this.#onChange(open?.dialog ?? null);
  }

  pageOf(targetId: unknown): PageEntry & { isLoading: boolean } | undefined {
    const page = [...this.#pages.values()].find((one) => one.targetId === targetId);
    return page?.entry && { ...page.entry, isLoading: page.isLoading };
  }

  readPages(): void {
    for (const session of this.#pages.keys()) void this.#readEntry(session);
  }

  #loads(session: string, frameId: unknown, isLoading: boolean): void {
    const page = this.#pages.get(session);
    if (!page || page.targetId !== frameId) return;
    page.isLoading = isLoading;
    this.#onPage?.();
    void this.#readEntry(session);
  }

  async #readEntry(session: string): Promise<void> {
    const page = this.#pages.get(session);
    if (!this.#onPage || !this.#cdp || !page) return;
    const entry = await this.#cdp.send("Page.getNavigationHistory", {}, session).then(currentEntry).catch(() => undefined);
    if (!entry || isDeepStrictEqual(entry, page.entry)) return;
    page.entry = entry;
    this.#onPage();
  }

  /** Stops every page's loading, as the browser's stop button does: a navigation waiting on a site that never answers
   * then fails, which frees the engine waiting on it. */
  async stopLoading(): Promise<void> {
    const cdp = this.#cdp;
    if (cdp) await Promise.all([...this.#pages.keys()].map((session) => cdp.send("Page.stopLoading", {}, session).catch(() => undefined)));
  }

  /** False when there was no dialog to answer, or the browser did not take the answer. */
  async answer(accept: boolean, promptText?: string): Promise<boolean> {
    const open = this.#open;
    if (!open || !this.#cdp) return false;
    try {
      await this.#cdp.send("Page.handleJavaScriptDialog", { accept, ...(promptText !== undefined && open.dialog.type === "prompt" ? { promptText } : {}) }, open.session);
    } catch { return false; }
    if (this.#open === open) this.#set(null);
    return true;
  }

  /** Resolves once no dialog is open, the watch stops, or `signal` aborts. */
  settled(signal?: AbortSignal): Promise<void> {
    if (!this.#open || this.#closed || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { this.#waiters.delete(done); signal?.removeEventListener("abort", done); resolve(); };
      this.#waiters.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#cdp?.close();
    this.#cdp = null;
    this.#pages.clear();
    this.#set(null);
  }
}

/** How the bot asked a call to answer a page question that call brings up: `dialog: "accept"`, with `promptText` for a
 * prompt. Anything else answers Cancel, so a "Delete this?" is never confirmed unless the bot said so. */
export interface DialogAnswer { accept: boolean; promptText?: string }

export function dialogAnswerOf(params: unknown): DialogAnswer {
  const args = (params as { arguments?: Record<string, unknown> } | null)?.arguments;
  const accept = args?.dialog === "accept" || args?.dialog === true;
  return { accept, ...(accept && typeof args?.promptText === "string" ? { promptText: args.promptText.slice(0, MESSAGE_LIMIT) } : {}) };
}

export function withoutInlineDialogAnswer(params: unknown): unknown {
  const record = params as { name?: unknown; arguments?: unknown } | null;
  const args = record?.arguments;
  if (record?.name === BROWSER_DIALOG_TOOL || !args || typeof args !== "object" || Array.isArray(args) || !("dialog" in args || "promptText" in args)) return params;
  const { dialog: _dialog, promptText: _promptText, ...rest } = args as Record<string, unknown>;
  return { ...record, arguments: rest };
}

/** What the bot is told after its call brought up a page question that Tako answered for it. */
export function dialogNote(dialog: PageDialog, answer: DialogAnswer): string {
  const asked = `The page asked ${JSON.stringify(dialog.message)} (a ${dialog.type} dialog)`;
  if (answer.accept) return `${asked} and Tako answered OK${dialog.type === "prompt" ? ` with ${JSON.stringify(answer.promptText ?? dialog.defaultValue)}` : ""}, as this call asked.`;
  return `${asked} and Tako answered Cancel so the page would not stay stuck, so it did not get a yes. To answer OK instead, make this same call again with "dialog": "accept"${dialog.type === "prompt" ? ' and "promptText": "your answer"' : ""}.`;
}

/** agent-browser 0.45.1 warns that a dialog is open and how to answer it, inside a JSON answer and after every answer;
 * once Tako answered the dialog that is no longer so. */
export function withoutDialogWarning(result: unknown): unknown {
  const content = (result as { content?: unknown } | null)?.content;
  if (!Array.isArray(content)) return result;
  return { ...result as object, content: content.map((part) => {
    const text = (part as { type?: unknown; text?: unknown } | null)?.type === "text" ? (part as { text: string }).text : null;
    const at = text?.lastIndexOf("\n\nwarning: A JavaScript ") ?? -1;
    if (at < 0) return part;
    const said = text!.slice(0, at);
    const json = answerJson(said)?.answer;
    if (json) delete json.warning;
    return { ...part as object, text: json ? JSON.stringify(json) : said };
  }) };
}

/** The DevTools address of a session's running browser, or null when it has none to watch. */
export type DevToolsOf = () => Promise<string | null>;
type Watched = { watch: PageWatch; call: (DialogAnswer & { asked: PageDialog[] }) | null };
type Connect = (url: string, timeoutMs: number, listeners: CdpListeners) => Promise<Cdp>;
const RETRY_MS = 15_000;
/** How long a back, forward or reload waits for a site before Tako stops loading it. */
const SITE_ANSWER_MS = 30_000;
/** agent-browser 0.45.1 gives an address 25 s to answer, but leaves Chrome loading it, and until that is stopped the page
 * answers no other call. */
const GAVE_UP = /^Timed out after (\d+)ms waiting for the page to start navigating/u;
const NAVIGATIONS: ReadonlySet<string> = new Set(["open", "back", "forward", "reload", "tab_new"].map((name) => `agent_browser_${name}`));

export const siteDidNotAnswer = (ms: number) =>
  `The site did not answer within ${Math.round(ms / 1_000)} s, so Tako stopped loading it; the browser is free for your next call. The site may be down or very slow: check it once more in a while, or use another source.`;
/** A navigation Tako stopped because its site never answered. */
export const stoppedLoad = (result: unknown): boolean =>
  (result as { isError?: unknown } | null)?.isError === true && String((result as { content?: Array<{ text?: unknown }> }).content?.[0]?.text ?? "").startsWith("The site did not answer within");

/**
 * A second DevTools client per browser, beside agent-browser 0.45.1's own. A confirm or prompt stays open in its headless
 * Chrome and holds the call that opened it, and every call after it, until the browser restarts, so a bot call's own
 * dialog is answered here; it must be watching before the dialog opens, and a person's dialog is never answered. And a
 * navigation to a site that accepts the connection and never answers holds the page, so its loading is stopped.
 */
export class BotDialogs {
  readonly #watched = new Map<string, Watched>();
  readonly #tried = new Map<string, number>();
  readonly #personHolds: (session: string) => boolean;
  readonly #connect: Connect | undefined;

  constructor(personHolds: (session: string) => boolean, connect?: Connect) {
    this.#personHolds = personHolds;
    this.#connect = connect;
  }

  async #watch(session: string, devTools: DevToolsOf, callIsOver?: () => boolean): Promise<Watched | null> {
    const open = () => { const watched = this.#watched.get(session); return watched && !watched.watch.closed ? watched : null; };
    const kept = open();
    if (kept) return kept;
    if (!callIsOver) {
      if ((this.#tried.get(session) ?? 0) > Date.now() - RETRY_MS) return null;
      this.#tried.set(session, Date.now());
    }
    const url = localDevToolsUrl(await devTools().catch(() => null));
    if (!url || callIsOver?.()) return null;
    const meanwhile = open();
    if (meanwhile) return meanwhile;
    this.#tried.delete(session);
    const entry: Watched = { watch: new PageWatch((dialog) => {
      const call = entry.call;
      if (!dialog || !call || this.#personHolds(session)) return;
      call.asked.push(dialog);
      void entry.watch.answer(call.accept, call.promptText);
    }, { closesAlerts: process.platform === "win32" }), call: null };
    this.#watched.set(session, entry);
    await entry.watch.start(url, this.#connect).catch(() => entry.watch.close());
    return entry.watch.closed ? null : entry;
  }

  /** Runs one bot call with its page questions answered as `params` asks, and a navigation stopped after `stopAfterMs`. */
  async during(session: string, params: unknown, devTools: DevToolsOf | null, run: () => Promise<unknown>, stopAfterMs = SITE_ANSWER_MS): Promise<unknown> {
    const name = (params as { name?: unknown } | null)?.name;
    const watched = devTools ? await this.#watch(session, devTools) : null;
    const call = { ...dialogAnswerOf(params), asked: [] as PageDialog[] };
    if (watched && name !== BROWSER_DIALOG_TOOL) {
      watched.call = call;
      const open = watched.watch.dialog;
      if (open && !this.#personHolds(session)) { call.asked.push(open); void watched.watch.answer(call.accept, call.promptText); }
    }
    let stoppedAfter = 0;
    let over = false;
    // the first open is what starts the browser, so its DevTools address is looked up only once it runs
    const stop = async (waitedMs: number) => {
      const watching = watched ?? (devTools && await this.#watch(session, devTools, () => over));
      if (over || !watching || this.#personHolds(session)) return;
      stoppedAfter = waitedMs;
      await watching.watch.stopLoading();
    };
    const timer = devTools && typeof name === "string" && NAVIGATIONS.has(name) ? setTimeout(() => void stop(stopAfterMs), stopAfterMs) : null;
    try {
      const result = await run();
      const gaveUp = GAVE_UP.exec(String((result as { content?: Array<{ text?: unknown }> } | null)?.content?.[0]?.text ?? ""));
      if (gaveUp) await stop(Number(gaveUp[1]));
      // agent-browser 0.45.1 answers a stopped back or forward as if it had gone there, naming the page it stayed on
      if (stoppedAfter) return { isError: true, content: [{ type: "text", text: siteDidNotAnswer(stoppedAfter) }] };
      if (!watched && (name === "agent_browser_open" || name === "agent_browser_tab_new")) this.#tried.delete(session);
      return call.asked.length ? withNote(withoutDialogWarning(result), call.asked.map((dialog) => dialogNote(dialog, call)).join("\n")) : result;
    } finally {
      over = true;
      if (timer) clearTimeout(timer);
      if (watched?.call === call) watched.call = null;
    }
  }

  forget(session: string): void {
    this.#watched.get(session)?.watch.close();
    this.#watched.delete(session);
    this.#tried.delete(session);
  }
}

function withNote(result: unknown, note: string): unknown {
  const content = (result as { content?: unknown } | null)?.content;
  return Array.isArray(content) ? { ...result as object, content: [...content, { type: "text", text: note }] } : result;
}
