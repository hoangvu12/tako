import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import type { Bot } from "@/state/store";

export function UnseenLearningsDot({ bot, className }: { bot: Pick<Bot, "learningsUnseen">; className?: string }) {
  if (!bot.learningsUnseen || phoneApp()) return null;
  return <span role="img" data-testid="review-dot" aria-label={t("reviewLearnings.unseen")} title={t("reviewLearnings.unseen")} className={cn("pointer-events-none absolute -bottom-0.5 -left-0.5 size-2 rounded-full bg-danger ring-2", className)} />;
}
