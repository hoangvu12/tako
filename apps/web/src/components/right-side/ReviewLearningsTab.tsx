import { useEffect } from "react";

import { botAccentScope } from "@/lib/bot-accent";
import { t } from "@/lib/i18n";
import { markLearningsSeen } from "@/lib/memory-library";
import { useStore } from "@/state/store";
import { ReviewLearningsPage } from "../review-learnings/ReviewLearningsPage";
import { useReviewLearnings } from "../review-learnings/use-review-learnings";
import { Gone } from "./Gone";
import type { TabOf } from "./tab-kinds";

export function ReviewLearningsTab({ tab }: { tab: TabOf<"review"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === tab.botId);
  const learnings = useReviewLearnings(tab.botId);
  const unseen = bot?.learningsUnseen === true;
  useEffect(() => {
    if (unseen) void markLearningsSeen(tab.botId).catch(() => {});
  }, [unseen, tab.botId]);
  if (!bot) return state.hydrated && <Gone>{t("reviewLearnings.botGone")}</Gone>;
  return (
    <div {...botAccentScope(bot.color)} className="min-w-0 flex-1 overflow-y-auto pb-6 pe-6 ps-3.5 pt-5 max-md:pe-3.5">
      {learnings && <ReviewLearningsPage bot={bot} learnings={learnings} />}
    </div>
  );
}
