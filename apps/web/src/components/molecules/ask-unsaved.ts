import { t } from "@/lib/i18n";
import { askConfirm } from "./ConfirmDialog";

export const askToCloseUnsaved = (name: string, body = t("side.unsaved.body")): Promise<boolean> => askConfirm({
  title: t("side.unsaved.title", { name }), body,
  confirmLabel: t("side.unsaved.close"), cancelLabel: t("side.unsaved.keep"), tone: "danger",
});
