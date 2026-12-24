import { useCallback } from "react";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { askConfirm } from "../ConfirmDialog";
import { documentEdits } from "../documents/document-edits";
import { kindOf, tabId, type SideTab } from "./tab-kinds";

export function useCloseTab() {
  const { dispatch } = useStore();
  return useCallback(async (tab: SideTab) => {
    const id = tabId(tab);
    const losesEdits = documentEdits.get(id)?.isDirty === true;
    if (losesEdits && !await askConfirm({
      title: t("side.unsaved.title", { name: kindOf(tab).title(tab, undefined) }), body: t("side.unsaved.body"),
      confirmLabel: t("side.unsaved.close"), cancelLabel: t("side.unsaved.keep"), tone: "danger",
    })) return;
    dispatch({ type: "closeTab", id, keepsSide: true });
  }, [dispatch]);
}
