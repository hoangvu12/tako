import { t } from "@/lib/i18n";
import { useNativeBar } from "../chrome";
import type { SheetAction, SheetProps } from "./sheet-props";

export const barActions = (actions: readonly SheetAction[] = []) => actions.map(({ key, label, symbol, title, role, disabled }) => ({ id: `action:${key}`, symbol, title, role, label, disabled }));
export const barActionPresses = (actions: readonly SheetAction[] = []) => Object.fromEntries(actions.map(({ key, onPress }) => [`action:${key}`, onPress]));

export function useSheetBar(rank: number, show: "bar" | "none" | null, { title, back, actions, search, onClose }: Pick<SheetProps, "title" | "back" | "actions" | "search" | "onClose">, closeBesideBack = true): boolean {
  const closeItem = { id: "close", role: "close" as const, label: t("mobile.sheet.close") };
  return useNativeBar(rank, show !== "bar" ? show : {
    title: typeof title === "string" ? title : undefined,
    leading: back ? [{ id: "back", symbol: "chevron.backward", label: t("mobile.sheet.back") }] : [closeItem],
    trailing: [
      ...barActions(actions),
      ...(back && closeBesideBack ? [closeItem] : []),
    ],
    ...(search ? { search } : {}),
  }, {
    close: onClose,
    back: () => back?.(),
    ...barActionPresses(actions),
  });
}
