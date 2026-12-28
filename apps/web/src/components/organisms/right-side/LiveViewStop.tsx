import { useWorkShownInOpenChat } from "@/hooks/use-computer-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { StopSquare } from "@/components/organisms/message-cards/ComputerCard";
import { rowButtonCls } from "@/components/molecules/GrokDialog";

export function LiveViewStop({ botId, shows, coversChat }: { botId: string; shows: "browser" | "computer"; coversChat: boolean }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  const work = useWorkShownInOpenChat(bot && currentTaskBot(bot).threadId);
  const stopsWhatShows = coversChat && work !== null && (work.device !== null || work.surface === shows);
  const isStopping = work?.state === "stopping";
  return (
    <button type="button" data-live-view-stop="" disabled={isStopping} onClick={work?.stop} className={cn(rowButtonCls, "gap-1.5", !stopsWhatShows && "invisible")}>
      <StopSquare pulses={isStopping} />{t("chat.stop")}
    </button>
  );
}
