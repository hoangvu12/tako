// Main's side of connector sync (connector-sync.mjs): this computer and each server that says it is the person's alone, the
// same places the two-places suggestion reads (two-places-main.mjs), brought level every two minutes and soon after the
// window asks. Never a server others sign in to.
import { localPlace, remotePlace, syncConnectors } from "./connector-sync.mjs";
import { handSaved, serverRequests } from "./own-home-main.mjs";

const EVERY_MS = 2 * 60_000;

/** The person's own places other than this computer, each with `call(method, route, body?)` over this window's own
 * sign-in there. Settings sync (settings-sync-main.mjs) reads the same ones. */
export function ownRemotePlaces({ fetch: fetchImpl, environments, ownHome }) {
  return environments().filter((entry) => handSaved(entry) && ownHome.owns(entry))
    .map((place) => ({ key: `server:${place.origin}`, kind: "server", label: place.name, call: serverRequests(place, fetchImpl).call }));
}

/**
 * @param {{
 *   localRequest(route: string, init?: RequestInit): Promise<Response>,
 *   handoff(what: object): Promise<any>,
 *   fetch: typeof fetch,
 *   environments(): any[],
 *   ownHome: { owns(place: any): boolean },
 *   log?(line: string): void,
 * }} deps
 */
export function installConnectorSyncMain({ localRequest, handoff, fetch: fetchImpl, environments, ownHome, log = () => {} }) {
  const places = () => [
    { key: "local", kind: "local", label: "This computer", client: localPlace(localRequest, handoff) },
    ...ownRemotePlaces({ fetch: fetchImpl, environments, ownHome }).map(({ call, ...place }) => ({ ...place, client: remotePlace(call) })),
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
