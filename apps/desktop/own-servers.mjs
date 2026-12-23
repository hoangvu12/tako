// Security: a saved server gets this computer's connectors, settings and vault copies only while, by its own word
// (apps/server/own-home.ts), this window's sign-in there is its one owner's.
export const OWNER_KNOWN_MS = 10 * 60_000;
export const OWNER_RETRY_MS = 60_000;
const ANSWER_WAIT_MS = 5_000;

export const handSaved = (entry) => entry?.kind === "remote" && typeof entry.origin === "string";

async function answer(response) {
  const text = await response.text();
  try { return { ok: response.ok, status: response.status, body: text ? JSON.parse(text) : null }; }
  catch { return { ok: response.ok, status: response.status, body: null }; }
}

export function serverRequests(place, fetchImpl) {
  return {
    async call(method, route, body) {
      return answer(await fetchImpl(`${place.origin}${route}`, {
        method, redirect: "error", credentials: "include", cache: "no-store", signal: AbortSignal.timeout(120_000),
        headers: { accept: "application/json", origin: place.origin, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }));
    },
  };
}

export function createOwnServers({ fetch: fetchImpl, environments, now = Date.now, log = () => {} }) {
  const owners = new Map();
  const asking = new Map();

  async function ask(place) {
    const { call } = serverRequests(place, fetchImpl);
    try {
      const [session, described] = await Promise.all([call("GET", "/api/auth/session"), call("GET", "/.well-known/duskbot/environment")]);
      const signedIn = session.ok && session.body?.kind === "session";
      const own = signedIn && session.body.own === true && Number(described.body?.capabilities?.move) >= 1;
      owners.set(place.id, { own, signedIn, askAgainAt: now() + OWNER_KNOWN_MS });
    } catch (error) {
      log(`own servers: ${place.name} did not say who owns it (${error?.message ?? error})`);
      owners.set(place.id, { own: false, askAgainAt: now() + OWNER_RETRY_MS });
    }
  }

  function refresh() {
    for (const place of environments().filter(handSaved)) {
      if (!asking.has(place.id) && !(now() < owners.get(place.id)?.askAgainAt)) asking.set(place.id, ask(place).finally(() => asking.delete(place.id)));
    }
  }
  const timer = setInterval(refresh, 60_000);
  timer.unref?.();

  return {
    refresh,
    answered: () => Promise.race([Promise.all(asking.values()), new Promise((resolve) => setTimeout(resolve, ANSWER_WAIT_MS).unref())]),
    async signedIn(host) {
      const places = environments().filter((place) => handSaved(place) && new URL(place.origin).hostname === host);
      await Promise.all(places.map((place) => asking.get(place.id)));
      for (const place of places) if (!owners.get(place.id)?.signedIn) owners.delete(place.id);
      refresh();
    },
    owns(place) {
      const known = owners.get(place.id);
      return handSaved(place) && known?.own === true && now() < known.askAgainAt;
    },
    close: () => clearInterval(timer),
  };
}
