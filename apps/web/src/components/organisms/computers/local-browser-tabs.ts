import type { PreviewStreamInput } from "@/lib/browser-stream-client";
import { localBrowserFixture } from "@/lib/local-browser";
import type { StripTab } from "./browser-strip";

export function tabsOf(value: unknown): StripTab[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((tab) => tab && typeof tab === "object" && typeof tab.tabId === "string"
    ? [{ tabId: tab.tabId, title: typeof tab.title === "string" ? tab.title : "", url: typeof tab.url === "string" ? tab.url : "", active: tab.active === true }]
    : []);
}

export function fixtureTabs(): StripTab[] | null {
  const tabs = localBrowserFixture()?.tabs;
  return tabs ? tabs.map((tab, at) => ({ tabId: `t${at + 1}`, title: tab.title, url: tab.url, active: at === 0 })) : null;
}

export function fixtureInput(tabs: readonly StripTab[], input: PreviewStreamInput): StripTab[] {
  const front = (id: string) => tabs.map((tab) => ({ ...tab, active: tab.tabId === id }));
  if (input.type === "tabSelect") return front(input.tabId);
  if (input.type === "tabNew") return [...tabs.map((tab) => ({ ...tab, active: false })), { tabId: `n${Date.now().toString(36)}`, title: "", url: input.url ?? "about:blank", active: true }];
  if (input.type === "tabClose") {
    const at = tabs.findIndex((tab) => tab.tabId === input.tabId);
    const rest = tabs.filter((tab) => tab.tabId !== input.tabId);
    if (!tabs[at]?.active || rest.length === 0) return rest;
    const next = rest[Math.min(at, rest.length - 1)]!;
    return rest.map((tab) => ({ ...tab, active: tab.tabId === next.tabId }));
  }
  if (input.type === "navigate") return tabs.map((tab) => (tab.active ? { ...tab, url: input.url, title: "" } : tab));
  return [...tabs];
}
