import { pendingApprovals, spokenApprovalPrompt } from "@/components/PendingApproval";
import { visibleMessages, type Bot } from "@/state/store";
import type { SpokenProgress } from "../../../../../packages/shared/spoken-progress";
import { t } from "../i18n";
import type { CallFacts } from "./session";

export function factsFor(bot: Bot, progress: SpokenProgress): CallFacts {
  const messages = visibleMessages(bot);
  const approval = pendingApprovals(messages)[0];
  const question = messages.find((m) => m.kind === "options" && m.card?.requestId && !m.card.tool && !m.card.answered && !m.card.dismissed);
  const step = bot.busy ? [...messages].reverse().find((m) => m.kind === "activity" && m.tool?.spoken && m.tool.ok === undefined) : undefined;
  const detail = question?.card?.subtitle.trim() ?? "";
  return {
    busy: Boolean(bot.busy),
    approval: approval ? { requestId: approval.requestId, prompt: spokenApprovalPrompt(approval, bot.name) } : null,
    question: question?.card?.requestId
      ? {
          requestId: question.card.requestId,
          messageId: question.id,
          prompt: t("call.question", {
            name: bot.name,
            detail: `${detail}${/[.!?]$/.test(detail) ? "" : "."}`,
            choices: question.card.options.length ? t("call.questionOptions", { options: question.card.options.join(", ") }) : "",
          }),
        }
      : null,
    step: step?.tool?.spoken ? { id: step.id, tool: step.tool.name } : null,
    progress,
  };
}
