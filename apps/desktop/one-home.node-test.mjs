import assert from "node:assert/strict";
import test from "node:test";

import { arrivedCounts, CHECK_PASSES, COPY_RETRY_MS, createOneHome, FAILING_LINE_MS, FROZEN_RETRY_MAX_MS, FROZEN_RETRY_MS, INCOMPLETE, missingOf, QUIET_MS, switchOn } from "./one-home.mjs";

const MINUTE = 60_000, HOUR = 60 * MINUTE;

const SERVER = "https://office.example.test";
const reply = (status, body = {}) => ({ ok: status < 400, status, body });

/**
 * One home with fakes on every side: the journal on disk (kept across "relaunches"), this computer's server (frozen or
 * not, and who is busy), the send (each pass and check, and which fail), the server's owner sessions (every call it got),
 * the clock and its timers. `relaunch()` makes a new one-home over the same journal and server, as the app does after a
 * crash.
 */
function world({ switches = { "routine:r1": true, "routine:r2": false, "webhook:w1": true, "call:c1": true }, checks = [], moves = [], busy = [] } = {}) {
  let journal = null, clock = 1_000_000, typedAt = 0;
  const timers = [];
  const w = {
    cloud: { origin: SERVER, account: "acct-1", name: "Office", ended: false },
    server: { frozen: false, freezes: 0, unfreezes: 0 },
    passes: [], checked: 0, cloudCalls: [], phone: { paired: true, stopped: 0 }, opened: 0,
    version: "0.1.121",
    get journal() { return journal; },
    set journal(value) { journal = value; },
    now: () => clock,
    advance(ms) { clock += ms; },
    type() { typedAt = clock; },
    async tick() {
      const due = timers.splice(0);
      for (const timer of due) timer.work();
      await w.home.kick();
    },
    make() {
      return createOneHome({
        journal: { read: () => structuredClone(journal), write: (value) => { journal = structuredClone(value); } },
        cloud: () => (w.cloud ? { ...w.cloud } : null),
        send: {
          async move(options) {
            const kind = options?.final ? "final" : "copy";
            w.passes.push(kind);
            const failure = moves.shift();
            if (failure) throw failure;
          },
          // A check answers `true`/`false`, or a whole report (cloud-send.mjs `check`).
          async check() { w.checked++; const next = checks.shift(); return next && typeof next === "object" ? next : { ok: next ?? true }; },
          switches: () => switches,
          snapshot: () => ({ running: w.running ?? null, whole: { result: { notes: w.notes ?? [], failed: w.failed ?? [] } } }),
        },
        local: {
          async freeze() {
            const who = busy.shift();
            if (typeof who === "string") return { busy: who };
            if (who && typeof who === "object") return who;
            if (!w.server.frozen) w.server.freezes++;
            w.server.frozen = true;
            return { frozen: true };
          },
          async unfreeze() { if (w.server.frozen) w.server.unfreezes++; w.server.frozen = false; },
          frozen: async () => w.server.frozen,
          async json(route) {
            if (route === "/api/cloud-connections") return { computer: { label: "MacBook Air" } };
            if (route === "/api/cloud-send/manifest") return { items: [{ key: "bot:b1", kind: "bot" }, { key: "bot:b2", kind: "bot" }, { key: "login:l1", kind: "login" }, { key: "routine:r1", kind: "routine", label: "Morning brief" }], conversations: [{ threadId: "t1" }], automations: [{ key: "routine:r1" }] };
            return {};
          },
        },
        async session() {
          return {
            async call(method, route, body) {
              w.cloudCalls.push([method, route, body]);
              if (route === "/api/cloud-send/manifest") return reply(200, { items: [{ key: "bot:b1", kind: "bot" }, { key: "bot:b2", kind: "bot" }, { key: "login:l1", kind: "login" }], conversations: [{ threadId: "t1" }], automations: [{ key: "routine:r1" }] });
              return w.cloudAnswer?.(method, route) ?? reply(200, { v: 1 });
            },
            async close() {},
          };
        },
        phone: { paired: () => w.phone.paired, stop: async () => { w.phone.stopped++; } },
        openHome: () => { w.opened++; },
        lastInput: () => typedAt,
        version: w.version,
        now: () => clock,
        timers: { set: (work, ms) => { const timer = { work, ms }; timers.push(timer); return timer; }, clear: (timer) => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); } },
      });
    },
    relaunch() { w.home?.close(); timers.splice(0); w.home = w.make(); return w.home; },
    switchedOn: () => w.cloudCalls.filter(([method]) => method === "PATCH").map(([, route]) => route),
  };
  w.advance(QUIET_MS + 1);
  w.home = w.make();
  return w;
}

test("a move runs every phase and ends with home on the server and this computer's phone link off", async () => {
  const w = world();
  await w.home.kick();
  assert.equal(w.journal.phase, "done");
  assert.deepEqual(w.passes, ["copy", "final"]);
  assert.equal(w.checked, 1);
  assert.equal(w.server.frozen, true, "this computer's copy stays frozen for good");
  assert.deepEqual(w.switchedOn().sort(), ["/api/calendar-calls/c1", "/api/routines/r1", "/api/webhooks/w1"], "only what was on here, and nothing off");
  assert.deepEqual(w.cloudCalls.find(([, route]) => route === "/api/cloud-send/arrived")?.[2], { v: 1, computer: "MacBook Air", webhooks: ["w1"], place: "Office" });
  assert.equal(w.phone.stopped, 1);
  assert.equal(w.opened, 1);
  assert.equal(w.home.away(), true);
  assert.deepEqual(w.home.view(), { phase: "done", place: "Office", at: w.journal.doneAt, counts: { bots: 2, skills: 0, logins: 1, onePassword: false, chats: 1, routines: 1 }, phone: true });
  assert.equal(w.home.seen(), null, "the done line shows until it is closed");

  await w.relaunch().kick();
  assert.equal(w.phone.stopped, 1, "a relaunch stops nothing again");
  assert.equal(w.server.unfreezes, 0);
});

test("a server too old to take a move is said to be updating, never that the move fails, and the move starts once it has", async () => {
  const outdated = () => Object.assign(new Error("The server is updating. Your bots move there by themselves when it's done."), { code: "outdated" });
  const w = world({ moves: [outdated(), outdated(), new Error("The server did not answer.")] });
  await w.home.kick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "copy", updating: true });
  assert.equal(w.journal.failingSince, undefined, "The server updating is not the move failing");
  assert.equal(w.journal.retryAt, w.now() + COPY_RETRY_MS[0]);
  w.advance(FAILING_LINE_MS + COPY_RETRY_MS[0]);
  await w.tick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "copy", updating: true }, "a day of it still says why, with nothing to try again");
  w.running = { reason: "move" };
  assert.deepEqual(w.home.view(), { place: "Office", phase: "copy" }, "a pass on its way is the move again");
  w.running = null;
  // Updated, the server failed once in an ordinary way: the line is the move's own again.
  w.advance(COPY_RETRY_MS[1]);
  await w.tick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "copy" });
  assert.equal(w.journal.failingSince, w.now());
  w.advance(COPY_RETRY_MS[2]);
  await w.tick();
  assert.equal(w.journal.phase, "done");
  assert.equal(w.journal.updating, undefined);
});

test("the freeze waits for a quiet moment: nobody typing for 30 s, and no bot still working", async () => {
  const w = world({ busy: ["Scout", "Scout"] });
  w.type();
  await w.home.kick();
  assert.equal(w.journal.phase, "wait");
  assert.equal(w.server.freezes, 0, "never while the person types");
  w.advance(QUIET_MS);
  await w.tick();
  assert.equal(w.journal.phase, "wait");
  assert.deepEqual(w.home.view(), { place: "Office", phase: "wait", waitingFor: "Scout" });
  assert.equal(w.server.frozen, false);
  w.advance(5_000);
  await w.tick();
  w.advance(5_000);
  await w.tick();
  assert.equal(w.journal.phase, "done");
  assert.equal(w.server.freezes, 1);
});

test("the wait says what holds the move as the server names it, and claims no one before it has", async () => {
  // Each tick runs the move twice (its timer and the kick), so each answer comes twice.
  const signIn = { busy: "", what: "sign-in" }, room = { busy: "Launch room", what: "room" };
  const w = world({ busy: [signIn, signIn, room, room] });
  w.type();
  await w.home.kick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "wait" }, "nobody named yet: the person typed a moment ago");
  w.advance(QUIET_MS);
  await w.tick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "wait", waitingFor: "", waitingWhat: "sign-in" });
  w.advance(5_000);
  await w.tick();
  assert.deepEqual(w.home.view(), { place: "Office", phase: "wait", waitingFor: "Launch room", waitingWhat: "room" });
  w.advance(5_000);
  await w.tick();
  assert.equal(w.journal.phase, "done");
});

test("a check's log line names the rooms and conversations it found missing by id, never by name, and counts the rest", () => {
  const rooms = Array.from({ length: 12 }, (_, i) => ({ id: `room-${i}`, name: `Client ${i} pricing` }));
  const said = missingOf({ gaps: { items: [{ key: "bot:ember", kind: "bot", label: "Ember" }], rooms: rooms.slice(0, 3), conversations: ["t-1"], memory: [] },
    chats: [{ threadId: "t-2", missing: 1, unstamped: 0, path: "equal" }, { threadId: "t-3", missing: 0, unstamped: 0, path: "equal" }], attachments: [], secrets: { differs: [], missing: ["key:openrouter"] } });
  assert.equal(said, "1 items, 3 rooms (room-0, room-1, room-2), 1 conversations (t-1), 1 chat paths (t-2), 1 credentials");
  assert.doesNotMatch(said, /Client|Ember|openrouter/u);
  assert.equal(missingOf({ gaps: { rooms } }), "12 rooms (room-0, room-1, room-2, room-3, room-4, room-5, room-6, room-7, room-8, room-9, 2 more)");
  assert.equal(missingOf({}), "something");
});

test("a check that still finds things missing after three passes says so at once, naming what did not go and why", async () => {
  const w = world({ checks: [false, false, false] });
  w.failed = [{ key: "skill:b1:tidy", kind: "skill", label: "tidy", error: "dusk bot on this computer did not answer. Try again in a moment." },
    { key: "app-event:e1", kind: "app-event", label: "Reply to email", error: "This app automation stays on the computer it came from.", final: true }];
  await w.home.kick();
  assert.equal(w.journal.failure.code, "incomplete");
  assert.ok(w.now() - w.journal.failingSince < FAILING_LINE_MS, "not a day later");
  assert.deepEqual(w.home.view(), { place: "Office", phase: "copy", failing: { error: INCOMPLETE, items: [
    { label: "tidy", error: "dusk bot on this computer did not answer. Try again in a moment." },
    { label: "Reply to email", error: "This app automation stays on the computer it came from." }] } });
});

test("a move done while a connector stayed on this computer names it on the done line, with what it needs", async () => {
  const w = world();
  w.notes = [{ kind: "stayed", connection: "fetch", needs: "uvx" }, { kind: "stayed", connection: "easy" }];
  await w.home.kick();
  assert.equal(w.journal.phase, "done");
  assert.deepEqual(w.home.view().stayed, [{ name: "fetch", needs: "uvx" }, { name: "easy" }]);
  w.notes = [];
  assert.deepEqual(w.home.view().stayed, [{ name: "fetch", needs: "uvx" }, { name: "easy" }], "kept with the move, not read again");
});

/** A check that finds the same things missing on every pass: one attachment and one bot's memory note that sending again
 * never carries (a file gone from this computer, a note the server can't keep). */
const stuckReport = (extra = {}) => ({ ok: false, gaps: { items: [], memory: [{ bot: "b1", path: "memory/notes.md" }], conversations: [] },
  chats: [{ threadId: "t1", missing: 2, unstamped: 0, path: "equal" }], attachments: ["a1.mp3"], secrets: { equal: [], differs: [], missing: [] },
  names: { b1: "Scout" }, owners: { t1: "b1" }, ...extra });

test("what sending again never carries stays on this computer once two tries ended the same way, and the rest moves", async () => {
  // Seen on a customer's PC (0.1.140): the check found the same things missing on every pass, so the move failed 94 times
  // in a week, freezing the computer each hour, and the line only said "Some of this computer's things did not reach the server".
  const w = world({ checks: [stuckReport(), stuckReport(), stuckReport(), stuckReport(), stuckReport(), stuckReport()] });
  await w.home.kick();
  assert.equal(w.journal.phase, "copy", "the first try that ends this way still goes again: the server may have been busy");
  assert.equal(w.journal.failure.code, "incomplete");
  assert.equal(w.journal.gaps, "1 memory, 1 chats (2 rows), 1 attachments");
  assert.equal(w.home.view().failing.error, INCOMPLETE, "the line says what happens next, not only that it failed");
  assert.equal(w.server.frozen, false);

  w.advance(FROZEN_RETRY_MS);
  await w.tick();
  assert.equal(w.journal.phase, "done", "the next try ending the same way moves the rest");
  assert.equal(w.server.frozen, true);
  assert.deepEqual(w.journal.left, [
    { label: "Scout", error: "One of its memory notes didn't reach the other computer." },
    { label: "Scout", error: "Part of one chat didn't reach the other computer." },
    { label: "An attachment", error: "It didn't reach the other computer." },
  ]);
  assert.deepEqual(w.home.view().left, w.journal.left, "the done line says what stayed here");
  for (const key of ["gapKey", "gaps", "stuck", "frozenTries", "failure"]) assert.equal(w.journal[key], undefined, `${key} is cleared once done`);
});

test("a move keeps trying while sending again carries something, or something new goes missing", async () => {
  // Pass by pass the gaps shrink: sending again is working, so this is no reason to leave anything behind.
  const shrinking = world({ checks: [stuckReport(), stuckReport({ attachments: [] }), stuckReport({ attachments: [] }),
    stuckReport(), stuckReport({ attachments: [] }), stuckReport({ attachments: [] })] });
  shrinking.journal = { v: 1, phase: "copy", cloud: { origin: SERVER, account: "acct-1", name: "Office" }, failure: { phase: "check", code: "incomplete", count: 3, since: 1, at: 1 } };
  await shrinking.relaunch().kick();
  assert.equal(shrinking.journal.phase, "copy");
  assert.equal(shrinking.journal.failure.code, "incomplete");

  // The try before found other things missing than this one: both go again.
  const other = world({ checks: [stuckReport(), stuckReport(), stuckReport()] });
  other.journal = { v: 1, phase: "copy", cloud: { origin: SERVER, account: "acct-1", name: "Office" }, failure: { phase: "check", code: "incomplete", count: 1, since: 1, at: 1 }, gapKey: "not-these" };
  await other.relaunch().kick();
  assert.equal(other.journal.phase, "copy");
  assert.notEqual(other.journal.gapKey, "not-these");

  // A journal an older app wrote, failing this way with no gaps kept: the first try that ends the same way moves the rest.
  const older = world({ checks: [stuckReport(), stuckReport(), stuckReport()] });
  older.journal = { v: 1, phase: "copy", cloud: { origin: SERVER, account: "acct-1", name: "Office" }, failure: { phase: "check", code: "incomplete", count: 94, since: 1, at: 1 }, tries: 94 };
  await older.relaunch().kick();
  assert.equal(older.journal.phase, "done");
  assert.equal(older.journal.left.length, 3);
});

test("a move that keeps failing frozen waits twice as long each time, up to half a day, so this computer is not stopped every hour", async () => {
  const w = world({ moves: Array.from({ length: 12 }, (_, at) => (at % 2 ? new Error("The server could not add the chats.") : undefined)) });
  const waits = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    await w.tick();
    waits.push((w.journal.retryAt - w.now()) / FROZEN_RETRY_MS);
    w.advance(w.journal.retryAt - w.now());
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 12, 12]);
  assert.equal(FROZEN_RETRY_MAX_MS, 12 * FROZEN_RETRY_MS);
  assert.equal(w.server.freezes, 6, "one freeze a try, never more");
  await w.home.retry();
  assert.equal(w.server.freezes, 7, "Try again still goes at once");

  const unnamed = world({ checks: [false, false, false, false, false, false] });
  unnamed.journal = { v: 1, phase: "copy", cloud: { origin: SERVER, account: "acct-1", name: "Office" }, failure: { phase: "check", code: "incomplete", count: 2, since: 1, at: 1 } };
  await unnamed.relaunch().kick();
  assert.equal(unnamed.journal.phase, "copy", "a check that can't say what it misses never leaves anything behind");
});

test("a move done without what the server refused for good names it on the done line", async () => {
  const w = world();
  w.failed = [{ key: "app-event:e1", kind: "app-event", label: "Reply to email", error: "This app automation stays on the computer it came from.", final: true }];
  await w.home.kick();
  assert.equal(w.journal.phase, "done");
  assert.deepEqual(w.home.view().left, [{ label: "Reply to email", error: "This app automation stays on the computer it came from." }]);
  w.failed = [];
  assert.deepEqual(w.home.view().left, [{ label: "Reply to email", error: "This app automation stays on the computer it came from." }], "kept with the move, not read again");
});

test("a check that still fails after three passes lifts the freeze and tries again in an hour; a day of it shows Try again", async () => {
  const w = world({ checks: [false, false, false] });
  await w.home.kick();
  assert.equal(w.checked, CHECK_PASSES);
  assert.deepEqual(w.passes, ["copy", "final", "final", "final"]);
  assert.equal(w.journal.phase, "copy");
  assert.equal(w.server.frozen, false, "a failure never leaves this computer frozen");
  assert.equal(w.server.unfreezes, 1);
  assert.deepEqual(w.switchedOn(), [], "a failure never switches anything on");
  assert.equal(w.journal.retryAt, w.now() + FROZEN_RETRY_MS);
  await w.home.kick();
  assert.equal(w.passes.length, 4, "not before the hour is up");

  w.advance(FROZEN_RETRY_MS);
  await w.tick();
  assert.equal(w.journal.phase, "done", "the next try goes through");
  assert.equal(w.server.frozen, true);

  const failing = world({ moves: Array.from({ length: 40 }, () => Object.assign(new Error("The server did not answer."), { status: 503 })) });
  await failing.home.kick();
  assert.equal(failing.home.view().failing, undefined);
  for (let hour = 0; hour < 25; hour++) { failing.advance(FROZEN_RETRY_MS); await failing.tick(); }
  assert.ok(failing.now() - failing.journal.failingSince >= FAILING_LINE_MS);
  assert.deepEqual(failing.home.view(), { place: "Office", phase: "copy", failing: { error: "The server did not answer." } });
  failing.journal.retryAt = failing.now() + FROZEN_RETRY_MS;
  await failing.home.retry();
  assert.ok(failing.passes.length > 25, "Try again goes now, not at the next hourly try");
});

test("a frozen pass the server refused for too many connections lifts the freeze and goes again in minutes, never an hour", async () => {
  const limited = new Error("Request failed.", { cause: new Error("Request failed.", { cause: Object.assign(new Error("Request failed."), { status: 429 }) }) });
  const w = world({ moves: [undefined, limited] });
  await w.home.kick();
  assert.deepEqual(w.passes, ["copy", "final"]);
  assert.equal(w.journal.phase, "copy");
  assert.equal(w.server.frozen, false, "the freeze is lifted");
  assert.equal(w.journal.hourly, undefined);
  assert.equal(w.journal.retryAt, w.now() + COPY_RETRY_MS[0]);
  w.advance(COPY_RETRY_MS[0]);
  await w.tick();
  assert.equal(w.journal.phase, "done");
});

test("an app killed at any phase goes on from the journal: nothing is switched on twice, and nothing is lifted after the switch", async () => {
  for (const at of ["copy", "wait", "freeze", "final", "check", "switch"]) {
    const w = world();
    // The crash: the journal as it was written at `at`, the server as it was then, and a new app.
    w.journal = { v: 1, phase: at, cloud: { origin: SERVER, account: "acct-1", name: "Office" }, startedAt: 1, ...(at === "switch" ? { switched: { "routine:r1": true } } : {}) };
    w.server.frozen = ["freeze", "final", "check", "switch"].includes(at);
    await w.relaunch().kick();
    assert.equal(w.journal.phase, "done", at);
    assert.equal(w.server.frozen, true, at);
    assert.equal(w.server.unfreezes, 0, `${at}: a resumed move never lifts the freeze when nothing failed`);
    const routes = w.switchedOn();
    assert.equal(new Set(routes).size, routes.length, `${at}: each automation switched on once`);
    if (at === "switch") assert.ok(!routes.includes("/api/routines/r1"), "one switched on before the crash is not switched on again");
    if (at === "copy") assert.deepEqual(w.passes, ["copy", "final"], at);
    if (["wait", "freeze", "final"].includes(at)) assert.deepEqual(w.passes, ["final"], at);
    if (["check", "switch"].includes(at)) assert.deepEqual(w.passes, [], at);
  }
});

test("before the switch, a server forgotten in this app lifts the freeze", async () => {
  const ended = world();
  ended.journal = { v: 1, phase: "check", cloud: { origin: SERVER, account: "acct-1", name: "Office" } };
  ended.server.frozen = true;
  ended.cloud.ended = true;
  await ended.relaunch().kick();
  assert.equal(ended.server.frozen, false);
  assert.equal(ended.journal, null);

  const never = world();
  never.server.frozen = true;
  await never.home.kick();
  assert.equal(never.journal, null, "a frozen server no move knows of is never moved or lifted");
  assert.equal(never.server.frozen, true);
});

test("choosing another server never moves this computer's copy, nor lifts its freeze once the move is done", async () => {
  const w = world();
  await w.home.kick();
  w.cloud.account = "acct-2";
  await w.home.kick();
  assert.equal(w.journal.phase, "done");
  assert.equal(w.server.frozen, true);

  const fresh = world();
  fresh.journal = { v: 1, phase: "copy", cloud: { origin: SERVER, account: "acct-1", name: "Office" } };
  fresh.cloud.account = "acct-2";
  await fresh.relaunch().kick();
  assert.deepEqual(fresh.passes, []);
});

test("a newer app tops up once from the frozen copy", async () => {
  const w = world();
  await w.home.kick();
  w.version = "0.1.122";
  await w.relaunch().kick();
  assert.deepEqual(w.passes, ["copy", "final", "final"]);
  await w.relaunch().kick();
  assert.equal(w.passes.length, 3, "once per version");
});

test("a top-up nothing answered (the app's server still starting) goes again in a minute; one refused waits its hour", async () => {
  const w = world({ moves: [undefined, undefined, new TypeError("fetch failed"), Object.assign(new Error("This app isn't signed in."), { code: "session" })] });
  await w.home.kick();
  w.version = "0.1.122";
  await w.relaunch().kick();
  assert.deepEqual(w.passes, ["copy", "final", "final"]);
  assert.equal(w.journal.retryAt, w.now() + MINUTE);
  w.advance(MINUTE);
  await w.tick();
  assert.deepEqual(w.passes, ["copy", "final", "final", "final"], "tried again a minute later");
  assert.equal(w.journal.retryAt, w.now() + HOUR, "a refusal waits the hour");
  w.advance(MINUTE);
  await w.tick();
  assert.equal(w.passes.length, 4);
  w.advance(HOUR);
  await w.tick();
  assert.deepEqual([w.passes.length, w.journal.version], [5, "0.1.122"]);
});

test("automations switch on through their own routes, and the done line counts only what both sides hold", () => {
  assert.deepEqual(switchOn("routine:r1"), { method: "PATCH", route: "/api/routines/r1", body: { enabled: true } });
  assert.deepEqual(switchOn("call:c1"), { method: "PATCH", route: "/api/calendar-calls/c1", body: {} });
  assert.deepEqual(switchOn("app-event:a1"), { method: "PATCH", route: "/api/app-triggers/a1", body: { enabled: true } });
  assert.equal(switchOn("bot:b1"), null);
  assert.deepEqual(arrivedCounts({ items: [{ key: "bot:a", kind: "bot" }, { key: "bot:b", kind: "bot" }, { key: "1password", kind: "1password" }], conversations: [{ threadId: "t1" }, { threadId: "t2" }] },
    { items: [{ key: "bot:a", kind: "bot" }, { key: "1password", kind: "1password" }], conversations: [{ threadId: "t1" }] }),
  { bots: 1, skills: 0, logins: 0, onePassword: true, chats: 1, routines: 0 });
});

test("a move whose copy or switch failed waits before it tries again", async () => {
  const w = world({ moves: [Object.assign(new Error("The server did not answer."), { status: 503 })] });
  await w.home.kick();
  assert.equal(w.journal.phase, "copy");
  assert.ok(w.journal.retryAt > w.now());
  await w.home.kick();
  assert.deepEqual(w.passes, ["copy"], "not again at once, however often the app looks");
  w.advance(COPY_RETRY_MS[0]);
  await w.tick();
  assert.equal(w.journal.phase, "done");

  const s = world();
  let refusing = true;
  s.cloudAnswer = (method) => (refusing && method === "PATCH" ? reply(503, { error: "Bad gateway" }) : null);
  await s.home.kick();
  assert.equal(s.journal.phase, "switch");
  const tried = s.switchedOn().length;
  await s.home.kick();
  await s.home.kick();
  assert.equal(s.switchedOn().length, tried, "each look of the app is not another try");
  refusing = false;
  s.advance(2 * 60_000 + 1);
  await s.tick();
  assert.equal(s.journal.phase, "done");
  assert.equal(s.server.unfreezes, 0, "never lifted after the switch");
});

test("an automation the server refuses for good stays off there and is named on the done line, so the move still finishes", async () => {
  const w = world();
  w.cloudAnswer = (method, route) => (method === "PATCH" && route === "/api/routines/r1" ? reply(400, { error: "Checks need a bot routine that repeats" }) : null);
  await w.home.kick();
  assert.equal(w.journal.phase, "done", "one refused automation never holds the move in its switch");
  assert.deepEqual(w.switchedOn().sort(), ["/api/calendar-calls/c1", "/api/routines/r1", "/api/webhooks/w1"], "the rest are switched on, the refused one asked once");
  assert.ok(w.cloudCalls.some(([, route]) => route === "/api/cloud-send/arrived"));
  assert.deepEqual(w.home.view().left, [{ label: "Morning brief", error: "It arrived switched off. Checks need a bot routine that repeats" }]);
  assert.equal(w.journal.refused, undefined);
  assert.equal(w.server.unfreezes, 0);

  const s = world();
  let answer = 403;
  s.cloudAnswer = (method) => (answer && method === "PATCH" ? reply(answer, { error: "Only the server's owner can do that." }) : null);
  await s.home.kick();
  assert.equal(s.journal.phase, "switch", "a session the server refuses is tried again, never taken as the automation's own refusal");
  s.advance(24 * HOUR);
  await s.tick();
  assert.equal(s.home.view().failing?.error, "Only the server's owner can do that.", "a day of a switch that can't go says so, with Try again");
  answer = 0;
  await s.home.retry();
  assert.equal(s.journal.phase, "done", "Try again goes at once, not at the next wait");
});
