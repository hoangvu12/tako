import { CloudOff, Eye } from "../icons";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AskToChat } from "./bot-access/AskToChat";
import { ELEVATED_FLOAT } from "./elevated";

export const COMPOSER_INSTEAD = cn("pointer-events-auto mx-auto mb-4 flex w-fit max-w-[calc(100%-2.5rem)] items-center justify-center rounded-[22px] px-3.5 py-2", ELEVATED_FLOAT);

export function ViewOnlyInstead({ bot }: { bot: Pick<Bot, "id" | "name" | "yourAccess" | "createdBy" | "reportsTo" | "defaultBot"> }) {
  return (
    <div className={cn(COMPOSER_INSTEAD, "flex-wrap gap-x-3 gap-y-2")} data-testid="view-only-composer">
      <Eye size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <p className="min-w-0 text-[13px] text-ink-secondary">{t("botAccess.viewOnly", { bot: bot.name })}</p>
      <AskToChat bot={bot} />
    </div>
  );
}

export function DeviceOfflineInstead({ of }: { of: Pick<Bot, "name" | "device"> }) {
  return (
    <div role="status" data-device-offline-composer="" className={cn(COMPOSER_INSTEAD, "relative gap-2")}>
      <CloudOff size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <p className="min-w-0 text-[13px] text-ink-secondary">{t("otherDevice.offline.chat", { name: of.name, device: of.device?.name ?? "" })}</p>
    </div>
  );
}
