import { runsOn } from "../bot-moves.ts";
import type { DeviceLink } from "../device-link/link.ts";
import type { Store } from "../store.ts";
import { createDeviceMoveReceiver, type ReceiveDeps } from "./receive.ts";
import { forgetBotAccounts } from "../connector-account-choice.ts";
import { leaveForGood } from "./moved-out.ts";
import { foldersOf, singleFilesOf } from "./places.ts";
import { asideName, setFoldersAside } from "./set-aside.ts";
import { revokeLeftOverSessions } from "./self-api.ts";
import { createDeviceMoveSender, type SendDeps } from "./send.ts";

export function createDeviceMoves(deps: Omit<SendDeps, "link"> & Omit<ReceiveDeps, "link"> & { link: DeviceLink; store: Pick<Store, "bots" | "onChange"> }) {
  revokeLeftOverSessions(deps.sessions);
  const devices = new Set(deps.link.devices().filter((device) => !device.self).map((device) => device.id));
  for (const bot of deps.store.bots) {
    if (bot.movedTo?.state !== "moved" || !devices.has(bot.movedTo.team.id)) continue;
    try { setFoldersAside(deps.dataDir, asideName(bot.name), [...foldersOf(bot.id), ...singleFilesOf(bot.id)]); } catch (error) {
      console.warn(`device move: ${bot.id}'s old files could not be set aside yet: ${String(error)}`);
      continue;
    }
    leaveForGood(deps, bot, bot.movedTo.team.id, bot.movedTo.at);
  }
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
