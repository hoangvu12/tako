import { useWorkShownInOpenChat } from "@/hooks/use-computer-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { StopSquare } from "../ComputerCard";
import { rowButtonCls } from "../ui/GrokDialog";

export function LiveViewStop({ botId, shows }: { botId: string; shows: "browser" | "computer" }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  const work = useWorkShownInOpenChat(bot && currentTaskBot(bot).threadId);
  const usesWhatShows = work !== null && (work.device !== null || work.surface === shows);
  const isStopping = work?.state === "stopping";
  return (
    <button type="button" data-live-view-stop="" disabled={isStopping} onClick={work?.stop} className={cn(rowButtonCls, "gap-1.5", !usesWhatShows && "invisible")}>
      <StopSquare pulses={isStopping} />{t("chat.stop")}
    </button>
  );
}
