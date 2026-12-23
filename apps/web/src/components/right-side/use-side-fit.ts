import { fitsAll } from "@/lib/column-widths";
import { useSidebarFolded } from "@/lib/sidebar-preferences";
import { SIDEBAR_INLINE, useMediaQuery } from "@/lib/use-media-query";
import { emptyRightSide, sideShown } from "@/state/right-side";
import { useStore } from "@/state/store";

/** The right side as the window shows it. When the window can't hold every open column, the one opened longest ago
 * waits, still open, for the room to come back. */
export function useSideFit(chatId: string) {
  const { state } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  const open = sideShown(side, chatId);
  const fits = useMediaQuery(fitsAll(side.size), true);
  const folded = useSidebarFolded();
  const sidebarIsAColumn = useMediaQuery(SIDEBAR_INLINE, true);
  const oneWaits = open && !fits && !folded && sidebarIsAColumn;
  return {
    side,
    shown: open && !(oneWaits && side.openedLast === "sidebar"),
    sidebarHasRoom: !(oneWaits && side.openedLast === "side"),
  };
}
