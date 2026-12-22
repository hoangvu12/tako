import { z } from "zod";

export const grantTimesSchema = z.record(z.string(), z.number());
export type GrantTimes = z.infer<typeof grantTimesSchema>;

export function grantTimes(bots: readonly string[], before: GrantTimes | undefined, granted: readonly string[], at: number): GrantTimes {
  const kept = Object.entries(before ?? {}).filter(([bot]) => bots.includes(bot));
  return { ...Object.fromEntries(kept), ...Object.fromEntries(granted.filter((bot) => bots.includes(bot)).map((bot) => [bot, at])) };
}

export const grantedBy = (times: GrantTimes | undefined, bot: string, deletedAt: number, unknownSince: number): boolean => (times?.[bot] ?? unknownSince) <= deletedAt;
