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

/** Calls `changed` with the host when a server's session cookie gets another value or goes; a renewal keeps its value. */
export function watchSessions(cookies, changed) {
  const values = new Map();
  cookies.on("changed", (_event, { name, domain, value }, cause, removed) => {
    if (!name.startsWith("dusk_session_") || (removed && cause === "overwrite")) return;
    const key = `${domain} ${name}`, next = removed ? null : value;
    if (values.get(key) === next) return;
    values.set(key, next);
    changed(domain);
  });
}

export function createOwnServers({ fetch: fetchImpl, environments, now = Date.now, log = () => {} }) {
  const owners = new Map();
  const asking = new Map();

  async function ask(place) {
    const { call } = serverRequests(place, fetchImpl);
    try {
      const [session, described] = await Promise.all([call("GET", "/api/auth/session"), call("GET", "/.well-known/duskbot/environment")]);
      const own = session.ok && session.body?.kind === "session" && session.body.own === true && Number(described.body?.capabilities?.move) >= 1;
      return { own, askAgainAt: now() + OWNER_KNOWN_MS };
    } catch (error) {
      log(`own servers: ${place.name} did not say who owns it (${error?.message ?? error})`);
      return { own: false, askAgainAt: now() + OWNER_RETRY_MS };
    }
  }

  function check(place) {
    const going = {};
    const dropped = new Promise((resolve) => { going.drop = resolve; });
    going.done = Promise.race([ask(place), dropped]).then((known) => {
      if (asking.get(place.id) !== going) return;
      owners.set(place.id, known);
      asking.delete(place.id);
    });
    asking.set(place.id, going);
  }

  function refresh() {
    for (const place of environments().filter(handSaved)) {
      if (!asking.has(place.id) && !(now() < owners.get(place.id)?.askAgainAt)) check(place);
    }
  }
  async function allAnswered() {
    while (asking.size) await Promise.all([...asking.values()].map((going) => going.done));
  }
  const timer = setInterval(refresh, 60_000);
  timer.unref?.();

  return {
    refresh,
    answered: () => Promise.race([allAnswered(), new Promise((resolve) => setTimeout(resolve, ANSWER_WAIT_MS).unref())]),
    sessionChanged(host) {
      for (const place of environments().filter(handSaved)) {
        if (new URL(place.origin).hostname !== host) continue;
        asking.get(place.id)?.drop();
        asking.delete(place.id);
        owners.delete(place.id);
      }
      refresh();
    },
    owns(place) {
      const known = owners.get(place.id);
      return handSaved(place) && known?.own === true && now() < known.askAgainAt;
    },
    close: () => clearInterval(timer),
  };
}
