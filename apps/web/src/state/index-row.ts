import type { Bot, BotAnnouncement } from "./store";

export function clearableSettings(incoming: BotAnnouncement, current: Bot): Partial<Bot> {
  if (incoming.fromIndex) return { fromIndex: current.fromIndex };
  const { browserProfile, computer, toolScope, vpsAlias, phoneApps, onlyPeopleAdded } = incoming;
  return { browserProfile, computer, toolScope, vpsAlias, phoneApps, onlyPeopleAdded, fromIndex: undefined };
}

export function clearDeviceOfOwnBot(frame: BotAnnouncement): BotAnnouncement {
  const livesElsewhere = "deviceOffline" in frame;
  return livesElsewhere ? frame : { ...frame, device: undefined, deviceOffline: undefined };
}
