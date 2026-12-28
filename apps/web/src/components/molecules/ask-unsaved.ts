import { useEffect, useEffectEvent } from "react";
import { t } from "@/lib/i18n";
import { holdLeaving } from "@/lib/leave-guard";
import { askConfirm } from "./ConfirmDialog";

export const askToCloseUnsaved = (name: string, body = t("side.unsaved.body")): Promise<boolean> => askConfirm({
  title: t("side.unsaved.title", { name }), body,
  confirmLabel: t("side.unsaved.close"), cancelLabel: t("side.unsaved.keep"), tone: "danger",
});

export function useAskBeforeLosing(isChanged: boolean, ask: () => Promise<boolean>, drop: () => void) {
  const askNow = useEffectEvent(ask), dropNow = useEffectEvent(drop);
  useEffect(() => {
    if (!isChanged) return;
    let isAsking = false;
    const letGo = holdLeaving({
      holds: () => true,
      leavingWasTried: async (leaveAnyway) => {
        if (isAsking) return;
        isAsking = true;
        const leaves = await askNow();
        isAsking = false;
        if (!leaves) return;
        letGo();
        dropNow();
        leaveAnyway();
      },
    });
    return letGo;
  }, [isChanged]);
}
