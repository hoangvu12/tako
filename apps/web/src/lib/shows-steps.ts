import type { AppState, Bot, Task } from "@/state/store";
import { threadParent } from "./child-threads";
import { advancedFeature, showToolCallsEnabled } from "./feature-flags";

export function showsSteps(config: AppState["config"], bot: Pick<Bot, "mainThreadId">, task: Task | undefined): boolean {
  const isHelper = Boolean(task && threadParent(task) && task.threadId !== bot.mainThreadId);
  return showToolCallsEnabled(config) || (isHelper && advancedFeature(config, "threadSteps"));
}
