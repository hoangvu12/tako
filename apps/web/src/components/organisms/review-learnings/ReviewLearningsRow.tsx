import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { useBotMemoryAhead } from "@/state/server-data/bot-memory";
import { useStore, type Bot } from "@/state/store";
import { ChevronRight } from "@/icons";
import { Pressable } from "@/components/atoms/Pressable";
import { Card } from "@/components/molecules/RowGroup";
import { RowText, rowCls } from "@/components/molecules/Row";

export function ReviewLearningsRow({ bot }: { bot: Bot }) {
  return phoneApp() ? null : <WaitingRow bot={bot} />;
}

function WaitingRow({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const waiting = bot.learningsWaiting;
  useBotMemoryAhead(bot, waiting !== undefined);
  if (!waiting) return null;
  return (
    <Card anchor="review-learnings">
      <Pressable look="row"
        data-panel-row="review-learnings"
        onClick={() => dispatch({ type: "openTab", tab: { kind: "review", botId: bot.id } })}
        aria-label={t("reviewLearnings.row", { count: waiting })} className={rowCls}>
        <RowText title={t("reviewLearnings.title")} />
        <span className="shrink-0 text-label tabular-nums text-ink-secondary">{waiting}</span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
      </Pressable>
    </Card>
  );
}
