import { lastLine } from "./sidebar-preview";
import { threadRecency } from "./SidebarThreadRow";
import { useLastMessages } from "@/state/server-data/last-messages";
import type { Bot, InstanceInfo } from "@/state/store";
import { botOpensTo } from "@/state/thread-navigation";

export function useMainThreadLine(bot: Bot, wanted: boolean, instances: InstanceInfo[]): string {
  const mainId = botOpensTo(bot, false);
  const main = bot.tasks?.find((task) => task.threadId === mainId);
  const messages = useLastMessages(wanted && main && mainId !== bot.threadId ? { threadId: mainId, changedAt: threadRecency(main) } : null);
  return messages ? lastLine({ ...bot, threadId: mainId }, messages, instances) : "";
}
