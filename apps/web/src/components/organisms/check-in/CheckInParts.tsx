import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { openSettings } from "@/lib/open-settings";
import { useStore } from "@/state/store";
import { MAX_CHECK_IN_MESSAGES_A_DAY, type CheckInStatus } from "../../../../../../packages/shared/check-in";
import { permissionModeOf } from "../../../../../../packages/shared/permissions";
import { AlertTriangle } from "@/icons";
import { Button } from "@/components/atoms/Button";
import { Heading } from "@/components/molecules/Heading";
import { ItemRow, NavRow, rowCls } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { hasPausedItself } from "./check-in-status";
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

function WhatItMayDo() {
  const { state, dispatch } = useStore();
  const title = t("checkIn.changes"), open = () => dispatch(openSettings("permissions"));
  if (permissionModeOf(state.config?.permissions?.mode) === "supervised") return <NavRow title={title} hint={t("checkIn.changes.alwaysAsks")} onClick={open} />;
  return (
    <NavRow
      title={title}
      hint={<><span className="@max-[420px]:hidden">{t("checkIn.changes.rest")}</span><span className="hidden @max-[420px]:inline">{t("checkIn.changes.allowedAndRest")}</span></>}
      value={<span className="@max-[420px]:hidden">{t("checkIn.changes.allowed")}</span>}
      onClick={open}
    />
  );
}

export function LimitRows() {
  return (
    <>
      <ItemRow data-routine-row="messages" title={t("checkIn.messages")} hint={t("checkIn.messages.hint")}>{t("checkIn.messages.atMost", { count: MAX_CHECK_IN_MESSAGES_A_DAY })}</ItemRow>
      <WhatItMayDo />
    </>
  );
}

export function WhatItReads({ children }: { children?: ReactNode }) {
  return (
    <section aria-labelledby="check-in-reads">
      <Heading id="check-in-reads">{t("checkIn.reads")}</Heading>
      <Rows look="page">
        <ItemRow data-routine-row="apps" title={t("checkIn.reads.apps")}><ConnectedAppsStack /></ItemRow>
        <ItemRow data-routine-row="chats" title={<span className="block text-balance">{t("checkIn.reads.chats")}</span>}><BotsStack /></ItemRow>
        {children}
        <ItemRow data-routine-row="memory" title={t("botPanel.memoryRow")}>{null}</ItemRow>
      </Rows>
    </section>
  );
}
