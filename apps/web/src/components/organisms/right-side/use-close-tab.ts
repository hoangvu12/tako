import { useCallback } from "react";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { documentEdits } from "@/components/organisms/documents/document-edits";
import { routineDrafts } from "@/components/organisms/routines/routine-drafts";
import { kindOf, tabId, type SideTab } from "./tab-kinds";

export function useCloseTab() {
  const { dispatch } = useStore();
  return useCallback(async (tab: SideTab) => {
    const id = tabId(tab);
    const losesEdits = documentEdits.get(id)?.isDirty === true || routineDrafts.has(id);
    if (losesEdits && !await askConfirm({
      title: t("side.unsaved.title", { name: kindOf(tab).title(tab, undefined) }), body: t(tab.kind === "routine" ? "side.unsaved.routine" : "side.unsaved.body"),
      confirmLabel: t("side.unsaved.close"), cancelLabel: t("side.unsaved.keep"), tone: "danger",
    })) return;
    dispatch({ type: "closeTab", id, keepsSide: true });
  }, [dispatch]);
}
