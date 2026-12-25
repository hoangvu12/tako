import type { ReactNode } from "react";

import { Phone } from "../../../icons";
import { useCall } from "@/lib/call/link";
import { liveCallEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { LiveCallState } from "../../../../../../packages/shared/wire";
import { LiveCallBar } from "../../LiveCallBar";

/** The bot's name at the top of its chat, which a call opens into the bar. */
export function CallInName({ children }: { bot: Bot; children: ReactNode }) {
  return children;
}

/** The call right above the message box. */
export function CallOnMessageBox({ bot }: { bot: Bot }) {
  return liveCallEnabled() ? <LiveCallBar bot={bot} /> : null;
}

/** The call at the top right of a chat with another bot. */
export function CallElsewhere(_place: { bot: Bot }) {
  return null;
}

/** Whether this page or another device is on a call with the bot. */
export function useBotOnCall(botId: string, onServer: LiveCallState | null): boolean {
  const here = useCall();
  if (here?.botId === botId && here.phase !== "trouble") return true;
  return onServer?.botId === botId && onServer.status !== "ended";
}

/** "On a call" on the bot's row in the sidebar. */
export function OnCallMark({ size }: { size: "row" | "icon" | "tile" }) {
  if (size === "tile") return <Phone size={9} strokeWidth={2.5} aria-hidden="true" />;
  return (
    <Phone className="size-3 shrink-0 text-success" role="img" aria-label={t("call.onCall")} data-testid="live-call-badge">
      {size === "row" && <title>{t("call.onCall")}</title>}
    </Phone>
  );
}
