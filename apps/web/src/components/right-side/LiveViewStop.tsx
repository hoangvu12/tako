import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStopPress } from "@/lib/stop-turn";
import { currentTaskBot, useStore } from "@/state/store";
import { StopSquare } from "../ComputerCard";
import { rowButtonCls } from "../ui/GrokDialog";

export function LiveViewStop({ botId }: { botId: string }) {
  const { state, dispatch } = useStore();
  const found = state.bots.find((one) => one.id === botId);
  const bot = found && currentTaskBot(found);
  const isStopping = Boolean(useStopPress(bot?.threadId));
  return (
    <button type="button" data-live-view-stop="" disabled={isStopping} className={cn(rowButtonCls, "gap-1.5", !bot?.busy && "invisible")}
      onClick={() => bot && dispatch({ type: "interrupt", botId: bot.id, threadId: bot.threadId })}>
      <StopSquare pulses={isStopping} />{t("chat.stop")}
    </button>
  );
}
