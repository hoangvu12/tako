import { t } from "@/lib/i18n";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useToDoList } from "@/state/server-data/to-do";
import { useStore, type Bot } from "@/state/store";
import type { LooksPerDay } from "../../../../../../packages/shared/check-in";
import { ChevronRight } from "@/icons";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Pressable } from "@/components/atoms/Pressable";
import { ItemRow, NavRow, rowCls } from "@/components/molecules/Row";
import { SidePageHead } from "@/components/molecules/PageHead";
import { hasPausedItself, lookChoices } from "./check-in-status";
import { LimitRows, TurnOnCard, WhatItReads } from "./CheckInParts";
import { lookHours } from "./look-lines";
import { RecentLooks } from "./RecentLooks";
import { tellMeSummary } from "./tell-me-summary";
import { openToDos } from "./to-do-words";
import { BotSwitch } from "@/components/molecules/BotSwitch";
import { Rows } from "@/components/molecules/RowGroup";

export function CheckInPage({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { status, value: view, failed, askAgain } = useCheckIn();
  const { error, change } = useCheckInChange();
  const { value: toDo } = useToDoList();
  return (
    <div data-check-in-page={status.enabled ? "on" : hasPausedItself(status) ? "paused" : "off"} className="@container">
      <SidePageHead title={t("checkIn.title")} about={t("checkIn.about", { name: bot.name })} error={error}>
        <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} />
      </SidePageHead>
      <TurnOnCard status={status} onTurnOn={() => change({ enabled: true })} />
      <Rows look="page" className="mt-4">
        <ItemRow data-routine-row="looks" title={t("checkIn.looks")} hint={lookHours(status.looksPerDay)} wide>
          <SegmentedControl
              label={t("checkIn.looks")}
              value={String(status.looksPerDay)}
              options={lookChoices()}
              onValueChange={(count) => { if (Number(count) !== status.looksPerDay) change({ looksPerDay: Number(count) as LooksPerDay }); }}
              width="equal"
              className="min-w-[236px] max-w-full"
          />
        </ItemRow>
        <Pressable look="row" data-check-in-action="what-to-tell" onClick={() => dispatch({ type: "openTab", tab: { kind: "tellMe" } })} className={rowCls}>
          <span className="shrink-0 text-label font-medium text-ink">{t("checkIn.tell")}</span>
          <span className="min-w-0 flex-1 text-pretty text-end text-label text-ink-secondary">{view && tellMeSummary(view.tellMe)}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 -translate-y-px text-ink-tertiary rtl:-scale-x-100" />
        </Pressable>
        <LimitRows />
      </Rows>
      <WhatItReads>
        <NavRow data-panel-row="keeping-track" title={t("checkIn.reads.promises")} value={toDo && openToDos(toDo.items)} onClick={() => dispatch({ type: "openTab", tab: { kind: "keepingTrack" } })} />
      </WhatItReads>
      <RecentLooks view={view} failed={failed} askAgain={askAgain} />
    </div>
  );
}
