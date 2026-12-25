import type { Bot } from "@/state/store";
import { currentCall, endCall, startCall } from "../call";
import { liveCallEnabled } from "../feature-flags";
import { currentLink, openCall } from "./link";

/** The round button beside the message box: calls this bot, or ends the call with it. */
export function pressCall(bot: Pick<Bot, "id" | "threadId">): void {
  if (currentCall() === bot.id) {
    const link = currentLink();
    if (link) link.hangUp();
    else endCall(bot.id);
  } else if (liveCallEnabled()) openCall({ botId: bot.id, threadId: bot.threadId });
  else startCall(bot.id);
}
