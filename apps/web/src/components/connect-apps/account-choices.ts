import { useEffect, useSyncExternalStore } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import type { MissingDevices } from "../../../../../packages/shared/device-link";

/** Which account each app uses: a default per app, and a bot's own pick over it (apps/server/connector-account-choice.ts). */
export interface AccountChoices extends MissingDevices { defaults: Record<string, string>; bots: Record<string, Record<string, string>> }

const EMPTY: AccountChoices = { defaults: {}, bots: {} };
const known = new Map<string, AccountChoices>();
const reading = new Map<string, Promise<void>>();
let changes = 0;
const watchers = new Set<() => void>();
const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};
const publish = (device: string, answer: Partial<AccountChoices> | null | undefined) => {
  known.set(device, { defaults: answer?.defaults ?? {}, bots: answer?.bots ?? {}, missingDevices: answer?.missingDevices });
  for (const watch of watchers) watch();
};
const withoutPicksOf = ({ bots, ...choices }: AccountChoices, slug: string, accountId: string): AccountChoices =>
  ({ ...choices, bots: Object.fromEntries(Object.entries(bots).map(([bot, picks]) => [bot, Object.fromEntries(Object.entries(picks).filter(([app, pick]) => app !== slug || pick !== accountId))])) });
function read(device: string): void {
  if (reading.has(device)) return;
  const asked = changes;
  reading.set(device, apiOf(device)<AccountChoices>("/api/connectors/account-choices")
    .then((answer) => { if (asked === changes) publish(device, answer); }, () => {})
    .finally(() => { reading.delete(device); }));
}

export function useAccountChoices() {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const now = () => known.get(device) ?? EMPTY;
  const choices = useSyncExternalStore(subscribe, now, now);
  useEffect(() => read(device), [device]);
  useRereadOn(["connected-apps"], () => read(device));
  /** Resolves false when it could not be saved. null clears the default, or the bot's pick. */
  const choose = (slug: string, accountId: string | null, botId?: string): Promise<boolean> =>
    (apiOf(device)<AccountChoices>(`/api/connectors/${encodeURIComponent(slug)}/account-choice`, { method: "PUT", body: JSON.stringify({ accountId, ...(botId ? { botId } : {}) }) }))
      .then((answer) => { changes += 1; publish(device, answer); return true; }, () => false);
  const forgetPicksHere = (slug: string, accountId: string): void => { changes += 1; publish(device, withoutPicksOf(now(), slug, accountId)); };
  return { choices, choose, forgetPicksHere };
}
