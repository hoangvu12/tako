import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useStore, type Bot } from "@/state/store";
import { LOOKS_PER_DAY, MAX_CHECK_IN_MESSAGES_A_DAY, type LooksPerDay } from "../../../../../../packages/shared/check-in";
import { AlertTriangle, ChevronRight } from "@/icons";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { ItemRow, rowCls } from "@/components/molecules/Row";
import { Heading } from "@/components/molecules/Heading";
import { lookHours } from "./look-lines";
import { RecentLooks } from "./RecentLooks";
import { BotsStack, ConnectedAppsStack } from "@/components/molecules/Stacks";
import { tellMeSummary } from "./tell-me-summary";
import { BotSwitch } from "@/components/molecules/BotSwitch";
import { Rows } from "@/components/molecules/RowGroup";

export function CheckInPage({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { status, value: view, failed, askAgain } = useCheckIn();
  const { error, change } = useCheckInChange();
  const paused = !status.enabled && status.pausedAt !== undefined;
  const turnOn = <Button look="primary" size="row" data-check-in-action="turn-on" onClick={() => change({ enabled: true })}>{t("checkIn.turnOn")}</Button>;
  return (
    <div data-check-in-page={status.enabled ? "on" : paused ? "paused" : "off"} className="@container">
      <header className="flex items-center gap-2 px-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-title font-semibold leading-6 text-ink">{t("checkIn.title")}</h2>
          <p role={error ? "alert" : undefined} className={cn("m-0 text-pretty text-label", error ? "text-danger" : "text-ink-secondary")}>{error ?? t("checkIn.about", { name: bot.name })}</p>
        </div>
        <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} className="ms-2" />
      </header>
      {paused && (
        <Rows look="page" className="mt-4 bg-warning/10 [--row-gap:12px]">
          <div role="status" className={rowCls}>
            <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />
            <span className="min-w-0 flex-1 text-pretty text-label font-medium text-ink">{t("checkIn.paused")}</span>
            {turnOn}
          </div>
        </Rows>
      )}
      {!status.enabled && !paused && (
        <Rows look="page" className="mt-4">
          <ItemRow data-routine-row="price" title={t(`checkIn.price.${status.looksPerDay}`)} hint={t("checkIn.price.hint")}>{turnOn}</ItemRow>
        </Rows>
      )}
      <Rows look="page" className="mt-4">
        <ItemRow data-routine-row="looks" title={t("checkIn.looks")} hint={lookHours(status.looksPerDay)}>
          <SegmentedControl
              label={t("checkIn.looks")}
              value={String(status.looksPerDay)}
              options={LOOKS_PER_DAY.map((count) => ({ value: String(count), label: t(`checkIn.looks.${count}`) }))}
              onValueChange={(count) => { if (Number(count) !== status.looksPerDay) change({ looksPerDay: Number(count) as LooksPerDay }); }}
              width="equal"
              className="w-[236px] max-w-full"
          />
        </ItemRow>
        <Pressable look="row" data-check-in-action="what-to-tell" onClick={() => dispatch({ type: "openTab", tab: { kind: "tellMe" } })} className={rowCls}>
          <span className="shrink-0 text-label font-medium text-ink">{t("checkIn.tell")}</span>
          <span className="min-w-0 flex-1 text-pretty text-end text-label text-ink-secondary">{view && tellMeSummary(view.tellMe)}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
        </Pressable>
        <ItemRow data-routine-row="messages" title={t("checkIn.messages")} hint={t("checkIn.messages.hint")}>{t("checkIn.messages.atMost", { count: MAX_CHECK_IN_MESSAGES_A_DAY })}</ItemRow>
        <ItemRow data-routine-row="changes" title={t("checkIn.changes")} hint={t("checkIn.changes.hint")}>{t("checkIn.changes.never")}</ItemRow>
      </Rows>
      <section aria-labelledby="check-in-reads">
        <Heading id="check-in-reads">{t("checkIn.reads")}</Heading>
        <Rows look="page">
          <ItemRow data-routine-row="apps" title={t("checkIn.reads.apps")}><ConnectedAppsStack /></ItemRow>
          <ItemRow data-routine-row="chats" title={t("checkIn.reads.chats")}><BotsStack /></ItemRow>
          <ItemRow data-routine-row="promises" title={t("checkIn.reads.promises")}>{null}</ItemRow>
          <ItemRow data-routine-row="memory" title={t("botPanel.memoryRow")}>{null}</ItemRow>
        </Rows>
      </section>
      <RecentLooks view={view} failed={failed} askAgain={askAgain} />
    </div>
  );
}
