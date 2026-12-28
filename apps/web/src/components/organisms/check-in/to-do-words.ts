import { activeLocale, t } from "@/lib/i18n";
import { localDay } from "@/lib/transcript-derivations";
import { isOpenToDo, type ToDoItem } from "../../../../../../packages/shared/to-do";

const longDay = (day: Date): string => day.toLocaleDateString(activeLocale(), { month: "long", day: "numeric" });

function closedOn(at: number): string {
  const daysAgo = localDay(Date.now()) - localDay(at);
  if (daysAgo <= 0) return t("chat.day.today");
  return daysAgo === 1 ? t("chat.day.yesterday") : longDay(new Date(at));
}

export function toDoWhen(item: ToDoItem): string | undefined {
  if (!isOpenToDo(item)) return closedOn(item.changedAt);
  if (!item.due) return undefined;
  const [year, month, day] = item.due.split("-").map(Number);
  return t("toDo.by", { day: longDay(new Date(year!, month! - 1, day)) });
}

export function openToDos(items: readonly ToDoItem[]): string {
  const count = items.filter(isOpenToDo).length;
  if (count === 0) return t("toDo.open.none");
  return count === 1 ? t("toDo.open.one") : t("toDo.open.many", { count });
}
