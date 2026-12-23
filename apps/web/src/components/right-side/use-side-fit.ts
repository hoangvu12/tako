import { allColumnsFitQuery } from "@/lib/column-widths";
import { useSidebarFoldedByChoice } from "@/lib/sidebar-preferences";
import { SIDEBAR_INLINE, useMediaQuery } from "@/lib/use-media-query";
import { emptyRightSide, sideShown, type Column } from "@/state/right-side";
import { useStore } from "@/state/store";

const opposite: Record<Column, Column> = { sidebar: "side", side: "sidebar" };

export function useSideFit(chatId: string) {
  const { state } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  const open = sideShown(side, chatId);
  const fits = useMediaQuery(allColumnsFitQuery(side.size), true);
  const folded = useSidebarFoldedByChoice();
  const sidebarIsAColumn = useMediaQuery(SIDEBAR_INLINE, true);
  const waitingColumn = open && !fits && !folded && sidebarIsAColumn ? opposite[side.openedLast] : null;
  return {
    side,
    shown: open && waitingColumn !== "side",
    sidebarHasRoom: waitingColumn !== "sidebar",
  };
}
