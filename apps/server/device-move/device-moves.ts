import { runsOn } from "../bot-moves.ts";
import type { DeviceLink } from "../device-link/link.ts";
import type { Store } from "../store.ts";
import { createDeviceMoveReceiver, type ReceiveDeps } from "./receive.ts";
import { forgetBotAccounts } from "../connector-account-choice.ts";
import { revokeLeftOverSessions } from "./self-api.ts";
import { createDeviceMoveSender, type SendDeps } from "./send.ts";

export function createDeviceMoves(deps: Omit<SendDeps, "link"> & Omit<ReceiveDeps, "link"> & { link: DeviceLink; store: Pick<Store, "bots" | "onChange"> }) {
  revokeLeftOverSessions(deps.sessions);
  deps.store.onChange((change) => {
    if (change.type === "bot.deleted") deps.movedOut.remove(change.botId);
    if (change.type === "bot.deleted" || change.type === "bot.left") forgetBotAccounts(change.botId, deps.dataDir);
  });
  const receiver = createDeviceMoveReceiver(deps);
  const { routes, moveTakoTo, start, leaving } = createDeviceMoveSender(deps);
  return { routes, moveTakoTo, leaving, start: () => { receiver.start(); start(); } };
}

export function botRunsHere(store: Pick<Store, "ownBot">, deviceId: string): (botId: string) => boolean {
  return (botId) => {
    const bot = store.ownBot(botId);
    return Boolean(bot && runsOn(bot, deviceId));
  };
}
