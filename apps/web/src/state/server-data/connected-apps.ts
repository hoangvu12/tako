import { lacksAdminScope } from "@/lib/admin-scope";
import { t } from "@/lib/i18n";
import type { ConnectedAccount } from "../../../../../packages/shared/connected-apps";
import type { MissingDevices } from "../../../../../packages/shared/device-link";
import { ApiError, snapshotArrays } from "../api";
import { sendTo, useChanges } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

export type ConnectedAppsState = "unread" | "ready" | "home-offline" | "failed" | "refused";
export interface ConnectedApps {
  state: ConnectedAppsState;
  known: boolean;
  accounts: ConnectedAccount[];
  askAgain(): Promise<void>;
}

const CHANGED = "connected-apps";
const ACCOUNTS: Read<ConnectedAccount[]> = {
  path: "/api/connectors/accounts",
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as { accounts: ConnectedAccount[] }, "accounts").accounts,
};
const NONE: ConnectedAccount[] = [];

export const homeIsOffline = (cause: unknown): boolean => cause instanceof ApiError && cause.body?.code === "home_offline";

function stateOf({ value, failed, whyFailed }: Shown<ConnectedAccount[]>): ConnectedAppsState {
  if (failed) return homeIsOffline(whyFailed) ? "home-offline" : lacksAdminScope(whyFailed) ? "refused" : "failed";
  return value ? "ready" : "unread";
}

export function useConnectedApps(): ConnectedApps {
  const accounts = useRead(ACCOUNTS);
  return { state: stateOf(accounts), known: accounts.value !== null, accounts: accounts.value ?? NONE, askAgain: accounts.askAgain };
}

export function connectedAppIds(accounts: readonly ConnectedAccount[]): string[] {
  return [...new Set(accounts.filter((account) => !account.needsReconnect).map((account) => account.app))].sort();
}

export interface NewAppAccount {
  values: Record<string, unknown>;
  label?: string;
  replaces?: string;
}
export interface AppAccountSaves {
  connectWithKey(app: string, account: NewAppAccount): Promise<void>;
  disconnect(id: string): Promise<void>;
  showNew(): Promise<void>;
}

export function useAppAccountSaves(): AppAccountSaves {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const showNew = () => makeDueOn(answers, CHANGED);
  return {
    showNew,
    connectWithKey: async (app, body) => {
      const { account } = await sendTo<{ account: ConnectedAccount }>(device, { path: `/api/connectors/apps/${encodeURIComponent(app)}/key`, method: "POST", body });
      if (!account?.id) throw new Error(t("connectors.connectFailed"));
      await showNew();
    },
    disconnect: async (id) => {
      await sendTo(device, { path: `${ACCOUNTS.path}/${encodeURIComponent(id)}`, method: "DELETE" });
      await showNew();
    },
  };
}

export interface AccountChoices extends MissingDevices {
  defaults: Record<string, string>;
  bots: Record<string, Record<string, string>>;
}

const CHOICES: Read<AccountChoices> = {
  path: "/api/connectors/account-choices",
  due: { on: [CHANGED] },
  answer: (body) => body as AccountChoices,
};
const NO_CHOICES: AccountChoices = { defaults: {}, bots: {} };

export interface AccountPicks {
  choices: AccountChoices;
  failed: string | undefined;
  pickFor(botId: string, accountId: string): Promise<boolean>;
  pickForNewBots(accountId: string, stays: { bots: readonly string[]; on: string | undefined }): Promise<boolean>;
}

export function useAccountPicks(slug: string): AccountPicks {
  const { value } = useRead(CHOICES);
  const { save, failed } = useChanges(CHOICES, CHANGED, t("connectApps.account.choiceFailed"));
  const path = `/api/connectors/${encodeURIComponent(slug)}/account-choice`;
  const pinned = ({ bots, ...rest }: AccountChoices, ids: readonly string[], accountId: string): AccountChoices =>
    ({ ...rest, bots: { ...bots, ...Object.fromEntries(ids.map((id) => [id, { [slug]: accountId, ...bots[id] }])) } });
  return {
    choices: value ?? NO_CHOICES,
    failed: failed(slug),
    pickFor: (botId, accountId) => save({
      of: slug, path, method: "PUT", body: { accountId, botId }, undoable: true,
      applied: (kept) => ({ ...kept, bots: { ...kept.bots, [botId]: { ...kept.bots[botId], [slug]: accountId } } }),
    }),
    pickForNewBots: (accountId, { bots, on }) => save({
      of: slug, path, method: "PUT", body: { accountId }, undoable: true,
      applied: (kept) => {
        const next = { ...kept, defaults: { ...kept.defaults, [slug]: accountId } };
        return on ? pinned(next, bots, on) : next;
      },
    }),
  };
}
