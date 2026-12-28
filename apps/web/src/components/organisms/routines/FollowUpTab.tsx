import { useWait } from "@/lib/bot-follow-ups";
import { botAccentScope } from "@/lib/bot-accent";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { OfflineLine } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { FollowUpBody } from "./FollowUpBody";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";
import { Gone } from "@/components/molecules/Gone";
import type { TabOf } from "@/components/organisms/right-side/tab-kinds";

export function FollowUpTab({ tab }: { tab: TabOf<"followUp"> }) {
  const { state } = useStore();
  const bot = state.bots.find((one) => one.id === tab.botId);
  const { wait, loaded, failed, retry } = useWait(tab.waitId);
  if (!state.hydrated) return null;
  if (!loaded && failed) return <div className="min-w-0 flex-1 pe-6 ps-3.5 pt-5 max-md:pe-3.5"><LoadFailedRow text={t("common.loadFailed")} onRetry={() => void retry()} /></div>;
  if (!bot || !wait) return loaded && <Gone>{t("followUp.over")}</Gone>;
  return (
    <OnBotDevice of={bot}>
      <div {...botAccentScope(bot.color)} data-follow-up-page={wait.id} className="@container min-w-0 flex-1 overflow-y-auto pb-6 pe-6 ps-3.5 pt-5 max-md:pe-3.5">
        <OfflineLine name={bot.name} />
        <h2 dir="auto" className="m-0 truncate px-3.5 text-[17px] font-semibold leading-6 text-ink">{wait.name}</h2>
        <FollowUpBody bot={bot} item={wait} />
      </div>
    </OnBotDevice>
  );
}
