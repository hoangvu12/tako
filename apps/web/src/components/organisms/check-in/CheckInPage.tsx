import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useStore, type Bot } from "@/state/store";
import { LOOKS_PER_DAY, MAX_CHECK_IN_MESSAGES_A_DAY, type LooksPerDay } from "../../../../../../packages/shared/check-in";
import { AlertTriangle, ChevronRight } from "@/icons";
import { BotSwitch, rowCls, Segmented } from "@/components/molecules/rows";
import { primaryPillCls, Row, Surface } from "@/components/molecules/RoutineRows";
import { Heading } from "@/components/molecules/Heading";
import { lookHours } from "./look-lines";
import { RecentLooks } from "./RecentLooks";
import { BotsStack, ConnectedAppsStack } from "@/components/molecules/Stacks";
import { tellMeSummary } from "./tell-me-summary";

export function CheckInPage({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { status, value: view, failed, askAgain } = useCheckIn();
  const { error, change } = useCheckInChange();
  const paused = !status.enabled && status.pausedAt !== undefined;
  const turnOn = <button type="button" data-check-in-action="turn-on" onClick={() => change({ enabled: true })} className={primaryPillCls}>{t("checkIn.turnOn")}</button>;
  return (
    <div data-check-in-page={status.enabled ? "on" : paused ? "paused" : "off"} className="@container">
      <header className="flex items-center gap-2 px-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[17px] font-semibold leading-6 text-ink">{t("checkIn.title")}</h2>
          <p role={error ? "alert" : undefined} className={cn("m-0 text-pretty text-[13px] leading-[18px]", error ? "text-danger" : "text-ink-secondary")}>{error ?? t("checkIn.about", { name: bot.name })}</p>
        </div>
        <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} className="ms-2" />
      </header>
      {paused && (
        <Surface className="bg-warning/10 [--row-gap:12px]">
          <div role="status" className={rowCls}>
            <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />
            <span className="min-w-0 flex-1 text-pretty text-[13px] font-medium leading-[18px] text-ink">{t("checkIn.paused")}</span>
            {turnOn}
          </div>
        </Surface>
      )}
      {!status.enabled && !paused && (
        <Surface>
          <Row name="price" label={t(`checkIn.price.${status.looksPerDay}`)} hint={t("checkIn.price.hint")}>{turnOn}</Row>
        </Surface>
      )}
      <Surface>
        <Row name="looks" label={t("checkIn.looks")} hint={lookHours(status.looksPerDay)} stacks>
          <div className="w-[236px] max-w-full shrink-0">
            <Segmented
              label={t("checkIn.looks")}
              attr="data-check-in-looks-a-day"
              value={String(status.looksPerDay)}
              options={LOOKS_PER_DAY.map((count) => ({ value: String(count), label: t(`checkIn.looks.${count}`) }))}
              onChange={(count) => { if (Number(count) !== status.looksPerDay) change({ looksPerDay: Number(count) as LooksPerDay }); }}
            />
          </div>
        </Row>
        <button type="button" data-check-in-action="what-to-tell" onClick={() => dispatch({ type: "openTab", tab: { kind: "tellMe" } })}
          className={cn(rowCls, "w-full cursor-pointer text-start hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
          <span className="shrink-0 text-[13px] font-medium leading-[18px] text-ink">{t("checkIn.tell")}</span>
          <span className="min-w-0 flex-1 text-pretty text-end text-[13px] leading-[18px] text-ink-secondary">{view && tellMeSummary(view.tellMe)}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
        </button>
        <Row name="messages" label={t("checkIn.messages")} hint={t("checkIn.messages.hint")}>{t("checkIn.messages.atMost", { count: MAX_CHECK_IN_MESSAGES_A_DAY })}</Row>
        <Row name="changes" label={t("checkIn.changes")} hint={t("checkIn.changes.hint")}>{t("checkIn.changes.never")}</Row>
      </Surface>
      <section aria-labelledby="check-in-reads">
        <Heading id="check-in-reads">{t("checkIn.reads")}</Heading>
        <Surface className="mt-0">
          <Row name="apps" label={t("checkIn.reads.apps")}><ConnectedAppsStack /></Row>
          <Row name="chats" label={t("checkIn.reads.chats")}><BotsStack /></Row>
          <Row name="promises" label={t("checkIn.reads.promises")}>{null}</Row>
          <Row name="memory" label={t("botPanel.memoryRow")}>{null}</Row>
        </Surface>
      </section>
      <RecentLooks view={view} failed={failed} askAgain={askAgain} />
    </div>
  );
}
