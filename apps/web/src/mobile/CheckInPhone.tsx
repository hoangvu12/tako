import { useState, type ReactNode } from "react";

import { BotSwitch } from "@/components/molecules/BotSwitch";
import { SelectRow } from "@/components/molecules/ControlRows";
import { SidePageHead } from "@/components/molecules/PageHead";
import { NavRow, RowText, rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { lookChoices } from "@/components/organisms/check-in/check-in-status";
import { LimitRows, TurnOnCard, WhatItReads } from "@/components/organisms/check-in/CheckInParts";
import { KeepingTrackPage } from "@/components/organisms/check-in/KeepingTrackPage";
import { lookHours, lookWhen, outcomeLine } from "@/components/organisms/check-in/look-lines";
import { LooksList } from "@/components/organisms/check-in/RecentLooks";
import { tellMeSummary } from "@/components/organisms/check-in/tell-me-summary";
import { TellMePage } from "@/components/organisms/check-in/TellMePage";
import { openToDos } from "@/components/organisms/check-in/to-do-words";
import { botAccentScope } from "@/lib/bot-accent";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useToDoList } from "@/state/server-data/to-do";
import type { Bot } from "@/state/store";
import type { CheckInLook, LooksPerDay } from "../../../../packages/shared/check-in";
import { AlertTriangle } from "../icons";
import { SheetPush } from "./SheetPush";

const SPACE_UNTIL_IT_IS_READ = "\u00a0";

const UNDER = {
  tellMe: { title: "checkIn.tell", Page: TellMePage },
  keepingTrack: { title: "checkIn.reads.promises", Page: KeepingTrackPage },
} as const;

function PushedPage({ bot, title, pageId, open, onClose, children }: { bot: Bot; title: string; pageId: string; open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <SheetPush open={open} onClose={onClose} title={title} pageId={pageId} flush>
      <div {...botAccentScope(bot.color)} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">{children}</div>
    </SheetPush>
  );
}

function Look({ look }: { look: CheckInLook }) {
  const failed = look.outcome.kind === "failed";
  return (
    <li data-check-in-look={look.outcome.kind} className={cn(rowCls, "list-none [--row-title-weight:var(--font-weight-normal,425)]")}>
      <RowText title={outcomeLine(look)} hint={lookWhen(look.at)} tone={look.outcome.kind === "told" ? undefined : "quiet"} />
      {failed && <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />}
    </li>
  );
}

export function CheckInPhone({ bot, open, onClose }: { bot: Bot; open: boolean; onClose: () => void }) {
  const { status, value: view, failed, askAgain } = useCheckIn();
  const { error, change } = useCheckInChange();
  const { value: toDo } = useToDoList();
  const [under, setUnder] = useState<{ page: keyof typeof UNDER; open: boolean } | null>(null);
  const shown = under && UNDER[under.page];
  return (
    <PushedPage bot={bot} title={t("checkIn.title")} pageId="check-in" open={open} onClose={onClose}>
      <SidePageHead title={t("checkIn.title")} about={t("checkIn.about", { name: bot.name })} error={error}>
        <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} />
      </SidePageHead>
      <TurnOnCard status={status} onTurnOn={() => change({ enabled: true })} />
      <Rows look="page" className="mt-4">
        <SelectRow title={t("checkIn.looks")} hint={<span className="block text-balance">{lookHours(status.looksPerDay)}</span>} value={`${status.looksPerDay}`} options={lookChoices()} onChange={(count) => change({ looksPerDay: Number(count) as LooksPerDay })} />
        <NavRow title={t("checkIn.tell")} hint={view ? tellMeSummary(view.tellMe) : SPACE_UNTIL_IT_IS_READ} onClick={() => setUnder({ page: "tellMe", open: true })} />
        <LimitRows />
      </Rows>
      <Rows look="page" className="mt-4">
        <NavRow data-panel-row="keeping-track" title={t("checkIn.reads.promises")} hint={toDo ? openToDos(toDo.items) : SPACE_UNTIL_IT_IS_READ} onClick={() => setUnder({ page: "keepingTrack", open: true })} />
      </Rows>
      <LooksList view={view} failed={failed} askAgain={askAgain}>{(look) => <Look key={look.id} look={look} />}</LooksList>
      {(view || failed) && <WhatItReads />}
      {under && shown && (
        <PushedPage bot={bot} title={t(shown.title)} pageId={`check-in:${under.page}`} open={under.open} onClose={() => setUnder({ ...under, open: false })}>
          <shown.Page bot={bot} />
        </PushedPage>
      )}
    </PushedPage>
  );
}
