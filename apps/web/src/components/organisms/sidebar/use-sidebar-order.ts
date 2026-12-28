import { usePinnedCircleOrder, useSidebarBotOrder, useSidebarNeedsYou } from "@/lib/sidebar-preferences";
import { useStorePart } from "@/state/store-part";
import { sameContent } from "./same";
import { pinnedBotIds, sidebarOrder, type OrderAsked, type SidebarOrder } from "./sidebar-order";

export function useSidebarOrder(asked: Pick<OrderAsked, "shape" | "query" | "joiningNewSection">): SidebarOrder {
  const byRecent = useSidebarBotOrder() === "recent";
  const needsYouApart = useSidebarNeedsYou();
  const pinnedOrder = usePinnedCircleOrder();
  return useStorePart((state) => sidebarOrder(state, { ...asked, byRecent, needsYouApart, pinnedOrder }), sameContent);
}

export function usePinnedBots(): readonly string[] {
  const byRecent = useSidebarBotOrder() === "recent";
  const pinnedOrder = usePinnedCircleOrder();
  return useStorePart((state) => pinnedBotIds(state, { query: "", byRecent, pinnedOrder }), sameContent);
}
