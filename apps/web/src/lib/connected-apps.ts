import { useSyncExternalStore } from "react";

import { ApiError } from "@/state/api";
import { api } from "@/state/store";
import { lacksAdminScope, unlessRefused } from "@/lib/admin-scope";
import type { ConnectedAccount } from "../../../../packages/shared/connected-apps";

/** `home-offline` and `failed` mean nobody could look: `accounts` is the last answer, and an empty one proves nothing. */
export type ConnectedAppsState = "unread" | "ready" | "home-offline" | "failed" | "refused";
export interface ConnectedApps { state: ConnectedAppsState; accounts: ConnectedAccount[] }

const ROUTE = "/api/connectors/accounts";
const FRESH_MS = 30_000;

let current: ConnectedApps = { state: "unread", accounts: [] };
let readAt = 0;
let request: Promise<ConnectedApps> | null = null;
const watchers = new Set<() => void>();

function publish(next: ConnectedApps): ConnectedApps {
  current = next;
  for (const watch of Array.from(watchers)) watch();
  return next;
}

export const homeIsOffline = (cause: unknown): boolean => cause instanceof ApiError && cause.body?.code === "home_offline";

/** Every answer that carries the whole list lands here, so each screen shows it at once. */
export function noteConnectedAccounts(accounts: ConnectedAccount[]): ConnectedApps {
  readAt = Date.now();
  return publish({ state: "ready", accounts });
}

export function noteConnectedAccount(account: ConnectedAccount): ConnectedApps {
  const known = current.accounts.some((one) => one.id === account.id);
  return noteConnectedAccounts(known ? current.accounts.map((one) => one.id === account.id ? account : one) : [...current.accounts, account]);
}

export function preloadConnectedApps(force = false, background = false): Promise<ConnectedApps> {
  if (!force && current.state === "ready" && Date.now() - readAt < FRESH_MS) return Promise.resolve(current);
  request ??= unlessRefused<{ accounts: ConnectedAccount[] } | null>(ROUTE, () => api(ROUTE, background ? { background: true } : undefined), null)
    .then((answer) => answer ? noteConnectedAccounts(answer.accounts) : publish({ state: "refused", accounts: [] }))
    .catch((cause: unknown) => publish({ state: homeIsOffline(cause) ? "home-offline" : lacksAdminScope(cause) ? "refused" : "failed", accounts: current.accounts }))
    .finally(() => { request = null; });
  return request;
}

export async function disconnectAccount(id: string): Promise<void> {
  const answer = await api<{ accounts: ConnectedAccount[] }>(`${ROUTE}/${encodeURIComponent(id)}`, { method: "DELETE" });
  noteConnectedAccounts(answer.accounts);
}

export async function connectWithKey(app: string, how: { values: Record<string, unknown>; label?: string; replaces?: string }): Promise<ConnectedAccount> {
  const { account } = await api<{ account: ConnectedAccount }>(`/api/connectors/apps/${encodeURIComponent(app)}/key`, { method: "POST", body: JSON.stringify(how) });
  noteConnectedAccount(account);
  return account;
}

const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};
const snapshot = () => current;

export const connectedAppsNow = snapshot;
export function useConnectedApps(): ConnectedApps {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The apps a bot can use now: one with at least one account that still works. */
export function connectedAppIds(accounts: readonly ConnectedAccount[]): string[] {
  return [...new Set(accounts.filter((account) => !account.needsReconnect).map((account) => account.app))].sort();
}
