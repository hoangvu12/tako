import { OwnDownloads } from "./own-downloads.ts";

type Fields = Record<string, unknown>;
interface CdpError { code: number; message: string }
export interface BotCommand { id: number; method: string; params?: Fields; sessionId?: string }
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

const REACHES_THE_WHOLE_BROWSER = new Set([
  "Network.getAllCookies",
  "Network.clearBrowserCookies",
  "Network.clearBrowserCache",
  "Page.setDownloadBehavior",
  "Storage.getCookies",
  "Storage.setCookies",
  "Storage.clearCookies",
]);

export interface BotConnectionDeps {
  bot: { id: string; name: string };
  userAgent: string;
  toBot(message: object): void;
  toBrowser(command: object): void;
}

/** One agent-browser connection: the browser as if it held only the bot's own tabs. */
export class BotConnection {
  readonly #deps: BotConnectionDeps;
  readonly #sessions = new Set<string>();
  readonly #pictured = new Set<string>();
  readonly #waiting = new Map<number, (answer: BrowserAnswer) => void>();
  readonly #downloads: OwnDownloads;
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
    if (bot !== undefined) {
      if (bot === this.#deps.bot.id) this.#deps.toBot(event);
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

  async #browserCall(method: string, params: Fields): Promise<Fields> {
    switch (method) {
      case "Browser.getVersion": {
        const { userAgent } = this.#deps;
        return { protocolVersion: "1.3", product: /Chrome\/[\d.]+/.exec(userAgent)?.[0] ?? "Chrome", userAgent, revision: "", jsVersion: "" };
      }
      case "Browser.setDownloadBehavior":
      case "Target.activateTarget":
        return {};
      case "Target.setDiscoverTargets":
        for (const targetInfo of await this.#ownTabs()) this.#deps.toBot({ method: "Target.targetCreated", params: { targetInfo } });
        return {};
      case "Target.getTargets":
        return { targetInfos: await this.#ownTabs() };
      case "Target.createTarget":
        return this.#ask(method, { url: params.url, group: this.#deps.bot.name });
      case "Target.attachToTarget": {
        await this.#requireOwn(params.targetId);
        const attached = await this.#ask(method, { targetId: params.targetId });
        this.#sessions.add(String(attached.sessionId));
        await this.#ask("Emulation.setFocusEmulationEnabled", { enabled: true }, String(attached.sessionId));
        return attached;
      }
      case "Target.detachFromTarget":
        if (this.#sessions.delete(String(params.sessionId))) await this.#ask(method, { sessionId: params.sessionId });
        return {};
      case "Target.closeTarget":
        await this.#requireOwn(params.targetId);
        return this.#ask(method, { targetId: params.targetId });
      default:
        throw new Refusal(`${method} is not available in the person's browser`);
    }
  }

  async #pageCall(method: string, params: Fields, sessionId: string): Promise<Fields> {
    if (!this.#sessions.has(sessionId)) throw new Refusal("Session with given id not found.");
    if (method === "Page.bringToFront") return {};
    if (REACHES_THE_WHOLE_BROWSER.has(method) || method.startsWith("Browser.") || (method.startsWith("Target.") && method !== "Target.setAutoAttach")) {
      throw new Refusal(`${method} would reach the person's other tabs`);
    }
    if (method === "Page.captureScreenshot") return this.#captureHiddenTab(params, sessionId);
    if (method === "Page.startScreencast") this.#pictured.add(sessionId);
    if (method === "Page.stopScreencast") this.#pictured.delete(sessionId);
    return this.#ask(method, params, sessionId);
  }

  // Chrome on Windows (159) gives a hidden tab no new frame to capture unless a screencast asks for one.
  async #captureHiddenTab(params: Fields, sessionId: string): Promise<Fields> {
    if (this.#pictured.has(sessionId)) return this.#ask("Page.captureScreenshot", params, sessionId);
    await this.#ask("Page.startScreencast", { format: "jpeg", quality: 1 }, sessionId);
    try {
      return await this.#ask("Page.captureScreenshot", params, sessionId);
    } finally {
      await this.#ask("Page.stopScreencast", {}, sessionId);
    }
  }
}
