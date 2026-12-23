import { useEffect } from "react";
import { stepIndex } from "@/lib/tab-step";
import { emptyRightSide, frontId, frontTab, openTabs } from "@/state/right-side";
import { useStore } from "@/state/store";
import { tabId } from "./tab-kinds";
import { useCloseTab } from "./use-close-tab";

/** Ctrl+W and Ctrl+Tab. A browser keeps both for its own tabs, so only the desktop app has them. */
export function useSideKeys({ chatId, hasBot, shown }: { chatId: string; hasBot: boolean; shown: boolean }) {
  const { state, dispatch } = useStore();
  const closeTab = useCloseTab();
  const side = state.rightSide ?? emptyRightSide;
  useEffect(() => {
    if (!shown || !window.duskDesktop) return;
    const front = frontTab(side, chatId);
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || document.querySelector("[aria-modal=true]")) return;
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        if (front && front.kind !== "bot") void closeTab(front);
      }
      if (event.ctrlKey && event.key === "Tab") {
        event.preventDefault();
        const ids = openTabs(side, chatId).filter((tab) => hasBot || tab.kind !== "bot").map(tabId);
        dispatch({ type: "frontTab", id: ids[stepIndex(ids.indexOf(frontId(side, chatId)), event.shiftKey ? -1 : 1, ids.length)]! });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [side, chatId, hasBot, shown, dispatch, closeTab]);
}
