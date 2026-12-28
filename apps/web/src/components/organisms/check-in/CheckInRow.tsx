import { useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { phoneApp } from "@/lib/store-app";
import { useCheckIn, useCheckInChange } from "@/state/server-data/check-in";
import { useStore, type Bot } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { Card } from "@/components/molecules/RowGroup";
import { RowText, rowCls } from "@/components/molecules/Row";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { BotSwitch } from "@/components/molecules/BotSwitch";
import { ChevronRight } from "@/icons";
import { CheckInPhone } from "@/mobile/CheckInPhone";
import { hasPausedItself, statusLine } from "./check-in-status";

export function CheckInRow({ bot }: { bot: Bot }) {
  const mainBot = useMainBot();
  return mainBot?.id === bot.id ? <MainBotRow bot={bot} /> : null;
}

function OpensMore({ children }: { children: string }) {
  return <span className="flex items-center gap-1">{children}<ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" /></span>;
}

function MainBotRow({ bot }: { bot: Bot }) {
  const { dispatch } = useStore();
  const { status } = useCheckIn();
  const { error, change } = useCheckInChange();
  const [openOnPhone, setOpenOnPhone] = useState(false);
  const hint = error ?? statusLine(status);
  return (
    <Card anchor="check-in">
      <div data-panel-row="check-in" className={cn(rowCls, "relative hover:bg-ink/[0.035]")}>
        <Pressable
          onClick={() => (phoneApp() ? setOpenOnPhone(true) : dispatch({ type: "openTab", tab: { kind: "checkIn" } }))}
          aria-label={`${t("checkIn.title")}, ${hint}`} className="min-w-0 flex-1 text-start after:absolute after:inset-0 after:rounded-field">
          <RowText title={phoneApp() ? <OpensMore>{t("checkIn.title")}</OpensMore> : t("checkIn.title")} hint={<span role={error ? "alert" : undefined} className={cn("block truncate in-[.tako-mobile]:text-balance in-[.tako-mobile]:whitespace-normal", error ? "text-danger" : hasPausedItself(status) && "text-warning")}>{hint}</span>} />
        </Pressable>
        <OffWhileOffline>
          <BotSwitch color={bot.color} checked={status.enabled} aria-label={t("checkIn.title")} onClick={() => change({ enabled: !status.enabled })} className="relative z-[1]" />
        </OffWhileOffline>
      </div>
      {phoneApp() && <CheckInPhone bot={bot} open={openOnPhone} onClose={() => setOpenOnPhone(false)} />}
    </Card>
  );
}
