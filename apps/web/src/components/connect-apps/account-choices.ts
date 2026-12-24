import { useEffect, useState } from "react";

import { api } from "@/state/store";
import type { MissingDevices } from "../../../../../packages/shared/device-link";
import type { ConnectedAccount } from "../../../../../packages/shared/connected-apps";

/** Which account each app uses: a default per app, and a bot's own pick over it (apps/server/connector-account-choice.ts). */
export interface AccountChoices extends MissingDevices { defaults: Record<string, string>; bots: Record<string, Record<string, string>> }

const EMPTY: AccountChoices = { defaults: {}, bots: {} };
let known: AccountChoices | null = null;
let reading: Promise<void> | null = null;
let changes = 0;
const watchers = new Set<(next: AccountChoices) => void>();
const publish = (answer: Partial<AccountChoices> | null | undefined) => {
  const next = { defaults: answer?.defaults ?? {}, bots: answer?.bots ?? {}, missingDevices: answer?.missingDevices };
  known = next;
  for (const watch of watchers) watch(next);
};
/** Read again for every page that shows them: they are picked on other devices too. */
function read(): Promise<void> {
  const asked = changes;
  reading ??= (api("/api/connectors/account-choices") as Promise<AccountChoices>)
    .then((answer) => { if (asked === changes) publish(answer); }, () => {})
    .finally(() => { reading = null; });
  return reading;
}

export function useAccountChoices() {
  const [choices, setChoices] = useState<AccountChoices>(known ?? EMPTY);
  useEffect(() => {
    watchers.add(setChoices);
    void read();
    return () => { watchers.delete(setChoices); };
  }, []);
  /** Resolves false when it could not be saved. null clears the default, or the bot's pick. */
  const choose = (slug: string, accountId: string | null, botId?: string): Promise<boolean> =>
    (api(`/api/connectors/${encodeURIComponent(slug)}/account-choice`, { method: "PUT", body: JSON.stringify({ accountId, ...(botId ? { botId } : {}) }) }) as Promise<AccountChoices>)
      .then((answer) => { changes += 1; publish(answer); return true; }, () => false);
  return { choices, choose };
}

export const workingAccounts = (accounts: readonly ConnectedAccount[]): ConnectedAccount[] =>
  accounts.filter((account) => !account.needsReconnect);

export function defaultAccount(accounts: readonly ConnectedAccount[], stored: string | undefined): ConnectedAccount | undefined {
  const working = workingAccounts(accounts);
  return working.find((account) => account.id === stored) ?? [...working].sort((a, b) => a.connectedAt - b.connectedAt)[0];
}
