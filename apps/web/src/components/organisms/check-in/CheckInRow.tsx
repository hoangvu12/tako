import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { phoneApp } from "@/lib/store-app";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useStore, type Bot } from "@/state/store";
import { BotSwitch, Card, rowCls, RowText } from "@/components/molecules/rows";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";

export function CheckInRow({ bot }: { bot: Bot }) {
  const mainBot = useMainBot();
  return mainBot?.id === bot.id && !phoneApp() ? <MainBotRow bot={bot} /> : null;
}

function MainBotRow({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { status } = useCheckIn();
  const { error, change } = useCheckInChange();
  const paused = !status.enabled && status.pausedAt !== undefined;
  const hint = error ?? (paused ? t("checkIn.paused") : t(`checkIn.row.${status.enabled ? "on" : "off"}.${status.looksPerDay}`));
  return (
    <Card anchor="check-in">
      <div data-panel-row="check-in" className={cn(rowCls, "relative hover:bg-ink/[0.035]")}>
        <button
          type="button"
          onClick={() => dispatch({ type: "openTab", tab: { kind: "checkIn" } })}
          aria-label={`${t("checkIn.title")}, ${hint}`}
          className="min-w-0 flex-1 cursor-pointer text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
        >
          <RowText title={t("checkIn.title")} hint={<span role={error ? "alert" : undefined} className={cn("block truncate", error ? "text-danger" : paused && "text-warning")}>{hint}</span>} />
        </button>
        <OffWhileOffline>
          <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} className="relative z-[1]" />
        </OffWhileOffline>
      </div>
    </Card>
  );
}
