import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createOwnServers, OWNER_KNOWN_MS, OWNER_RETRY_MS, watchSessions } from "./own-servers.mjs";

const garage = { id: "g", kind: "remote", name: "Garage server", origin: "https://garage.example.test" };
const family = { id: "f", kind: "remote", name: "Family server", origin: "https://family.example.test" };
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

function ask(t, answers) {
  const clock = { at: 1_000 }, asked = [];
  const own = createOwnServers({ environments: () => [garage, family], now: () => clock.at, fetch: async (url) => {
    const { origin, pathname } = new URL(url), server = answers[origin] ?? {};
    asked.push(origin);
    if (server.silent) return new Promise(() => {});
    await server.held;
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

test("a sign-in or sign-out throws away the check that is going, and whoever waits gets the newer answer", async (t) => {
  const answers = { [garage.origin]: { silent: true }, [family.origin]: { own: false } };
  const { own, times } = ask(t, answers);
  own.refresh();
  const waited = own.answered().then(() => own.owns(garage));
  answers[garage.origin] = { own: true };
  own.sessionChanged("garage.example.test");
  assert.equal(await Promise.race([waited, settled().then(() => "still waiting for the old check")]), true);
  const old = Promise.withResolvers(), newer = Promise.withResolvers();
  answers[garage.origin] = { own: true, held: old.promise };
  own.sessionChanged("garage.example.test");
  assert.equal(own.owns(garage), false, "the old word is gone at once");
  answers[garage.origin] = { signedOut: true, held: newer.promise };
  own.sessionChanged("garage.example.test");
  old.resolve();
  await settled();
  const answered = own.answered().then(() => "answered");
  assert.equal(await Promise.race([answered, settled().then(() => "waiting")]), "waiting", "the old answer ends no wait for the newer one");
  assert.equal(own.owns(garage), false, "an answer from before the sign-out counts for nothing");
  newer.resolve();
  await answered;
  assert.equal(own.owns(garage), false);
  assert.equal(times(family), 2, "a session elsewhere is no reason to ask");
});

test("a session changes with a new value or when it goes, not when its cookie is renewed", () => {
  const cookies = new EventEmitter(), changed = [];
  watchSessions(cookies, (host) => changed.push(host));
  const set = (value, name = "dusk_session_1_a") => cookies.emit("changed", {}, { name, domain: "garage.example.test", value }, "explicit", false);
  const goes = (cause) => cookies.emit("changed", {}, { name: "dusk_session_1_a", domain: "garage.example.test", value: "one" }, cause, true);
  set("one");
  goes("overwrite"); set("one");
  set("light", "theme");
  assert.equal(changed.length, 1);
  goes("expired-overwrite");
  assert.equal(changed.length, 2);
  set("two");
  assert.deepEqual(changed, Array(3).fill("garage.example.test"));
});

test("whoever needs the list can wait for the check that is going", async (t) => {
  const { own } = ask(t, { [garage.origin]: { own: true } });
  own.refresh();
  assert.equal(own.owns(garage), false);
  await own.answered();
  assert.equal(own.owns(garage), true);
});
