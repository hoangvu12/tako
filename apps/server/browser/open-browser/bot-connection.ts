import { z } from "zod";

import { OwnDownloads } from "./own-downloads.ts";

type Fields = Record<string, unknown>;
interface CdpError { code: number; message: string }
export const botCommand = z.object({ id: z.number().int(), method: z.string(), params: z.record(z.string(), z.unknown()).optional(), sessionId: z.string().optional() });
export type BotCommand = z.output<typeof botCommand>;
export interface BrowserAnswer { id: number; result?: Fields; error?: CdpError }
/** `bot` is set on what happens to a tab, and names the tab's owner; the rest belongs to a page's session. */
export interface BrowserEvent { method: string; params: Fields; sessionId?: string; bot?: string }

class Refusal extends Error {
  readonly code: number;
  constructor(message: string, code = -32601) {
    super(message);
    this.code = code;
  }
}

/** Security: what agent-browser 0.45.1 sends to a page for the tools bots have, and what the dialog watch adds. Anything
 * else is refused, above all what reads or changes the person's cookies, storage or other tabs. */
const PAGE_METHODS = new Set([
  "Accessibility.enable", "Accessibility.getFullAXTree",
  "DOM.describeNode", "DOM.enable", "DOM.getBoxModel", "DOM.getContentQuads", "DOM.getFrameOwner", "DOM.getNodeForLocation", "DOM.resolveNode", "DOM.setFileInputFiles",
  "Emulation.setFocusEmulationEnabled",
  "Input.dispatchKeyEvent", "Input.dispatchMouseEvent", "Input.insertText",
  "Network.enable",
  "Page.addScriptToEvaluateOnNewDocument", "Page.captureScreenshot", "Page.createIsolatedWorld", "Page.enable", "Page.getFrameTree", "Page.getLayoutMetrics",
  "Page.getNavigationHistory", "Page.handleJavaScriptDialog", "Page.navigate", "Page.navigateToHistoryEntry", "Page.reload", "Page.removeScriptToEvaluateOnNewDocument",
  "Page.screencastFrameAck", "Page.setWebLifecycleState", "Page.startScreencast", "Page.stopLoading", "Page.stopScreencast",
  "Runtime.callFunctionOn", "Runtime.disable", "Runtime.enable", "Runtime.evaluate", "Runtime.releaseObject", "Runtime.releaseObjectGroup", "Runtime.runIfWaitingForDebugger",
  "Target.setAutoAttach",
]);

function onlyWeb(address: unknown): void {
  const { protocol = "", href = "" } = URL.parse(String(address)) ?? {};
  if (!["http:", "https:"].includes(protocol) && href !== "about:blank") throw new Refusal("In the person's browser you can open web addresses only: http and https.");
}

export interface BotConnectionDeps {
  bot: { id: string; name: string };
  userAgent: string;
  toBot(message: object): void;
  toBrowser(command: object): void;
  /** Ends this connection after what was sent to the bot. */
  end(): void;
  /** Ends every connection of the bot, whatever its program is waiting for on them. */
  endAll(): void;
}

/** One agent-browser connection: the browser as if it held only the bot's own tabs. */
export class BotConnection {
  readonly #deps: BotConnectionDeps;
  readonly #sessions = new Set<string>();
  readonly #pictured = new Set<string>();
  readonly #photosUnderWay = new Map<string, number>();
  readonly #waiting = new Map<number, (answer: BrowserAnswer) => void>();
  readonly #downloads: OwnDownloads;
  #attachesNewTabs = false;
  #lastId = 0;

  constructor(deps: BotConnectionDeps) {
    this.#deps = deps;
    this.#downloads = new OwnDownloads((event) => deps.toBot(event));
  }

  async fromBot({ id, method, params = {}, sessionId }: BotCommand): Promise<void> {
    const about = sessionId === undefined ? {} : { sessionId };
    try {
      const result = sessionId === undefined ? await this.#browserCall(method, params) : await this.#pageCall(method, params, sessionId);
      this.#deps.toBot({ id, result, ...about });
    } catch (error) {
      const { code = -32000, message } = error as Partial<CdpError>;
      this.#deps.toBot({ id, error: { code, message }, ...about });
    }
  }

  fromBrowser(message: BrowserAnswer | BrowserEvent): void {
    if ("id" in message) {
      this.#waiting.get(message.id)?.(message);
      this.#waiting.delete(message.id);
      return;
    }
    const { bot, ...event } = message;
    if (event.method.startsWith("Browser.download")) return this.#downloads.browserReported(event);
    if (event.method === "Tako.stopped") {
      this.#deps.toBot(event);
      // agent-browser 0.45.1 gives up a wait when its connection ends, but not when only the page is detached.
      return this.#deps.end();
    }
    if (bot !== undefined) {
      if (bot !== this.#deps.bot.id) return;
      this.#deps.toBot(event);
      if (event.method === "Target.targetCreated" && this.#attachesNewTabs) this.#attachAndTell(event.params.targetInfo as Fields).catch(() => {});
      return;
    }
    if (!this.#sessions.has(event.sessionId ?? String(event.params.sessionId))) return;
    if (event.method === "Page.downloadWillBegin") return this.#downloads.pageBegan(String(event.params.url));
    if (event.method === "Page.screencastFrame" && !this.#pictured.has(event.sessionId!)) return;
    if (event.method === "Target.attachedToTarget") this.#sessions.add(String(event.params.sessionId));
    if (event.method === "Target.detachedFromTarget") {
      this.#sessions.delete(String(event.params.sessionId));
      this.#pictured.delete(String(event.params.sessionId));
    }
    this.#deps.toBot(event);
  }

  #ask(method: string, params: Fields = {}, sessionId?: string): Promise<Fields> {
    const id = ++this.#lastId;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, ({ result, error }) => (error ? reject(Object.assign(new Error(error.message), { code: error.code })) : resolve(result ?? {})));
      this.#deps.toBrowser({ id, method, params, sessionId, bot: this.#deps.bot.id });
    });
  }

  async #ownTabs(): Promise<Fields[]> {
    return (await this.#ask("Target.getTargets")).targetInfos as Fields[];
  }

  async #requireOwn(targetId: unknown): Promise<void> {
    if (!(await this.#ownTabs()).some((tab) => tab.targetId === targetId)) throw new Refusal("No target with given id found", -32602);
  }

  async #attach(targetId: unknown): Promise<Fields> {
    const attached = await this.#ask("Target.attachToTarget", { targetId });
    this.#sessions.add(String(attached.sessionId));
    await this.#ask("Emulation.setFocusEmulationEnabled", { enabled: true }, String(attached.sessionId));
    return attached;
  }

  async #attachAndTell(targetInfo: Fields): Promise<void> {
    const { sessionId } = await this.#attach(targetInfo.targetId);
    this.#deps.toBot({ method: "Target.attachedToTarget", params: { sessionId, targetInfo, waitingForDebugger: false } });
  }

  async #browserCall(method: string, params: Fields): Promise<Fields> {
    switch (method) {
      case "Browser.getVersion": {
        const { userAgent } = this.#deps;
        return { protocolVersion: "1.3", product: /Chrome\/[\d.]+/.exec(userAgent)?.[0] ?? "Chrome", userAgent, revision: "", jsVersion: "" };
      }
      case "Browser.setDownloadBehavior":
      case "Target.activateTarget":
        return {};
      case "Browser.close":
        this.#deps.endAll();
        return {};
      case "Target.setDiscoverTargets":
        for (const targetInfo of await this.#ownTabs()) this.#deps.toBot({ method: "Target.targetCreated", params: { targetInfo } });
        return {};
      case "Target.getTargets":
        return { targetInfos: await this.#ownTabs() };
      case "Target.createTarget":
        onlyWeb(params.url);
        return this.#ask(method, { url: params.url, group: this.#deps.bot.name });
      case "Target.setAutoAttach":
        this.#attachesNewTabs = params.autoAttach === true;
        if (this.#attachesNewTabs) for (const tab of await this.#ownTabs()) await this.#attachAndTell(tab);
        return {};
      case "Target.attachToTarget":
        await this.#requireOwn(params.targetId);
        return this.#attach(params.targetId);
      case "Target.detachFromTarget":
        if (this.#sessions.delete(String(params.sessionId))) await this.#ask(method, { sessionId: params.sessionId });
        return {};
      case "Target.closeTarget":
        await this.#requireOwn(params.targetId);
        return this.#ask(method, { targetId: params.targetId });
      case "Tako.closeAddresses":
        return this.#ask(method, { ports: params.ports, hosts: params.hosts });
      case "Tako.stop":
        return this.#ask(method);
      default:
        throw new Refusal(`${method} is not available in the person's browser`);
    }
  }

  async #pageCall(method: string, params: Fields, sessionId: string): Promise<Fields> {
    if (!this.#sessions.has(sessionId)) throw new Refusal("Session with given id not found.");
    if (method === "Page.bringToFront") return {};
    if (!PAGE_METHODS.has(method)) throw new Refusal(`${method} is not available in the person's browser`);
    if (method === "Page.navigate") onlyWeb(params.url);
    if (method === "Page.captureScreenshot") return this.#photograph(params, sessionId);
    if (method === "Page.startScreencast") return this.#showToView(params, sessionId);
    if (method === "Page.stopScreencast") {
      this.#pictured.delete(sessionId);
      if (this.#photosUnderWay.has(sessionId)) return {};
    }
    return this.#ask(method, params, sessionId);
  }

  async #showToView(params: Fields, sessionId: string): Promise<Fields> {
    const photosScreencastRuns = this.#photosUnderWay.has(sessionId) && !this.#pictured.has(sessionId);
    this.#pictured.add(sessionId);
    // Chrome refuses a second screencast on a page. The photo gets its frame from the view's.
    const [, started] = await Promise.all([photosScreencastRuns && this.#ask("Page.stopScreencast", {}, sessionId), this.#ask("Page.startScreencast", params, sessionId)]);
    return started;
  }

  // Chrome on Windows (159) gives a hidden tab no new frame to capture unless a screencast asks for one.
  async #photograph(params: Fields, sessionId: string): Promise<Fields> {
    const othersUnderWay = this.#photosUnderWay.get(sessionId) ?? 0;
    this.#photosUnderWay.set(sessionId, othersUnderWay + 1);
    try {
      if (!othersUnderWay && !this.#pictured.has(sessionId)) await this.#ask("Page.startScreencast", { format: "jpeg", quality: 1 }, sessionId);
      return await this.#ask("Page.captureScreenshot", params, sessionId);
    } finally {
      const left = this.#photosUnderWay.get(sessionId)! - 1;
      if (left) this.#photosUnderWay.set(sessionId, left);
      else {
        this.#photosUnderWay.delete(sessionId);
        if (!this.#pictured.has(sessionId)) await this.#ask("Page.stopScreencast", {}, sessionId);
      }
    }
  }
}
