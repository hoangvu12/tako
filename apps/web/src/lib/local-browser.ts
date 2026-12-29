export interface ClosedTabView {
  title: string;
  url: string;
  image: string | null;
}

export interface LocalBrowserState {
  open: boolean;
  unreachable?: boolean;
  closed: { at: number; tabs: ClosedTabView[] } | null;
}

export type LocalBrowserFixture = LocalBrowserState & { tabs?: ClosedTabView[] };
let fixture: LocalBrowserFixture | null = null;
export function setLocalBrowserFixture(next: LocalBrowserFixture | null): void { fixture = next; }
export const localBrowserFixture = (): LocalBrowserFixture | null => fixture;

export function recentPath(botId: string, threadId: string | undefined, index?: number): string {
  const query = threadId ? `?threadId=${encodeURIComponent(threadId)}` : "";
  return `/api/bots/${encodeURIComponent(botId)}/browser/recent${index === undefined ? "" : `/${index}`}${query}`;
}

export function parseLocalBrowser(value: unknown, botId: string, threadId: string | undefined): LocalBrowserState {
  const reply = value as { open?: unknown; unreachable?: unknown; closed?: { at?: unknown; tabs?: unknown } | null } | null;
  const at = reply?.closed?.at;
  const tabs = Array.isArray(reply?.closed?.tabs) ? reply.closed.tabs : [];
  const closed = typeof at === "number" && tabs.length > 0 ? {
    at,
    tabs: tabs.flatMap((tab: { title?: unknown; url?: unknown; image?: unknown }, index: number) => typeof tab?.url === "string"
      ? [{ title: typeof tab.title === "string" ? tab.title : "", url: tab.url, image: tab.image === true ? `${recentPath(botId, threadId, index)}${threadId ? "&" : "?"}at=${at}` : null }]
      : []),
  } : null;
  return { open: reply?.open === true, ...(reply?.unreachable === true ? { unreachable: true } : {}), closed };
}

export interface KeptView {
  tabs?: readonly { tabId: string; title: string; url: string; active: boolean }[];
  frame?: string;
}
const MOST_KEPT_VIEWS = 24;
const keptViews = new Map<string, KeptView>();
export const keptKey = (botId: string, threadId: string | undefined) => `${botId}\n${threadId ?? ""}`;
export function keptView(key: string): KeptView { return keptViews.get(key) ?? {}; }
export function shownPagePicture(): string | null {
  return document.querySelector<HTMLCanvasElement>('[data-local-browser-surface="painted"] canvas')?.toDataURL("image/jpeg", 0.8) ?? null;
}
export function keepView(key: string, patch: KeptView): void {
  keptViews.set(key, { ...keptViews.get(key), ...patch });
  if (keptViews.size > MOST_KEPT_VIEWS) keptViews.delete(keptViews.keys().next().value!);
}

export function siteOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/** agent-browser names a page without a title by its address. */
export function pageTitle(title: string, url: string): string {
  const trimmed = title.trim();
  const bare = (value: string) => value.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
  return trimmed && bare(trimmed) !== bare(url) && bare(trimmed) !== siteOf(url) ? trimmed : "";
}

export function blankPage(url: string): boolean {
  const bare = url.trim().toLowerCase();
  return !bare || bare === "about:blank" || bare.startsWith("chrome://newtab") || bare.startsWith("chrome://new-tab-page") || bare.startsWith("chrome-search://");
}

export function tabLetter(title: string, url: string): string {
  const source = siteOf(url) || title;
  return (source.match(/[\p{L}\p{N}]/u)?.[0] ?? "·").toUpperCase();
}

export function browserHeadline({ busy, turnStartedAt, actedAt }: { busy: boolean; turnStartedAt: number | undefined; actedAt: number | null }): "browsing" | "open" {
  return busy && actedAt !== null && actedAt >= (turnStartedAt ?? 0) ? "browsing" : "open";
}

export function closePath(botId: string, threadId: string | undefined): string {
  const query = threadId ? `?threadId=${encodeURIComponent(threadId)}` : "";
  return `/api/bots/${encodeURIComponent(botId)}/browser/close${query}`;
}
