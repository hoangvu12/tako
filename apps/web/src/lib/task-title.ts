import { t } from "./i18n";

export function localizedTaskTitle(title: string): string {
  return title === "New thread" ? t("task.newShort") : title;
}
