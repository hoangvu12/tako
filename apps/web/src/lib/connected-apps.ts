import { useSyncExternalStore } from "react";

import { ApiError, snapshotArrays } from "@/state/api";
import { lacksAdminScope, unlessRefused } from "@/lib/admin-scope";
import { apiOf } from "@/lib/device-api";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useOtherDevice } from "@/lib/other-device";
import type { ConnectedAccount } from "../../../../packages/shared/connected-apps";

export type ConnectedAppsState = "unread" | "ready" | "home-offline" | "failed" | "refused";
export interface ConnectedApps { state: ConnectedAppsState; accounts: ConnectedAccount[] }

const ROUTE = "/api/connectors/accounts";
const FRESH_MS = 30_000;

interface Kept { current: ConnectedApps; readAt: number; request: Promise<ConnectedApps> | null }
const kept = new Map<string, Kept>();
const watchers = new Set<() => void>();

function keptOf(device: string): Kept {
  const found = kept.get(device) ?? { current: { state: "unread", accounts: [] }, readAt: 0, request: null };
  kept.set(device, found);
  return found;
}

function publish(next: ConnectedApps, device: string): ConnectedApps {
  keptOf(device).current = next;
  for (const watch of Array.from(watchers)) watch();
  return next;
}

export const homeIsOffline = (cause: unknown): boolean => cause instanceof ApiError && cause.body?.code === "home_offline";

export function noteConnectedAccounts(accounts: ConnectedAccount[], device = THIS_DEVICE): ConnectedApps {
  keptOf(device).readAt = Date.now();
  return publish({ state: "ready", accounts }, device);
}

export function noteConnectedAccount(account: ConnectedAccount, device = THIS_DEVICE): ConnectedApps {
  const { accounts } = keptOf(device).current;
  const { id } = account;
  const known = accounts.some((one) => one.id === id);
  return noteConnectedAccounts(known ? accounts.map((one) => one.id === id ? account : one) : [...accounts, account], device);
}

export function preloadConnectedApps({ force = false, background = false, device = THIS_DEVICE } = {}): Promise<ConnectedApps> {
  const mine = keptOf(device);
  if (!force && mine.current.state === "ready" && Date.now() - mine.readAt < FRESH_MS) return Promise.resolve(mine.current);
  mine.request ??= unlessRefused<{ accounts: ConnectedAccount[] } | null>(`${device}${ROUTE}`, () => apiOf(device)(ROUTE, background ? { background: true } : undefined), null)
    .then((answer) => answer ? noteConnectedAccounts(snapshotArrays(answer, "accounts").accounts, device) : publish({ state: "refused", accounts: [] }, device))
    .catch((cause: unknown) => publish({ state: homeIsOffline(cause) ? "home-offline" : lacksAdminScope(cause) ? "refused" : "failed", accounts: mine.current.accounts }, device))
    .finally(() => { mine.request = null; });
  return mine.request;
}

export async function disconnectAccount(id: string, device: string): Promise<void> {
  const answer = await apiOf(device)<{ accounts: ConnectedAccount[] }>(`${ROUTE}/${encodeURIComponent(id)}`, { method: "DELETE" });
  noteConnectedAccounts(snapshotArrays(answer, "accounts").accounts, device);
}

export async function connectWithKey(app: string, how: { values: Record<string, unknown>; label?: string; replaces?: string }, device: string): Promise<ConnectedAccount> {
  const { account } = await apiOf(device)<{ account: ConnectedAccount }>(`/api/connectors/apps/${encodeURIComponent(app)}/key`, { method: "POST", body: JSON.stringify(how) });
  noteConnectedAccount(account, device);
  return account;
}

const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
};

/** The accounts of the device whose bot or settings this is drawn for. */
export function useConnectedApps(of?: string): ConnectedApps {
  const shown = useOtherDevice()?.id ?? THIS_DEVICE;
  const device = of ?? shown;
  const snapshot = () => keptOf(device).current;
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function connectedAppIds(accounts: readonly ConnectedAccount[]): string[] {
  return [...new Set(accounts.filter((account) => !account.needsReconnect).map((account) => account.app))].sort();
}
