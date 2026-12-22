import { CloudOff, Eye } from "../icons";

import { t } from "@/lib/i18n";
import type { Bot, Group } from "@/state/store";
import { AskToChat } from "./bot-access/AskToChat";

/** In place of the composer for a team bot this person can only view. */
export function ViewOnlyInstead({ bot, room = false }: { bot: Pick<Bot, "id" | "name" | "yourAccess" | "createdBy" | "reportsTo" | "defaultBot">; room?: boolean }) {
  return (
    <div className="pointer-events-auto mx-5 mb-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 py-2" data-testid="view-only-composer">
      <Eye size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <p className="min-w-0 text-[13px] text-ink-secondary">{t(room ? "botAccess.viewOnlyRoom" : "botAccess.viewOnly", { bot: bot.name })}</p>
      <AskToChat bot={bot} />
    </div>
  );
}

export function DeviceOfflineInstead({ of }: { of: Pick<Bot | Group, "name" | "device"> }) {
  return (
    <div role="status" data-device-offline-composer="" className="pointer-events-auto relative mx-5 mb-4 flex items-center justify-center gap-2 py-2">
      <CloudOff size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      <p className="min-w-0 text-[13px] text-ink-secondary">{t("otherDevice.offline.chat", { name: of.name, device: of.device?.name ?? "" })}</p>
    </div>
  );
}
