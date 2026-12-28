import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { MAX_CHECK_IN_MESSAGES_A_DAY, type CheckInStatus } from "../../../../../../packages/shared/check-in";
import { AlertTriangle } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { Heading } from "@/components/molecules/Heading";
import { ItemRow, rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { hasPausedItself } from "./check-in-status";
import { BotsStack, ConnectedAppsStack } from "./Stacks";

export function TurnOnCard({ status, onTurnOn }: { status: CheckInStatus; onTurnOn: () => void }) {
  if (status.enabled) return null;
  const turnOn = <Button look="primary" size="row" data-check-in-action="turn-on" onClick={onTurnOn}>{t("checkIn.turnOn")}</Button>;
  if (hasPausedItself(status)) {
    return (
      <Rows look="page" className="mt-4 bg-warning/10 [--row-gap:12px]">
        <div role="status" className={rowCls}>
          <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />
          <span className="min-w-0 flex-1 text-pretty text-label font-medium text-ink">{t("checkIn.paused")}</span>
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

export function LimitRows() {
  return (
    <>
      <ItemRow data-routine-row="messages" title={t("checkIn.messages")} hint={t("checkIn.messages.hint")}>{t("checkIn.messages.atMost", { count: MAX_CHECK_IN_MESSAGES_A_DAY })}</ItemRow>
      <ItemRow data-routine-row="changes" title={t("checkIn.changes")} hint={t("checkIn.changes.hint")}>{t("checkIn.changes.never")}</ItemRow>
    </>
  );
}

export function WhatItReads({ children }: { children?: ReactNode }) {
  return (
    <section aria-labelledby="check-in-reads">
      <Heading id="check-in-reads">{t("checkIn.reads")}</Heading>
      <Rows look="page">
        <ItemRow data-routine-row="apps" title={t("checkIn.reads.apps")}><ConnectedAppsStack /></ItemRow>
        <ItemRow data-routine-row="chats" title={t("checkIn.reads.chats")}><BotsStack /></ItemRow>
        {children}
        <ItemRow data-routine-row="memory" title={t("botPanel.memoryRow")}>{null}</ItemRow>
      </Rows>
    </section>
  );
}
