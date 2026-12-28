import { useEffect } from "react";

import { botAccentScope } from "@/lib/bot-accent";
import { t } from "@/lib/i18n";
import { useBotMemory, useMemorySaves } from "@/state/server-data/bot-memory";
import { useStore } from "@/state/store";
import { ReviewLearningsPage } from "./ReviewLearningsPage";
import { Gone } from "@/components/molecules/EmptyNote";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";

export function ReviewLearningsTab({ tab }: { tab: TabOf<"review"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === tab.botId);
  const memory = useBotMemory(tab.botId);
  const { markSeen } = useMemorySaves(tab.botId);
  const unseen = bot?.learningsUnseen === true;
  useEffect(() => {
    if (unseen) void markSeen().catch(() => {});
  }, [unseen, tab.botId]);
  if (!bot) return state.hydrated && <Gone>{t("reviewLearnings.botGone")}</Gone>;
  return (
    <div {...botAccentScope(bot.color)} className="min-w-0 flex-1 overflow-y-auto pb-6 pe-6 ps-3.5 pt-5 max-md:pe-3.5">
      <ReviewLearningsPage bot={bot} memory={memory} />
    </div>
  );
}
