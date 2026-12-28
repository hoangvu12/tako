import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { MAX_CHECK_IN_MESSAGES_A_DAY, type CheckInChange, type CheckInStatus, type LooksPerDay } from "../../../../../../packages/shared/check-in";
import { permissionModeOf } from "../../../../../../packages/shared/permissions";
import { AlertTriangle } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { SelectRow } from "@/components/molecules/ControlRows";
import { Heading } from "@/components/molecules/Heading";
import { ItemRow, NavRow, rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { hasPausedItself, lookChoices } from "./check-in-status";
import { lookHours } from "./look-lines";
import { BotsStack, ConnectedAppsStack } from "./Stacks";

export function TurnOnCard({ status, onTurnOn }: { status: CheckInStatus; onTurnOn: () => void }) {
  if (status.enabled) return null;
  const turnOn = <Button look="primary" size="row" data-check-in-action="turn-on" onClick={onTurnOn}>{t("checkIn.turnOn")}</Button>;
  if (hasPausedItself(status)) {
    return (
      <Rows look="page" className="mt-4 bg-warning/10 [--row-gap:12px]">
        <div role="status" className={cn(rowCls, "bg-transparent")}>
          <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />
          <span className="min-w-0 flex-1 text-pretty text-label touch:text-(length:--row-title-size,13px)/(--row-title-line,18px) font-medium text-ink">{t("checkIn.paused")}</span>
          {turnOn}
        </div>
      </Rows>
    );
  }
  return (
    <Rows look="page" className="mt-4">
      <ItemRow data-routine-row="price" title={t(`checkIn.price.${status.looksPerDay}`)} hint={t("checkIn.price.hint")}>{turnOn}</ItemRow>
    </Rows>
  );
}

export function LooksRow({ looksPerDay, change }: { looksPerDay: LooksPerDay; change: (wanted: CheckInChange) => void }) {
  const row = { title: t("checkIn.looks"), hint: lookHours(looksPerDay) };
  const choice = { value: `${looksPerDay}`, options: lookChoices() } as const;
  const pick = (count: string) => { if (Number(count) !== looksPerDay) change({ looksPerDay: Number(count) as LooksPerDay }); };
  return (
    <>
      <div className="contents @max-[580px]:hidden">
        <ItemRow data-routine-row="looks" {...row}><SegmentedControl label={row.title} {...choice} onValueChange={pick} width="equal" className="min-w-[320px]" /></ItemRow>
      </div>
      <div className="hidden @max-[580px]:contents"><SelectRow {...row} {...choice} onChange={pick} /></div>
    </>
  );
}

function WhatItMayDo({ onOpen }: { onOpen: () => void }) {
  const { state } = useStore();
  const title = t("checkIn.changes");
  if (permissionModeOf(state.config?.permissions?.mode) === "supervised") return <NavRow title={title} hint={t("checkIn.changes.alwaysAsks")} onClick={onOpen} />;
  return (
    <NavRow
      title={title}
      hint={<><span className="@max-[420px]:hidden">{t("checkIn.changes.rest")}</span><span className="hidden @max-[420px]:inline">{t("checkIn.changes.allowedAndRest")}</span></>}
      value={<span className="@max-[420px]:hidden">{t("checkIn.changes.allowed")}</span>}
      onClick={onOpen}
    />
  );
}

export function LimitRows({ onOpenPermissions }: { onOpenPermissions: () => void }) {
  return (
    <>
      <ItemRow data-routine-row="messages" title={t("checkIn.messages")} hint={t("checkIn.messages.hint")}>{t("checkIn.messages.atMost", { count: MAX_CHECK_IN_MESSAGES_A_DAY })}</ItemRow>
      <WhatItMayDo onOpen={onOpenPermissions} />
    </>
  );
}

export function WhatItReads() {
  return (
    <section aria-labelledby="check-in-reads">
      <Heading id="check-in-reads">{t("checkIn.reads")}</Heading>
      <Rows look="page">
        <ItemRow data-routine-row="apps" title={t("checkIn.reads.apps")}><ConnectedAppsStack /></ItemRow>
        <ItemRow data-routine-row="chats" title={<span className="block text-balance">{t("checkIn.reads.chats")}</span>}><BotsStack /></ItemRow>
        <ItemRow data-routine-row="memory" title={t("botPanel.memoryRow")}>{null}</ItemRow>
        <ItemRow data-routine-row="web" title={t("checkIn.reads.web")}>{t("checkIn.reads.web.when")}</ItemRow>
      </Rows>
    </section>
  );
}
