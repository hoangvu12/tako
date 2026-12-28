import { useCallback } from "react";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { askToCloseUnsaved } from "@/components/molecules/ask-unsaved";
import { documentEdits } from "@/components/organisms/documents/document-edits";
import { routineDrafts } from "@/components/organisms/routines/routine-drafts";
import { kindOf, tabId, type SideTab } from "./tab-kinds";

export function useCloseTab() {
  const { dispatch } = useStore();
  return useCallback(async (tab: SideTab) => {
    const id = tabId(tab);
    const losesEdits = documentEdits.get(id)?.isDirty === true || routineDrafts.has(id);
    if (losesEdits && !await askToCloseUnsaved(kindOf(tab).title(tab, undefined), tab.kind === "routine" ? t("side.unsaved.routine") : undefined)) return;
    dispatch({ type: "closeTab", id, keepsSide: true });
  }, [dispatch]);
}
