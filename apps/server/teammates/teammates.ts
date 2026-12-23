import type { DefaultBotFields } from "../../../packages/shared/default-bot.ts";
import type { BotActivity } from "../../../packages/shared/wire.ts";
import type { DeviceLink } from "../device-link/link.ts";
import type { BotRow } from "../home-index/rows.ts";
import type { RosterMember } from "../peer-roster.ts";
import type { BotRecord } from "../store.ts";

/** A bot on another Device, as this one's bots see it. */
export interface Teammate extends RosterMember {
  owner: string;
  device: string;
  online: boolean;
  color: BotRecord["color"];
  model?: string;
}

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

export function createTeammates({ link, rows }: { link: Pick<DeviceLink, "devices">; rows(): BotRow[] }) {
  function elsewhere(): Teammate[] {
    const devices = new Map(link.devices().map((device) => [device.id, device]));
    return rows().map((row) => ({
      id: row.id, owner: row.owner, name: text(row.name) ?? row.id, title: text(row.title), hidden: row.hidden === true, section: text(row.section),
      visibility: row.visibility, defaultBot: row.defaultBot as DefaultBotFields["defaultBot"], busy: row.busy === true, activity: text(row.activity) as BotActivity | undefined,
      color: (text(row.color) ?? "blue") as BotRecord["color"], model: text((row.modelSelection as { model?: unknown } | undefined)?.model),
      device: devices.get(row.owner)?.name ?? row.owner, online: devices.get(row.owner)?.online === true,
    }));
  }

  return { elsewhere, row: (id: string) => elsewhere().find((one) => one.id === id) };
}
