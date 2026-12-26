import { DESKTOP_PRESENCE_LEASE_MS } from "../../../packages/shared/notification.ts";
export const PRESENCE_LEASE_MS = 60_000;
/** an open app checks in every 25 s; one silent this long may have been suspended before its "away" got out (iOS stops
 * a backgrounded WebView within seconds), so what it was shown may never have been seen */
export const PRESENCE_OVERDUE_MS = 30_000;

interface Phone {
  away: boolean;
  leaseUntil: number;
  viewing: string | null;
  reportedAt: number;
}

export function createPhonePresence(deps: { now?: () => number } = {}) {
  const now = deps.now ?? Date.now;
  const phones = new Map<string, Phone>();

  const open = (deviceId: string) => {
    const phone = phones.get(deviceId);
    return phone && !phone.away && now() < phone.leaseUntil ? phone : null;
  };

  return {
    report(deviceId: string, away: boolean, viewing: string | null = null) {
      phones.set(deviceId, { away, leaseUntil: away ? 0 : now() + PRESENCE_LEASE_MS, viewing: away ? null : viewing, reportedAt: now() });
    },
    overdueIn: (deviceId: string): number => (phones.get(deviceId)?.reportedAt ?? -Infinity) + PRESENCE_OVERDUE_MS - now(),
    reportedSince: (deviceId: string, at: number): boolean => (phones.get(deviceId)?.reportedAt ?? -Infinity) > at,
    away: (deviceId: string): boolean => !open(deviceId),
    viewing: (deviceId: string, threadId: string): boolean => open(deviceId)?.viewing === threadId,
    forget(deviceId: string) {
      phones.delete(deviceId);
    },
  };
}

const MAX_DESKTOPS = 64;
const MAX_SEEN = 1_000;

export function createDesktopPresence(deps: { now?: () => number } = {}) {
  const now = deps.now ?? Date.now;
  const leases = new Map<string, { person: string; until: number }>();
  const seen = new Map<string, Set<string>>();
  const here = (client: string, person: string) => {
    const lease = leases.get(client);
    return lease !== undefined && lease.person === person && lease.until > now();
  };

  return {
    report(client: string, person: string, isHere: boolean) {
      leases.delete(client);
      leases.set(client, { person, until: isHere ? now() + DESKTOP_PRESENCE_LEASE_MS : 0 });
      if (leases.size > MAX_DESKTOPS) leases.delete(leases.keys().next().value!);
    },
    saw(client: string, ids: readonly string[]) {
      for (const id of ids) {
        const clients = seen.get(id) ?? new Set<string>();
        seen.delete(id);
        seen.set(id, clients.add(client));
      }
      while (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value!);
    },
    seenBy: (id: string): string[] => [...(seen.get(id) ?? [])],
    seenHere: (id: string, person: string): boolean => [...(seen.get(id) ?? [])].some((client) => here(client, person)),
    anyHere: (person: string): boolean => [...leases.keys()].some((client) => here(client, person)),
    nextLapse(): number | null {
      const live = [...leases.values()].map((lease) => lease.until).filter((until) => until > now());
      return live.length ? Math.min(...live) : null;
    },
    forget(id: string) {
      seen.delete(id);
    },
  };
}
