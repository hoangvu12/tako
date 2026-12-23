import assert from "node:assert/strict";
import test from "node:test";
import { installBotsElsewhere, ownBotCount, placesChosenStore, placesElsewhere, readBotCounts } from "./bots-elsewhere.mjs";

const memory = (value = null) => { let kept = value; return { read: () => { if (kept === null) throw new Error("ENOENT"); return structuredClone(kept); }, write: (next) => { kept = next; }, kept: () => kept }; };
const SERVER = { id: "srv", kind: "remote", name: "my-vps", origin: "http://vps.localhost:53713" };
const HAND = { id: "hand", kind: "remote", name: "Lab box", origin: "http://lab.example.com:8799" };

test("the server the person moved to comes first, then the other saved servers", () => {
  assert.deepEqual(placesElsewhere({ environments: [HAND, SERVER, { id: "local-2", kind: "local", name: "Work", dataDir: "/x" }], moved: { id: "srv", origin: SERVER.origin } }),
    [{ id: "srv", name: "my-vps", why: "moved" }, { id: "hand", name: "Lab box", why: "server" }]);
  assert.deepEqual(placesElsewhere({ environments: [] }), []);
});

function wire({ environments = [], chosen = placesChosenStore(memory()) } = {}) {
  const handlers = new Map(), opened = [];
  installBotsElsewhere({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) }, guard: (_channel, run) => run,
    places: () => placesElsewhere({ environments }), counts: async () => ({}), open: (id) => opened.push(id), chosen,
  });
  return { opened, call: (channel, ...args) => handlers.get(channel)({}, ...args) };
}

test("with bots on a linked server, the page is told so and opens only a place main knows", async () => {
  const w = wire({ environments: [SERVER] });
  assert.deepEqual(await w.call("elsewhere:state"), { places: [{ id: "srv", name: "my-vps", why: "server" }], chosen: false });
  assert.equal(await w.call("elsewhere:open", "elsewhere"), false);
  assert.equal(await w.call("elsewhere:open", "srv"), true);
  assert.deepEqual(w.opened, ["srv"]);
});

test("open answers only once the switch is over, so the page never drops its screen before the window leaves", async () => {
  const handlers = new Map();
  let finish;
  installBotsElsewhere({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) }, guard: (_channel, run) => run,
    places: () => placesElsewhere({ environments: [SERVER] }), counts: async () => ({}), chosen: placesChosenStore(memory()),
    open: () => new Promise((resolve) => { finish = resolve; }),
  });
  let answered = false;
  const reply = handlers.get("elsewhere:open")({}, "srv").then((value) => { answered = true; return value; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answered, false);
  finish();
  assert.equal(await reply, true);
});

test("a switch that throws answers false, so the page can say the place didn't open", async () => {
  const handlers = new Map(), lines = [];
  installBotsElsewhere({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) }, guard: (_channel, run) => run,
    places: () => placesElsewhere({ environments: [SERVER] }), counts: async () => ({}), chosen: placesChosenStore(memory()),
    open: async () => { throw new Error("unreachable"); }, log: (line) => lines.push(line),
  });
  assert.equal(await handlers.get("elsewhere:open")({}, "srv"), false);
  assert.match(lines[0], /unreachable/);
});

test("a switch that says it didn't open answers false; any other answer means it went", async () => {
  const handlers = new Map();
  let said = false;
  installBotsElsewhere({
    ipcMain: { handle: (channel, run) => handlers.set(channel, run) }, guard: (_channel, run) => run,
    places: () => placesElsewhere({ environments: [SERVER] }), counts: async () => ({}), chosen: placesChosenStore(memory()),
    open: async () => said,
  });
  assert.equal(await handlers.get("elsewhere:open")({}, "srv"), false);
  said = undefined;
  assert.equal(await handlers.get("elsewhere:open")({}, "srv"), true);
});

test("bot counts come from each place's own list as the signed-in person; unreadable places get none", async () => {
  assert.equal(ownBotCount({ bots: [{ defaultBot: {} }, { hidden: true }, {}, {}] }), 2);
  assert.equal(ownBotCount({}), null);
  const asked = [];
  const answers = { "https://a.test": { ok: true, json: async () => ({ bots: [{}, {}, {}] }) }, "https://b.test": { ok: false, json: async () => ({}) } };
  const counts = await readBotCounts({
    places: [{ id: "a", origin: "https://a.test" }, { id: "b", origin: "https://b.test" }, { id: "c", origin: "https://c.test" }],
    fetch: async (url, init) => { asked.push([url, init.credentials]); const origin = new URL(url).origin; if (origin === "https://c.test") throw new Error("down"); return answers[origin]; },
  });
  assert.deepEqual(counts, { a: 3 });
  assert.deepEqual(asked[0], ["https://a.test/api/bots?messages=0", "include"]);
});

test("the places are offered until the person picks once, here or a place, and the pick outlives a restart", async () => {
  const file = memory();
  const w = wire({ environments: [SERVER], chosen: placesChosenStore(file) });
  assert.equal((await w.call("elsewhere:state")).chosen, false);
  assert.equal(await w.call("elsewhere:stay"), true);
  assert.equal((await w.call("elsewhere:state")).chosen, true);
  assert.deepEqual(file.kept(), { chosen: true });
  assert.equal(placesChosenStore(file).chosen(), true);

  const other = memory();
  const opened = wire({ environments: [SERVER], chosen: placesChosenStore(other) });
  assert.equal(await opened.call("elsewhere:open", "nowhere"), false);
  assert.equal(other.kept(), null);
  assert.equal(await opened.call("elsewhere:open", "srv"), true);
  assert.deepEqual(other.kept(), { chosen: true });
});

test("an unreadable choice file reads as not chosen, and a write that fails still counts for this run", () => {
  const broken = { read: () => { throw new Error("bad json"); }, write: () => { throw new Error("read-only"); } };
  const store = placesChosenStore(broken);
  assert.equal(store.chosen(), false);
  store.choose();
  assert.equal(store.chosen(), true);
});
