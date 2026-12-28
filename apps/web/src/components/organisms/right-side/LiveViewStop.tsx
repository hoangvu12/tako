import { useWorkShownInOpenChat } from "@/hooks/use-computer-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { currentTaskBot, useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { StopSquare } from "@/components/organisms/message-cards/ComputerCard";

export function LiveViewStop({ botId, shows }: { botId: string; shows: "browser" | "computer" }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === botId);
  const work = useWorkShownInOpenChat(bot && currentTaskBot(bot).threadId);
  const stopsWhatShows = work !== null && (work.device !== null || work.surface === shows);
  return (
    <span className={cn("flex", !stopsWhatShows && "invisible")}>
      <Button size="row" data-live-view-stop="" busy={work?.state === "stopping"} onClick={work?.stop} icon={<span className="m-auto"><StopSquare /></span>}>{t("chat.stop")}</Button>
    </span>
  );
}
