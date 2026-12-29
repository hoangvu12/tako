import { useState } from "react";
import { departmentNames } from "@/components/organisms/sidebar/bot-sections";
import { pinnedBotIds, sectionsInPlace, sidebarOrder } from "@/components/organisms/sidebar/sidebar-order";
import { orderedSidebarSections, simpleOrderedSections } from "@/lib/sidebar-layout";
import { loadSectionOrder, loadSimpleSectionOrder, usePinnedCircleOrder, useSidebarBotOrder, useSidebarNeedsYou } from "@/lib/sidebar-preferences";
import { phoneApp } from "@/lib/store-app";
import { orderedFolders } from "@/mobile/home-folder-order";
import { homeBots, homeFolders } from "@/mobile/home-folders";
import { useStore, type AppState, type Bot } from "@/state/store";
import { canReceive } from "./forward-message";

type Asked = Pick<Parameters<typeof sidebarOrder>[1], "byRecent" | "needsYouApart" | "pinnedOrder">;

function inSidebar(state: AppState, asked: Asked): string[] {
  const order = sidebarOrder(state, { ...asked, shape: "wide", query: "", joiningNewSection: null });
  const sectionIds = simpleOrderedSections(orderedSidebarSections(order.sections.map(({ id }) => id), loadSectionOrder()), loadSimpleSectionOrder());
  const { shownIds, needsYouAt } = sectionsInPlace(order, sectionIds, false);
  const botsOf = (ids: string[]) => ids.flatMap((id) => order.sections.filter((section) => section.id === id)).flatMap(({ chiefs, bots }) => [...chiefs, ...bots]);
  return [...pinnedBotIds(state, { ...asked, query: "" }), ...botsOf(shownIds.slice(0, needsYouAt)), ...order.needsYou, ...botsOf(shownIds.slice(needsYouAt))];
}

function onPhoneHome(state: AppState): string[] {
  const { top, visible } = homeBots(state.bots);
  const names = orderedFolders(departmentNames(state), { order: loadSectionOrder(), simple: loadSimpleSectionOrder() });
  const { folders, loose } = homeFolders(visible.map((bot) => ({ bot, unread: false })), ({ bot }) => bot.section, names);
  return [...top, ...[...folders.flatMap(({ entries }) => entries), ...loose].map(({ bot }) => bot)].map(({ id }) => id);
}

export function useBotsToForwardTo(sourceBotId: string): Bot[] {
  const { state } = useStore();
  const byRecent = useSidebarBotOrder() === "recent", needsYouApart = useSidebarNeedsYou(), pinnedOrder = usePinnedCircleOrder();
  const [atOpening] = useState(() => (phoneApp() ? onPhoneHome(state) : inSidebar(state, { byRecent, needsYouApart, pinnedOrder })));
  return atOpening.flatMap((id) => state.bots.find((bot) => bot.id === id) ?? []).filter(canReceive(sourceBotId));
}
