import { DEVICE_THREAD_CARD, RUN_COMMAND_TOOL } from "../../../../packages/shared/ask-first";
import { scriptListToDo } from "../../../../packages/shared/script-list";
import type { OptionCardData } from "@/state/store";
import { t } from "./i18n";
import { lowerFirst } from "./lower-first";

export const waitsAsEmail = (card: Pick<OptionCardData, "waits" | "scriptList"> | undefined): boolean => card?.waits === true && !card.scriptList;

type ScriptAsk = Pick<OptionCardData, "scriptList" | "tool" | "title" | "appAction">;

export function scriptToDo({ scriptList, tool, title, appAction }: ScriptAsk): string {
  if (scriptList) return scriptListToDo(scriptList.items, t);
  if (tool === RUN_COMMAND_TOOL) return t("scriptCard.runCommands", { device: title });
  if (tool === DEVICE_THREAD_CARD) return t("scriptCard.startThreads", { device: title });
  return appAction ? t("scriptCard.inApp", { action: appAction.action, app: appAction.app }) : title;
}

export const scriptQuestion = (card: ScriptAsk, name: string): string =>
  card.scriptList ? card.title : t("scriptCard.let", { name, action: lowerFirst(scriptToDo(card)) });
