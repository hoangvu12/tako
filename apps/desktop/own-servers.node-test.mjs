import assert from "node:assert/strict";
import test from "node:test";
import { createOwnServers, OWNER_KNOWN_MS, OWNER_RETRY_MS } from "./own-servers.mjs";

const garage = { id: "g", kind: "remote", name: "Garage server", origin: "https://garage.example.test" };
const family = { id: "f", kind: "remote", name: "Family server", origin: "https://family.example.test" };
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

function ask(t, answers) {
  const clock = { at: 1_000 }, asked = [];
  const own = createOwnServers({ environments: () => [garage, family], now: () => clock.at, fetch: async (url) => {
    const { origin, pathname } = new URL(url), server = answers[origin] ?? {};
    asked.push(origin);
    if (server.silent) return new Promise(() => {});
    if (server.down) throw new TypeError("fetch failed");
    if (pathname === "/api/auth/session") return server.signedOut ? Response.json({ error: "unauthorized", own: true }, { status: 401 }) : Response.json({ kind: "session", own: server.own === true });
    return Response.json({ capabilities: server.old ? {} : { move: 1 } });
  } });
  t.after(() => own.close());
  return { own, clock, times: (place) => asked.filter((origin) => origin === place.origin).length };
}

test("a server counts as the person's own only once it says so, and only while that word is fresh", async (t) => {
  const { own, clock } = ask(t, { [garage.origin]: { own: true } });
  assert.equal(own.owns(garage), false, "not asked yet");
  own.refresh();
  await settled();
  assert.equal(own.owns(garage), true);
  assert.equal(own.owns(family), false, "others sign in there");
  assert.equal(own.owns({ id: "local", kind: "local" }), false, "This computer is no server");
  clock.at += OWNER_KNOWN_MS;
  assert.equal(own.owns(garage), false, "an old word is asked again first");
});

test("a server this window is signed out of, or too old to say, is not the person's own", async (t) => {
  const { own } = ask(t, { [garage.origin]: { signedOut: true }, [family.origin]: { own: true, old: true } });
  own.refresh();
  await settled();
  assert.deepEqual([own.owns(garage), own.owns(family)], [false, false]);
});

test("a server that does not answer is asked once at a time, and again only after OWNER_RETRY_MS", async (t) => {
  const { own, clock, times } = ask(t, { [garage.origin]: { down: true }, [family.origin]: { silent: true } });
  own.refresh(); own.refresh();
  await settled();
  own.refresh();
  assert.deepEqual([times(garage), times(family)], [2, 2], "its session and its environment, once");
  clock.at += OWNER_RETRY_MS;
  own.refresh();
  await settled();
  assert.deepEqual([times(garage), times(family)], [4, 2], "the silent one's first ask still waits");
});

test("a server asked before the person signed in there is asked again right after, and only then", async (t) => {
  const answers = { [garage.origin]: { signedOut: true }, [family.origin]: { own: false } };
  const { own, times } = ask(t, answers);
  own.refresh();
  answers[garage.origin] = { own: true };
  await own.signedIn("garage.example.test");
  await own.answered();
  assert.equal(own.owns(garage), true);
  await own.signedIn("garage.example.test");
  await own.signedIn("family.example.test");
  await own.answered();
  assert.deepEqual([times(garage), times(family)], [4, 2], "a sign-in it already knew of asks nothing");
});

test("whoever needs the list can wait for the check that is going", async (t) => {
  const { own } = ask(t, { [garage.origin]: { own: true } });
  own.refresh();
  assert.equal(own.owns(garage), false);
  await own.answered();
  assert.equal(own.owns(garage), true);
});
