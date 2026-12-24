import type { Action, AppState } from "./store";
import { configOf } from "@/lib/device-facts";
import { hasOwnBrowser, hasOwnComputer } from "@/lib/place";
import { BOT_TAB, kindOf, restoredTab, tabId, type SideTab } from "@/components/right-side/tab-kinds";

const isAppTab = (tab: SideTab): boolean => kindOf(tab).belongsTo === "app";
const needsWide = (tab: SideTab): boolean => kindOf(tab).size === "wide";

export const NEW_PAGE = "new";
const BOT = tabId(BOT_TAB);

interface ChatSide {
  tabs: SideTab[];
  front: string;
  visited: string[];
  open: boolean;
  expanded: boolean;
}

export type SideSize = "narrow" | "wide";
export type Column = "sidebar" | "side";

export interface RightSide {
  chats: Record<string, ChatSide>;
  appTabs: SideTab[];
  appFront: string | null;
  size: SideSize;
  draggedWidths: Record<SideSize, number | null>;
  openedLast: Column;
}

export type SideAction =
  | { type: "openTab"; tab: SideTab }
  | { type: "frontTab"; id: string }
  | { type: "closeTab"; id: string }
  | { type: "orderTabs"; ids: string[] }
  | { type: "renameTab"; id: string; name: string }
  | { type: "expandSide"; expanded: boolean }
  | { type: "showSide" }
  | { type: "closeSide"; chatId?: string }
  | { type: "resizeSide"; size: SideSize; width: number | null }
  | { type: "openSidebar" };

const ACTIONS: Record<SideAction["type"], true> = {
  openTab: true, frontTab: true, closeTab: true, orderTabs: true, renameTab: true, expandSide: true, showSide: true, closeSide: true, resizeSide: true, openSidebar: true,
};
export const isSideAction = (action: { type: string }): action is SideAction => Object.hasOwn(ACTIONS, action.type);

export const emptyRightSide: RightSide = { chats: {}, appTabs: [], appFront: null, size: "narrow", draggedWidths: { narrow: null, wide: null }, openedLast: "side" };
const CLOSED: ChatSide = { tabs: [], front: BOT, visited: [], open: false, expanded: false };

const chatSide = (side: RightSide, chatId: string): ChatSide => side.chats[chatId] ?? CLOSED;
const withChat = (side: RightSide, chatId: string, change: Partial<ChatSide>): RightSide =>
  ({ ...side, chats: { ...side.chats, [chatId]: { ...chatSide(side, chatId), ...change } } });

export const sideShown = (side: RightSide, chatId: string): boolean => side.appFront !== null || chatSide(side, chatId).open;
export const chatTabs = (side: RightSide, chatId: string): SideTab[] => chatSide(side, chatId).tabs;
export const openTabs = (side: RightSide, chatId: string): SideTab[] => [BOT_TAB, ...chatTabs(side, chatId), ...side.appTabs];
/** A bot's work on one of the person's computers has one tab: its Browser tab when that is open, else its Computer tab. */
export const tabOfWork = (side: RightSide, botId: string): SideTab =>
  openTabs(side, botId).find((tab) => tab.kind === "browser" && tab.botId === botId) ?? { kind: "computer", botId };
const isOpen = (side: RightSide, chatId: string, id: string): boolean => openTabs(side, chatId).some((tab) => tabId(tab) === id);
const lastVisited = (side: RightSide, chatId: string): string => chatSide(side, chatId).visited.findLast((id) => isOpen(side, chatId, id)) ?? BOT;

export function frontId(side: RightSide, chatId: string): string {
  const { front } = chatSide(side, chatId);
  return side.appFront ?? (front === NEW_PAGE || isOpen(side, chatId, front) ? front : lastVisited(side, chatId));
}
export const frontTab = (side: RightSide, chatId: string): SideTab | undefined => openTabs(side, chatId).find((tab) => tabId(tab) === frontId(side, chatId));

export function placeTab({ bots, config }: Pick<AppState, "bots" | "config">, botId: string): SideTab | null {
  const bot = bots.find((one) => one.id === botId);
  if (!bot) return null;
  if (hasOwnComputer(bot, configOf(bot, config))) return { kind: "computer", botId, wake: true };
  return hasOwnBrowser(bot, configOf(bot, config)) ? { kind: "browser", botId } : null;
}

export function sideExpanded(side: RightSide, chatId: string): boolean {
  const front = frontTab(side, chatId);
  return chatSide(side, chatId).expanded && front !== undefined && kindOf(front).expands(front);
}

function bringToFront(side: RightSide, chatId: string, id: string): RightSide {
  const belongsToApp = side.appTabs.some((tab) => tabId(tab) === id);
  const { visited } = chatSide(side, chatId);
  return withChat({ ...side, appFront: belongsToApp ? id : null, openedLast: "side" }, chatId, {
    visited: id === NEW_PAGE ? visited : [...visited.filter((one) => one !== id), id],
    ...(belongsToApp ? {} : { front: id, open: true }),
  });
}

const putTab = (tabs: readonly SideTab[], tab: SideTab): SideTab[] =>
  tabs.some((one) => tabId(one) === tabId(tab)) ? tabs.map((one) => (tabId(one) === tabId(tab) ? tab : one)) : [...tabs, tab];

function addTab(side: RightSide, chatId: string, tab: SideTab): RightSide {
  if (tab.kind === "bot") return side;
  return isAppTab(tab) ? { ...side, appTabs: putTab(side.appTabs, tab) } : withChat(side, chatId, { tabs: putTab(chatTabs(side, chatId), tab) });
}

function closeTab(side: RightSide, chatId: string, id: string): RightSide {
  const others = (tabs: readonly SideTab[]) => tabs.filter((tab) => tabId(tab) !== id);
  const { tabs, visited, open } = chatSide(side, chatId);
  const closed = withChat({ ...side, appTabs: others(side.appTabs) }, chatId, { tabs: others(tabs), visited: visited.filter((one) => one !== id) });
  if (frontId(side, chatId) !== id) return closed;
  const next = lastVisited(closed, chatId);
  if (closed.appTabs.some((tab) => tabId(tab) === next)) return { ...closed, appFront: next };
  return withChat({ ...closed, appFront: null }, chatId, open ? { front: next } : {});
}

function closeHelperTabs(side: RightSide, threadId: string): RightSide {
  return Object.entries(side.chats).reduce((left, [chatId, { tabs }]) => {
    const tab = tabs.find((one) => one.kind === "helper" && one.threadId === threadId);
    return tab ? closeTab(left, chatId, tabId(tab)) : left;
  }, side);
}

function closeSide(side: RightSide, chatId: string): RightSide {
  return withChat({ ...side, appFront: null }, chatId, { open: false, expanded: false, ...(side.appFront ? { front: side.appFront } : {}) });
}

function showSide(side: RightSide, chatId: string): RightSide {
  return withChat(bringToFront(side, chatId, frontId(side, chatId)), chatId, { open: true });
}

const inOrder = (tabs: readonly SideTab[], ids: readonly string[]): SideTab[] =>
  [...tabs].sort((one, other) => ids.indexOf(tabId(one)) - ids.indexOf(tabId(other)));

export function reduceRightSide(side: RightSide, action: SideAction, chatId: string): RightSide {
  switch (action.type) {
    case "openTab": return bringToFront(addTab(side, chatId, action.tab), chatId, tabId(action.tab));
    case "frontTab": return bringToFront(side, chatId, action.id);
    case "closeTab": return closeTab(side, chatId, action.id);
    case "orderTabs": return withChat({ ...side, appTabs: inOrder(side.appTabs, action.ids) }, chatId, { tabs: inOrder(chatTabs(side, chatId), action.ids) });
    case "renameTab": return withChat(side, chatId, { tabs: chatTabs(side, chatId).map((tab) => ("name" in tab && tabId(tab) === action.id ? { ...tab, name: action.name } : tab)) });
    case "expandSide": return withChat(side, chatId, { expanded: action.expanded });
    case "showSide": return showSide(side, chatId);
    case "closeSide": return closeSide(side, action.chatId ?? chatId);
    case "resizeSide": return { ...side, draggedWidths: { ...side.draggedWidths, [action.size]: action.width } };
    case "openSidebar": return { ...side, openedLast: "sidebar" };
  }
}

export function sizeAfter(before: { side: RightSide; chatId: string }, after: { side: RightSide; chatId: string }, closedATab: boolean): SideSize {
  if (openTabs(after.side, after.chatId).some(needsWide)) return "wide";
  const noBotsYet = before.chatId === "";
  const stayedOnScreen = (noBotsYet || sideShown(before.side, before.chatId)) && sideShown(after.side, after.chatId);
  return stayedOnScreen && !closedATab ? before.side.size : "narrow";
}

export function forgetChat(side: RightSide, chatId: string): RightSide {
  const { [chatId]: _, ...chats } = side.chats;
  return { ...side, chats };
}

const KEY = "duskbot.rightSide.v1";

export function saveRightSide(side: RightSide): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(side, (field, value) => (field === "look" ? undefined : value)));
  } catch {
  }
}

const restoredTabs = (tabs: unknown): SideTab[] => (Array.isArray(tabs) ? tabs.flatMap((tab) => restoredTab(tab) ?? []) : []);
const restoredWidth = (width: unknown): number | null => (typeof width === "number" && Number.isFinite(width) ? width : null);

function restoredChat(saved: Partial<ChatSide>, appTabs: readonly SideTab[]): ChatSide {
  const tabs = restoredTabs(saved.tabs);
  const known = (id: unknown): id is string => id === BOT || [...tabs, ...appTabs].some((tab) => tabId(tab) === id);
  return { tabs, front: known(saved.front) ? saved.front : BOT, visited: (saved.visited ?? []).filter(known), open: saved.open === true, expanded: saved.expanded === true };
}

export function savedRightSide(): RightSide {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "null") as Partial<RightSide> | null;
    if (!saved) return emptyRightSide;
    const appTabs = restoredTabs(saved.appTabs);
    return {
      chats: Object.fromEntries(Object.entries(saved.chats ?? {}).map(([id, chat]) => [id, restoredChat(chat, appTabs)])),
      appTabs,
      appFront: appTabs.map(tabId).find((id) => id === saved.appFront) ?? null,
      size: saved.size === "wide" ? "wide" : "narrow",
      draggedWidths: { narrow: restoredWidth(saved.draggedWidths?.narrow), wide: restoredWidth(saved.draggedWidths?.wide) },
      openedLast: saved.openedLast === "sidebar" ? "sidebar" : "side",
    };
  } catch {
    return emptyRightSide;
  }
}

const mainThread = (state: AppState): string | undefined => state.bots.find((bot) => bot.id === state.selectedId)?.threadId;
const isBot = (state: AppState, id: string): boolean => state.bots.some((bot) => bot.id === id);

export function settleRightSide(before: AppState, after: AppState, action: Action): AppState {
  const { rightSide, selectedId: chatId } = after;
  const threadId = mainThread(after);
  if (!rightSide || !before.rightSide || (rightSide === before.rightSide && chatId === before.selectedId && threadId === mainThread(before))) return after;
  const side = threadId ? closeHelperTabs(rightSide, threadId) : rightSide;
  const size = sizeAfter({ side: before.rightSide, chatId: before.selectedId }, { side, chatId }, action.type === "closeTab" || side !== rightSide);
  return {
    ...after,
    rightSide: size === side.size ? side : { ...side, size },
    settingsOpen: isBot(after, chatId) ? sideShown(side, chatId) && frontId(side, chatId) === tabId(BOT_TAB) : after.settingsOpen,
  };
}

export function uncoverChat(state: AppState): RightSide | null {
  return state.rightSide && reduceRightSide(state.rightSide, { type: "expandSide", expanded: false }, state.selectedId);
}

export function withBotTab(state: AppState, botId: string, open: boolean): RightSide | null {
  if (!state.rightSide || !isBot(state, botId)) return state.rightSide;
  return reduceRightSide(state.rightSide, open ? { type: "openTab", tab: BOT_TAB } : { type: "closeSide" }, botId);
}
