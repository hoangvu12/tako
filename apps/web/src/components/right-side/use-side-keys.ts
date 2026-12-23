import { useEffect } from "react";
import { stepIndex } from "@/lib/tab-step";
import { emptyRightSide, frontId, openTabs } from "@/state/right-side";
import { useStore } from "@/state/store";
import { BOT_TAB, tabId } from "./tab-kinds";

/** Ctrl+W and Ctrl+Tab. A browser keeps both for its own tabs, so only the desktop app has them. */
export function useSideKeys({ chatId, hasBot, shown }: { chatId: string; hasBot: boolean; shown: boolean }) {
  const { state, dispatch } = useStore();
  const side = state.rightSide ?? emptyRightSide;
  useEffect(() => {
    if (!shown || !window.duskDesktop) return;
    const front = frontId(side, chatId);
    const frontCloses = front !== tabId(BOT_TAB);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || document.querySelector("[aria-modal=true]")) return;
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "w" && frontCloses) {
        event.preventDefault();
        dispatch({ type: "closeTab", id: front });
      }
      if (event.ctrlKey && event.key === "Tab") {
        event.preventDefault();
        const ids = openTabs(side, chatId).filter((tab) => hasBot || tab.kind !== "bot").map(tabId);
        dispatch({ type: "frontTab", id: ids[stepIndex(ids.indexOf(front), event.shiftKey ? -1 : 1, ids.length)]! });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [side, chatId, hasBot, shown, dispatch]);
}
