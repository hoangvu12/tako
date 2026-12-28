import { useLastLine } from "@/state/server-data/last-line";
import type { Bot, InstanceInfo } from "@/state/store";
import { botOpensTo } from "@/state/thread-navigation";

export function useMainThreadLine(bot: Bot, wanted: boolean, instances: InstanceInfo[]): string {
  const mainId = botOpensTo(bot, false);
  const hasOtherMain = mainId !== bot.threadId && bot.tasks?.some((task) => task.threadId === mainId);
  return useLastLine(bot, wanted && hasOtherMain ? mainId : null, instances) ?? "";
}
