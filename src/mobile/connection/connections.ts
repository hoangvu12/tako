import { feature } from "@/lib/product-analytics";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { mobileTransports, type MobileConnectionRecord, type MobileTransport } from "../../../shared/mobile-link";
import { usePlatform, type MobilePlatform } from "../platform";
import type { PhoneTransport } from "../transport/transport";
import { forgetTranscriptShelf } from "@/state/transcript-cache";
import { outboxKey } from "./active";
import { PairError } from "./pair";
import { raceRoutes, routeTryMs, routeHeadStart, routeKey, routeOrder, type RouteOutcome } from "./route-order";
import { asleepAnswer, goneAnswer, wakingAnswer } from "@/lib/cloud-power";

/** `asleep`: the place's edge said its dusk cloud sleeps (or is waking). It is still the place: the app opens on it and
 * wakes it, because the edge never wakes a cloud for a read, so asking again could never get past this answer. */
export type WorkspaceTransport = PhoneTransport & { asleep?: true };

/** The place's edge says its dusk cloud was deleted: no route will ever reach it again. */
export class PlaceGoneError extends Error {
  constructor() {
    super("this dusk cloud was deleted");
    this.name = "PlaceGoneError";
  }
}

/** where a phone keeps the `routeKey` of the route that last reached a place */
const lastRouteKey = (id: string) => `dusk.mobile.route.${id}`;

/** every route a place is walked over: the saved ones, else an older pairing's one address */
function placeRoutes(record: MobileConnectionRecord): MobileTransport[] {
  if (record.via) return mobileTransports(record.via);
  return record.origin ? [record.transport === "companion"
    ? { kind: "companion", url: record.origin, net: "lan", priority: 0 }
    : { kind: "https", url: record.origin }] : [];
}

/** The transport over one route; null when this phone cannot take that route. */
function openRoute(token: string, platform: MobilePlatform, route: MobileTransport): PhoneTransport | null {
  if (route.kind === "companion" && !platform.native) return null;
  return { kind: "bearer", origin: route.url, token };
}

/** The route that reached this place last time, opened with nothing asked over it yet, when the walk tries it first
 * anyway: the app can show on it at once while `connectToWorkspace` checks the session. Null when there is none. */
export async function openLastRoute(record: MobileConnectionRecord, token: string, platform: MobilePlatform): Promise<PhoneTransport | null> {
  const last = await platform.prefs.get(lastRouteKey(record.id)).catch(() => null);
  const first = last ? routeOrder(placeRoutes(record), last)[0] : undefined;
  if (!first || routeKey(first) !== last) return null;
  return openRoute(token, platform, first);
}

/** `opened`: a transport the caller already uses (from `openLastRoute`); its route is asked over it, and the walk never
 * closes it. */
export async function connectToWorkspace(record: MobileConnectionRecord, token: string, platform: MobilePlatform, signal: AbortSignal, opened?: PhoneTransport): Promise<WorkspaceTransport> {
  const routes = placeRoutes(record);
  const ordered = routeOrder(routes, await platform.prefs.get(lastRouteKey(record.id)).catch(() => null));
  let refused = false, deleted = false;
  const sleeping: WorkspaceTransport[] = [];
  const attempt = async (route: MobileTransport, raced: AbortSignal): Promise<RouteOutcome<PhoneTransport>> => {
    let transport: PhoneTransport | null = null;
    let response: Response;
    try {
      const timed = AbortSignal.any([raced, AbortSignal.timeout(routeTryMs(route))]);
      const headers = { Authorization: `Bearer ${token}` };
      transport = opened && routeKey(opened) === routeKey(route) ? opened : openRoute(token, platform, route);
      if (!transport) return { kind: "failed" };
      raced.throwIfAborted();
      response = await fetch(`${transport.origin}/api/auth/session`, { headers, credentials: "omit", redirect: "error", signal: timed });
      await response.body?.cancel().catch(() => {});
    } catch {
      return { kind: "failed" };
    }
    // A companion can validate `/api/pair` without exposing the desktop's session endpoint.
    const companionRefused = route.kind === "companion" && [403, 404].includes(response.status);
    if (raced.aborted || (!response.ok && !companionRefused)) {
      if (raced.aborted) return { kind: "failed" };
      if (response.status === 401) { refused = true; return { kind: "final" }; }
      if (asleepAnswer(response) || wakingAnswer(response)) sleeping[ordered.indexOf(route)] = { ...transport, asleep: true };
      if (goneAnswer(response)) deleted = true;
      return { kind: "failed" };
    }
    return { kind: "ok", value: transport };
  };
  const result = await raceRoutes(ordered, { headStart: routeHeadStart, attempt, signal });
  if ("won" in result) {
    void platform.prefs.set(lastRouteKey(record.id), routeKey(result.won)).catch(() => {});
    return result.won;
  }
  if (refused) throw new PairError("refused");
  const asleep = sleeping.find(Boolean);
  if (asleep) return asleep;
  if (deleted) throw new PlaceGoneError();
  throw new PairError("unreachable");
}

/** Linking the same installation again keeps what was written while it was unreachable: those sends carry ids the
 * installation has never delivered twice. */
async function moveOutbox(platform: MobilePlatform, from: string, to: string): Promise<void> {
  const held = await platform.prefs.get(outboxKey(from));
  await platform.prefs.remove(outboxKey(from));
  if (!held || await platform.prefs.get(outboxKey(to))) return;
  await platform.prefs.set(outboxKey(to), held);
}

/** The same installation linked again: at the same address, or a dusk cloud (https, with its own environment id) that
 * moved to another one, whose old address will never answer again. */
function sameInstallation(a: MobileConnectionRecord, b: MobileConnectionRecord): boolean {
  if (a.environmentId !== b.environmentId) return false;
  if (a.origin === b.origin) return true;
  const ownId = (record: MobileConnectionRecord) => record.environmentId !== record.origin;
  return a.transport === "https" && b.transport === "https" && ownId(a) && ownId(b);
}

export const CONNECTIONS_KEY = "dusk.mobile.connections.v1";
const ACTIVE_KEY = "dusk.mobile.active.v1";
type ActiveConnection = { record: MobileConnectionRecord; token: string };
type ConnectionStore = {
  list(): Promise<MobileConnectionRecord[]>;
  active(): Promise<ActiveConnection | null>;
  /** `open: false` keeps the link without making it the place the app opens on */
  save(record: MobileConnectionRecord, token: string, options?: { open?: boolean }): Promise<void>;
  setActive(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  touch(id: string): Promise<void>;
  setRoutes(id: string, via: MobileTransport[]): Promise<void>;
  setAccount(id: string, account: { id: string; email: string }): Promise<void>;
  /** the place now lists this phone as one of its paired phones */
  setDevice(id: string, deviceId: string): Promise<void>;
};
const stores = new WeakMap<MobilePlatform, ConnectionStore>();

export function createConnectionStore(platform: MobilePlatform): ConnectionStore {
  const existing = stores.get(platform);
  if (existing) return existing;
  let writes = Promise.resolve();
  const serialize = (write: () => Promise<void>) => {
    const next = writes.then(write);
    writes = next.catch(() => {});
    return next;
  };
  const read = async (): Promise<MobileConnectionRecord[]> => {
    const json = await platform.prefs.get(CONNECTIONS_KEY);
    if (!json) return [];
    try {
      const records: unknown = JSON.parse(json);
      return Array.isArray(records) ? records.filter((record): record is MobileConnectionRecord => record && typeof record.id === "string" && typeof record.environmentId === "string" && record.sessionRef === `token.${record.id}`) : [];
    } catch { return []; }
  };
  const write = (records: MobileConnectionRecord[]) => platform.prefs.set(CONNECTIONS_KEY, JSON.stringify(records));
  const store: ConnectionStore = {
    async list() { await writes; return read(); },
    async active() {
      await writes;
      const id = await platform.prefs.get(ACTIVE_KEY);
      const record = (await read()).find((entry) => entry.id === id);
      if (!record) return null;
      const token = await platform.secrets.get(record.sessionRef);
      return token ? { record, token } : null;
    },
    save(record, token, { open = true } = {}) {
      return serialize(async () => {
        const records = await read();
        const replaced = records.filter((entry) => entry.id === record.id || sameInstallation(entry, record));
        const saved = { ...record, sessionRef: `token.${record.id}` };
        await platform.secrets.set(saved.sessionRef, token);
        await write([...records.filter((entry) => !replaced.includes(entry)), saved]);
        if (open) await platform.prefs.set(ACTIVE_KEY, saved.id);
        feature("phone_paired");
        for (const old of replaced) if (old.sessionRef !== saved.sessionRef) {
          await platform.secrets.remove(old.sessionRef);
          await platform.prefs.remove(`dusk.mobile.push.${old.id}`);
          await platform.prefs.remove(lastRouteKey(old.id));
          await moveOutbox(platform, old.id, saved.id);
          // IndexedDB can stall in WKWebView; the saved list never waits on it
          void forgetTranscriptShelf(old.id).catch(() => {});
        }
      });
    },
    setActive(id) {
      return serialize(async () => {
        const records = await read();
        const record = records.find((entry) => entry.id === id);
        if (!record || !await platform.secrets.get(record.sessionRef)) throw new Error("connection unavailable");
        await write(records.map((entry) => entry.id === id ? { ...entry, lastUsedAt: Date.now() } : entry));
        await platform.prefs.set(ACTIVE_KEY, id);
      });
    },
    remove(id) {
      return serialize(async () => {
        const records = await read();
        if (await platform.prefs.get(ACTIVE_KEY) === id) await platform.prefs.remove(ACTIVE_KEY);
        await platform.secrets.remove(`token.${id}`);
        await platform.prefs.remove(`dusk.mobile.push.${id}`);
        await platform.prefs.remove(outboxKey(id));
        await platform.prefs.remove(lastRouteKey(id));
        void forgetTranscriptShelf(id).catch(() => {});
        await write(records.filter((entry) => entry.id !== id));
      });
    },
    rename(id, label) {
      const next = label.trim().slice(0, 60);
      if (!next) return Promise.resolve();
      return serialize(async () => write((await read()).map((entry) => entry.id === id ? { ...entry, label: next } : entry)));
    },
    touch(id) {
      return serialize(async () => write((await read()).map((entry) => entry.id === id ? { ...entry, lastUsedAt: Date.now() } : entry)));
    },
    setRoutes(id, via) {
      return serialize(async () => write((await read()).map((entry) => entry.id === id ? { ...entry, via } : entry)));
    },
    setAccount(id, account) {
      return serialize(async () => write((await read()).map((entry) => entry.id === id ? { ...entry, account: { id: account.id, email: account.email } } : entry)));
    },
    setDevice(id, deviceId) {
      return serialize(async () => write((await read()).map((entry) => entry.id === id ? { ...entry, deviceId } : entry)));
    },
  };
  stores.set(platform, store);
  return store;
}

export type ConnectionsApi = {
  connections: MobileConnectionRecord[];
  activeId: string | null;
  /** the saved list has been read once */
  loaded: boolean;
  switchTo(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  rename(id: string, label: string): Promise<void>;
  refresh(): Promise<void>;
};

type ConnectionsSnapshot = { connections: MobileConnectionRecord[]; activeId: string | null; loaded: boolean };
type SavedConnections = { snapshot: ConnectionsSnapshot; watchers: Set<() => void>; reading: Promise<void> | null };
const UNREAD: ConnectionsSnapshot = { connections: [], activeId: null, loaded: false };
const saved = new WeakMap<MobilePlatform, SavedConnections>();

function savedConnections(platform: MobilePlatform): SavedConnections {
  let entry = saved.get(platform);
  if (!entry) saved.set(platform, entry = { snapshot: UNREAD, watchers: new Set(), reading: null });
  return entry;
}

/** `after`: read again once the read under way is done, for a caller that just wrote */
function readConnections(platform: MobilePlatform, after = false): Promise<void> {
  const entry = savedConnections(platform);
  if (entry.reading) return after ? entry.reading.then(() => readConnections(platform)) : entry.reading;
  entry.reading = (async () => {
    try {
      const store = createConnectionStore(platform);
      const connections = await store.list();
      const activeId = await platform.prefs.get(ACTIVE_KEY);
      const before = entry.snapshot;
      if (before.loaded && before.activeId === activeId && JSON.stringify(before.connections) === JSON.stringify(connections)) return;
      entry.snapshot = { connections, activeId, loaded: true };
    } catch {
      if (entry.snapshot.loaded) return;
      entry.snapshot = { ...entry.snapshot, loaded: true };
    } finally {
      entry.reading = null;
    }
    for (const watcher of entry.watchers) watcher();
  })();
  return entry.reading;
}

export function useConnections(): ConnectionsApi {
  const platform = usePlatform();
  const store = useMemo(() => createConnectionStore(platform), [platform]);
  const entry = savedConnections(platform);
  const subscribe = useCallback((watcher: () => void) => { entry.watchers.add(watcher); return () => { entry.watchers.delete(watcher); }; }, [entry]);
  const { connections, activeId, loaded } = useSyncExternalStore(subscribe, () => entry.snapshot, () => entry.snapshot);
  const refresh = useCallback(() => readConnections(platform, true), [platform]);
  useEffect(() => { void readConnections(platform); }, [platform]);
  const switchTo = useCallback(async (id: string) => {
    await store.setActive(id);
    window.location.reload();
  }, [store]);
  const remove = useCallback(async (id: string) => {
    const wasActive = await platform.prefs.get(ACTIVE_KEY) === id;
    await store.remove(id);
    if (wasActive) window.location.reload();
    else await refresh();
  }, [platform, store, refresh]);
  const rename = useCallback(async (id: string, label: string) => {
    await store.rename(id, label);
    await refresh();
  }, [store, refresh]);
  return { connections, activeId, loaded, switchTo, remove, rename, refresh };
}
