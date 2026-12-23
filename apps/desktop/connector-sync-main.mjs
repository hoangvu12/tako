import { localPlace, remotePlace, syncConnectors } from "./connector-sync.mjs";
import { handSaved, serverRequests } from "./own-servers.mjs";

const EVERY_MS = 2 * 60_000;

export function ownRemotePlaces({ fetch: fetchImpl, environments, ownServers }) {
  return environments().filter((entry) => handSaved(entry) && ownServers.owns(entry))
    .map((place) => ({ key: `server:${place.origin}`, kind: "server", label: place.name, call: serverRequests(place, fetchImpl).call }));
}

/**
 * @param {{
 *   localRequest(route: string, init?: RequestInit): Promise<Response>,
 *   handoff(what: object): Promise<any>,
 *   fetch: typeof fetch,
 *   environments(): any[],
 *   ownServers: { owns(place: any): boolean },
 *   log?(line: string): void,
 * }} deps
 */
export function installConnectorSyncMain({ localRequest, handoff, fetch: fetchImpl, environments, ownServers, log = () => {} }) {
  const places = () => [
    { key: "local", kind: "local", label: "This computer", client: localPlace(localRequest, handoff) },
    ...ownRemotePlaces({ fetch: fetchImpl, environments, ownServers }).map(({ call, ...place }) => ({ ...place, client: remotePlace(call) })),
  ];
  let running = null, again = false;
  const pass = async () => {
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        const done = await syncConnectors(places(), { log });
        const changed = ["added", "removed", "edited", "signedOut", "moved"].filter((key) => done[key].length).map((key) => `${key} ${done[key].length}`);
        if (changed.length) log(`connector sync: ${changed.join(", ")}`);
        return done;
      } catch { return null; }
      finally { running = null; }
    })();
    const done = await running;
    if (again) { again = false; void pass(); }
    return done;
  };
  const timer = setInterval(() => void pass(), EVERY_MS);
  timer.unref?.();
  const first = setTimeout(() => void pass(), 20_000);
  first.unref?.();
  return { pass, close: () => { clearInterval(timer); clearTimeout(first); } };
}
