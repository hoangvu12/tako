// Each conversation's pages live in tabs of their own in the bot's one browser, named by an agent-browser tab label, so the
// tie survives a server restart and the live view can say which chat a tab belongs to. agent-browser 0.45.1: tab_new takes a
// label, tab_switch and tab_close take a label or CDP target id as `tab`, the live stream's tabs carry `label`, and the
// last tab cannot be closed.

import { CarriedRefs } from "./browser/agent-browser-refs.ts";

const PREFIX = "chat-";
// agent-browser 0.45.1 refuses a tab label outside [A-Za-z][A-Za-z0-9_-]*.
const EXTRA = "__";
const THREAD_ID = /^[\w-]{1,128}$/u;

export type TabRpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ListedTab { targetId: string; label: string | null; url: string; title: string; active: boolean }

export interface ClosedThreadTab { title: string; url: string; image: Buffer | null }

export function threadTabLabel(threadId: string, extra?: string): string {
  return PREFIX + threadId + (extra ? EXTRA + extra : "");
}

export function threadOfTabLabel(label: unknown): string | null {
  if (typeof label !== "string" || !label.startsWith(PREFIX)) return null;
  const threadId = label.slice(PREFIX.length).split(EXTRA, 1)[0]!;
  return THREAD_ID.test(threadId) ? threadId : null;
}

export function frontTarget(tabs: unknown): string | undefined {
  const front = Array.isArray(tabs) ? tabs.find((tab) => tab?.active === true) as { targetId?: unknown } | undefined : undefined;
  return typeof front?.targetId === "string" ? front.targetId : undefined;
}

function engineData(result: unknown): Record<string, unknown> | null {
  const response = (result as { structuredContent?: { response?: { success?: unknown; data?: unknown } } } | null)?.structuredContent?.response;
  return response?.success === true && response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : null;
}

export function listedTabs(result: unknown): ListedTab[] | null {
  const tabs = engineData(result)?.tabs;
  if (!Array.isArray(tabs)) return null;
  return tabs.flatMap((value) => {
    const tab = value as Record<string, unknown> | null;
    if (!tab || typeof tab.tabId !== "string" || typeof tab.targetId !== "string" || (tab.type !== undefined && tab.type !== "page")) return [];
    return [{ targetId: tab.targetId, label: typeof tab.label === "string" ? tab.label : null, url: typeof tab.url === "string" ? tab.url : "",
      title: typeof tab.title === "string" ? tab.title : "", active: tab.active === true }];
  });
}

const succeeded = (result: unknown): boolean => engineData(result) !== null;

async function lastScreen(tab: ListedTab, rpc: TabRpc): Promise<Buffer | null> {
  if (!succeeded(await rpc("agent_browser_tab_switch", { tab: tab.targetId }).catch(() => null))) return null;
  const result = await rpc("agent_browser_screenshot", { format: "jpeg", quality: 70 }).catch(() => null);
  const content = (result as { isError?: boolean; content?: unknown } | null)?.isError ? null : (result as { content?: unknown } | null)?.content;
  const image = Array.isArray(content) ? content.find((part) => part?.type === "image" && typeof part.data === "string" && part.data.length > 0) as { data: string } | undefined : undefined;
  return image ? Buffer.from(image.data, "base64") : null;
}

const TAB_TOOLS = new Set(["agent_browser_tab_new", "agent_browser_tab_list", "agent_browser_tab_switch", "agent_browser_tab_close", "agent_browser_close"]);

type OpenerOf = (session: string, targetId: string) => string | undefined;

export class ThreadTabs {
  readonly #openerOf: OpenerOf;
  readonly #front = new Map<string, string>();
  readonly #last = new Map<string, string>();
  readonly refs = new CarriedRefs();

  constructor(openerOf: OpenerOf) {
    this.#openerOf = openerOf;
  }

  #threadOf(session: string, tabs: ListedTab[], tab: ListedTab): string | null {
    if (tab.label !== null) return threadOfTabLabel(tab.label);
    for (let opener = this.#openerOf(session, tab.targetId); opener; opener = this.#openerOf(session, opener)) {
      const label = tabs.find(({ targetId }) => targetId === opener)?.label;
      if (label) return threadOfTabLabel(label);
    }
    return null;
  }

  labelNewTab(threadId: string, args: Record<string, unknown>): Record<string, unknown> {
    return { ...args, label: threadTabLabel(threadId, Date.now().toString(36)) };
  }

  async front(session: string, turn: { threadId: string; generation: string }, tool: string, rpc: TabRpc): Promise<void> {
    if (TAB_TOOLS.has(tool)) return;
    const key = `${turn.threadId}:${turn.generation}`;
    const label = threadTabLabel(turn.threadId);
    const lastOf = (threadId: string) => `${session}\u0000${threadId}`, last = lastOf(turn.threadId);
    const tabs = listedTabs(await rpc("agent_browser_tab_list", {}).catch(() => null));
    if (tabs) {
      const active = tabs.find((tab) => tab.active);
      const inFront = active && this.#threadOf(session, tabs, active);
      if (inFront) this.#last.set(lastOf(inFront), active.targetId);
      if (inFront === turn.threadId) {
        this.#front.set(session, key);
        return;
      }
      const own = tabs.find((tab) => tab.targetId === this.#last.get(last) && this.#threadOf(session, tabs, tab) === turn.threadId) ?? tabs.find((tab) => tab.label === label);
      if (own && succeeded(await rpc("agent_browser_tab_switch", { tab: own.targetId }).catch(() => null))) {
        this.#last.set(last, own.targetId);
        this.#front.set(session, key);
        await this.refs.restore(session, turn.threadId, (args) => rpc("agent_browser_snapshot", args));
        return;
      }
    } else {
      if (this.#front.get(session) === key) return;
      if (succeeded(await rpc("agent_browser_tab_switch", { tab: label }).catch(() => null))) {
        this.#front.set(session, key);
        await this.refs.restore(session, turn.threadId, (args) => rpc("agent_browser_snapshot", args));
        return;
      }
    }
    if (tool !== "agent_browser_open") return;
    if (succeeded(await rpc("agent_browser_tab_new", { label }).catch(() => null))) {
      this.#front.set(session, key);
      this.#last.delete(last);
      const [startingTab, ...others] = tabs ?? [];
      if (startingTab?.url === "about:blank" && startingTab.label === null && !others.length) await rpc("agent_browser_tab_close", { tab: startingTab.targetId }).catch(() => null);
    }
  }

  async close(session: string, threadId: string, rpc: TabRpc): Promise<{ closed: ClosedThreadTab[] }> {
    const tabs = listedTabs(await rpc("agent_browser_tab_list", {}));
    if (!tabs) return { closed: [] };
    const owned = tabs.filter((tab) => this.#threadOf(session, tabs, tab) === threadId);
    if (!owned.length) return { closed: [] };
    const pictured: Array<ListedTab & { image: Buffer | null }> = [];
    for (const tab of owned) pictured.push({ ...tab, image: await lastScreen(tab, rpc) });
    if (owned.length === tabs.length) await rpc("agent_browser_tab_new", {});
    const closed: ClosedThreadTab[] = [];
    for (const tab of pictured) {
      if (succeeded(await rpc("agent_browser_tab_close", { tab: tab.targetId }).catch(() => null))) closed.push({ title: tab.title, url: tab.url, image: tab.image });
    }
    if (this.#front.get(session)?.startsWith(`${threadId}:`)) this.#front.delete(session);
    this.#last.delete(`${session}\u0000${threadId}`);
    this.refs.forgetThread(session, threadId);
    return { closed };
  }

  forget(session: string): void {
    this.#front.delete(session);
    for (const key of this.#last.keys()) if (key.startsWith(`${session}\u0000`)) this.#last.delete(key);
    this.refs.forget(session);
  }
}
