import type { Bot, BotAnnouncement } from "./store";

export function clearableSettings(incoming: BotAnnouncement, current: Bot): Partial<Bot> {
  if (incoming.fromIndex) return { fromIndex: current.fromIndex };
  const { browserProfile, computer, toolScope, vpsAlias, phoneApps, onlyPeopleAdded } = incoming;
  return { browserProfile, computer, toolScope, vpsAlias, phoneApps, onlyPeopleAdded, fromIndex: undefined };
}

/** A frame without `deviceOffline` is about a bot of this device, so a bot that moved here stops naming its old one. */
export function fromDevice(frame: BotAnnouncement): BotAnnouncement {
  return "deviceOffline" in frame ? frame : { ...frame, device: undefined, deviceOffline: undefined };
}
