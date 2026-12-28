import { act, createElement, useSyncExternalStore } from "react";
import { onTestFinished, vi } from "vite-plus/test";

import { Sidebar } from "@/components/organisms/sidebar/Sidebar";
import { setLocale } from "@/lib/i18n";
import { setPinnedCircleOrder, setSidebarDensity } from "@/lib/sidebar-preferences";
import { userSectionId } from "@/lib/sidebar-layout";
import { PHONE_LAYOUT } from "@/lib/use-media-query";
import { forgetOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { mounted } from "./mounted";

const SESSIONS = {
  owner: { kind: "loopback" },
  chatOnly: { kind: "session", id: "s", label: "Staff laptop", scopes: ["client"], expiresAt: Date.now() + 3_600_000 },
};

export const sidebarBot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, threadId: `${id}-thread`, name: id, title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "fake", model: "m" }, messages: [], ...extra,
});

export interface SidebarPageAsked {
  phone?: boolean;
  avatars?: boolean;
  session?: keyof typeof SESSIONS;
  saved?: Record<string, string>;
  answer?: (request: { path: string; method: string; body: unknown }) => object;
}

export async function sidebarPage(given: Partial<AppState>, { phone = false, avatars = false, session = "owner", saved = {}, answer = () => ({}) }: SidebarPageAsked = {}) {
  let state: AppState = { ...initialState, connected: true, hydrated: true, ...given };
  const watching = new Set<() => void>();
  const actions: Action[] = [];
  const changes: Array<{ path: string; method: string; body: unknown }> = [];
  const storage = new Map(Object.entries(saved));
  const put = (next: AppState) => { state = next; for (const redraw of watching) redraw(); };
  const dispatch = (action: Action) => { actions.push(action); put(reducer(state, action)); };

  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  });
  let narrow = phone;
  const widthListeners = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return narrow && query === PHONE_LAYOUT; },
    media: query,
    addEventListener: (_: string, listener: () => void) => void widthListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => void widthListeners.delete(listener),
  }));
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    if (path === "/api/auth/session") return Response.json(SESSIONS[session]);
    const request = { path: String(path), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
    if (request.method !== "GET") changes.push(request);
    return Response.json(answer(request));
  });
  setLocale("en");
  setPinnedCircleOrder([]);
  setSidebarDensity(avatars ? "icons" : "comfortable");
  forgetOwnerOrAdmin();
  onTestFinished(() => {
    setLocale("en");
    setPinnedCircleOrder([]);
    setSidebarDensity("comfortable");
    vi.unstubAllGlobals();
  });

  function Page() {
    const shown = useSyncExternalStore((redraw) => { watching.add(redraw); return () => watching.delete(redraw); }, () => state);
    return createElement(BotEditorStore, {
      value: { state: shown, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
      children: createElement(Sidebar, { beside: 300, open: true, onClose: () => {} }),
    });
  }
  const page = await mounted(createElement(Page));
  await act(async () => { await new Promise((settled) => setTimeout(settled, 0)); });

  const aside = page.find("aside");
  const all = <E extends HTMLElement>(selector: string, within: ParentNode = aside) => [...within.querySelectorAll<E>(selector)];
  const ids = (within: ParentNode = aside) => all("[data-sidebar-bot-row]", within).map((row) => row.dataset.sidebarBotRow!);
  const row = (id: string) => page.find(`[data-sidebar-bot-row="${id}"]`);
  const section = (name: string) => aside.querySelector<HTMLElement>(`[data-sidebar-section-id="${userSectionId(name)}"]`);
  const button = (name: string, within: ParentNode = aside) =>
    all("button", within).find((one) => (one.getAttribute("aria-label") ?? one.textContent?.trim()) === name);
  const rightClick = (target: HTMLElement) => act(async () => { target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })); });
  const menuItems = () => all("[role=menu] [role^=menuitem]", document);

  return {
    ...page,
    actions,
    changes,
    storage,
    all,
    ids,
    row,
    section,
    button,
    state: () => state,
    narrowTo: (isPhone: boolean) => act(async () => { narrow = isPhone; widthListeners.forEach((listener) => listener()); }),
    update: (next: (current: AppState) => AppState) => act(async () => put(next(state))),
    tiles: () => all("[data-sidebar-tile]").map((tile) => tile.dataset.sidebarBotRow!),
    rows: () => all("[data-sidebar-bot-row]:not([data-sidebar-tile])").map((one) => one.dataset.sidebarBotRow!),
    headings: () => all("[data-sidebar-section-id] [data-section]").map((heading) => heading.dataset.section!),
    heading: (name: string) => page.find(`[data-section="${name}"]`),
    pressButton: async (name: string, within?: ParentNode) => page.press(button(name, within)!),
    menuOf: async (target: HTMLElement) => { await rightClick(target); return menuItems().map((item) => item.textContent?.trim()); },
    choose: async (name: string) => page.press(menuItems().find((item) => item.textContent?.trim() === name)!),
    question: () => document.querySelector<HTMLElement>("[role=alertdialog]"),
  };
}
