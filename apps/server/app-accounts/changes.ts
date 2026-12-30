import { join } from "node:path";
import { z } from "zod";

import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import type { HomeState } from "../home/vault.ts";
import type { AppAccountChange } from "./contract.ts";

export const APP_ACCOUNTS_SEEN_FILE = "app-accounts-seen.json";
export const LOOK_MS = 2_000;

const accountsChanged = linkRoute("app-accounts-changed", z.object({}), z.object({}));

const stateSchema = z.object({ id: z.string(), app: z.string(), signedInAt: z.number(), needsReconnect: z.boolean(), label: z.string().optional(), identity: z.string().optional() });
export type AccountState = z.infer<typeof stateSchema>;
const seenSchema = z.object({ accounts: z.array(stateSchema.extend({ listedBy: z.string() })) });
type Seen = z.infer<typeof seenSchema>["accounts"];

function compare(seen: Seen, listed: readonly AccountState[], home: string): { changes: AppAccountChange[]; next: Seen } {
  const known = new Map(seen.map((account) => [account.id, account]));
  const changes = listed.flatMap(({ id, app, signedInAt, needsReconnect }): AppAccountChange[] => {
    const before = known.get(id);
    known.delete(id);
    if (before?.signedInAt === signedInAt && before.needsReconnect === needsReconnect) return [];
    return [{ kind: needsReconnect ? "needs-reconnect" : "connected", app, account: id }];
  });
  const missing = [...known.values()];
  const sharesItsAddress = ({ app, identity }: AccountState) => listed.some((other) => other.app === app && other.identity === identity);
  const gone = missing.filter((account) => account.listedBy === home);
  const notHandedOverYet = missing.filter((account) => account.listedBy !== home);
  return {
    changes: [...changes, ...gone.map((account): AppAccountChange => ({ kind: "disconnected", app: account.app, account: account.id, was: { label: account.label, identity: sharesItsAddress(account) ? undefined : account.identity } }))],
    next: [...listed.map((account) => ({ ...account, listedBy: home })), ...notHandedOverYet],
  };
}

export function watchAccounts(deps: { dataDir: string; listed: () => Promise<AccountState[]> }) {
  const file = join(deps.dataDir, APP_ACCOUNTS_SEEN_FILE);
  let seen: Seen = readSavedStateOrEmpty(file, seenSchema, { accounts: [] }).accounts;
  const listeners = new Set<(change: AppAccountChange) => void>();
  const toTell = new Set<string>();
  let linked: { link: DeviceLink; home: () => HomeState } | null = null;
  let upToDateWith: string | null = null;
  let looking = false;
  let lookAgain = false;

  function announce(change: AppAccountChange): void {
    for (const listener of listeners) {
      try {
        listener(change);
      } catch (error) {
        console.warn(`Connected apps: a change of ${change.app} was not taken in: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  function tellOthers(link: DeviceLink): void {
    for (const device of link.devices()) {
      if (!device.online || !toTell.delete(device.id)) continue;
      link.call(device.id, accountsChanged, {}, { timeoutMs: 5_000 }).catch((error: unknown) => {
        const doesNotKnowThis = error instanceof DeviceLinkError && error.status === 404;
        if (!doesNotKnowThis) toTell.add(device.id);
      });
    }
  }

  async function lookOnce(link: DeviceLink, homeNow: () => string): Promise<void> {
    const home = homeNow();
    const listed = await deps.listed();
    if (homeNow() !== home) {
      lookAgain = true;
      return;
    }
    const { changes, next } = compare(seen, listed, home);
    seen = next;
    upToDateWith = home;
    for (const change of changes) announce(change);
    if (changes.length && home === link.id) {
      for (const device of link.devices()) if (!device.self) toTell.add(device.id);
      tellOthers(link);
    }
    writeFileAtomicIfChanged(file, `${JSON.stringify({ accounts: seen })}\n`);
  }

  async function look(): Promise<void> {
    lookAgain = true;
    if (looking || !linked) return;
    const { link, home } = linked;
    looking = true;
    try {
      while (lookAgain) {
        lookAgain = false;
        await lookOnce(link, () => home().home ?? link.id);
      }
    } catch {
      upToDateWith = null;
    } finally {
      looking = false;
    }
  }

  function tick(): void {
    const { link, home } = linked!;
    const at = home().home ?? link.id;
    const reachable = at === link.id || link.devices().some((device) => device.id === at && device.online);
    if (!reachable) upToDateWith = null;
    else if (upToDateWith !== at) void look();
    tellOthers(link);
  }

  return {
    look: () => void look(),
    onChange(listener: (change: AppAccountChange) => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start(link: DeviceLink, home: () => HomeState): void {
      linked = { link, home };
      link.handle(accountsChanged, async () => {
        void look();
        return {};
      });
      setInterval(tick, LOOK_MS).unref();
    },
  };
}
