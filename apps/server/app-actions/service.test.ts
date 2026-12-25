import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer as createPlainServer } from "node:http";
import { createServer } from "node:https";
import { createServer as createSocketServer, type AddressInfo } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { PASS } from "../routes/table.ts";
import { startStandInApp, type StandInApp } from "../testing/stand-in-app.ts";
import { makeTestTls } from "../testing/test-tls.ts";
import type { AppEventRun, AppRun } from "./contract.ts";
import { askPackage } from "./package-process.ts";
import { createPackageStore } from "./packages.ts";
import { createAppActions } from "./service.ts";
import { offLimitsFor } from "./tako-itself.ts";

let app: StandInApp;
let dataDir: string;
let actions: ReturnType<typeof createAppActions>;

beforeAll(async () => {
  app = await startStandInApp();
  dataDir = mkdtempSync(join(tmpdir(), "app-actions-"));
  actions = createAppActions({ dataDir, catalog: app.catalog, offLimits: () => [] });
  await actions.describe("stand-in", "list_notes");
});
afterAll(async () => {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
});

async function closedPort(): Promise<number> {
  const server = createSocketServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const packageFolder = (entry: StandInApp["catalog"]["apps"][number]) => createPackageStore(join(dataDir, "providers", "app-packages")).folder(entry);
const access = (token = app.key.token) => actions.accessFor("stand-in", { way: "key", values: { ...app.key, token } });
const run = (action: string, input: Record<string, unknown> = {}, more: Partial<AppRun> = {}) => actions.run({ app: "stand-in", action, access: access(), input, files: [], ...more });

describe("running an app's action", () => {
  it("reads, adds and deletes in the app", async () => {
    expect(await run("list_notes", { limit: "1" })).toEqual({ ok: true, output: [{ id: "1", text: "First note" }], files: [] });
    expect(await run("add_note", { text: "Milk" })).toMatchObject({ ok: true, output: { text: "Milk", color: "yellow" } });
    const added = app.notes.find((note) => note.text === "Milk")!;
    expect(await run("delete_note", { id: added.id })).toMatchObject({ ok: true });
    expect(app.notes.map((note) => note.text)).not.toContain("Milk");
  });

  it("sends a file along and gives one back", async () => {
    const files = [{ ref: "a", name: "list.txt", bytes: Buffer.from("eggs") }];
    expect(await run("send_mail", { to: ["a@example.com"], subject: "Hi", body: "Text", attachment: { $file: "a" } }, { files })).toMatchObject({ ok: true });
    expect(app.mails.at(-1)).toEqual({ to: ["a@example.com"], subject: "Hi", body: "Text", attachment: { name: "list.txt", text: "eggs" } });

    const result = await run("get_file", { name: "report.txt" });
    if (!result.ok) throw new Error(result.message);
    expect(result.output).toEqual({ file: { $file: result.files[0]!.ref } });
    expect(result.files.map((file) => [file.name, Buffer.from(file.bytes).toString()])).toEqual([["report.txt", "contents of report.txt"]]);
  });

  it("takes no file over 25 MB, also when an action gives the bytes themselves", async () => {
    expect(await run("give_bytes", { size: 3 })).toMatchObject({ ok: true, files: [{ bytes: Buffer.alloc(3) }] });
    expect(await run("give_bytes", { size: 25 * 1024 * 1024 + 1 })).toMatchObject({ ok: false, message: expect.stringContaining("25 MB") });
  });

  it("refuses input that doesn't fit before the app hears of it", async () => {
    const before = app.requests.length;
    expect(await run("add_note", {})).toMatchObject({ ok: false, why: "wrong-input", message: expect.stringContaining("text") });
    expect(await run("add_note", { text: "a", colour: "blue" })).toMatchObject({ ok: false, why: "wrong-input", message: expect.stringContaining("colour") });
    expect(await run("add_note", { text: "a", color: "green" })).toMatchObject({ ok: false, why: "wrong-input", message: expect.stringContaining('"yellow","blue"') });
    expect(await run("wait_for_reply")).toMatchObject({ ok: false, why: "wrong-input" });
    expect(app.requests.length).toBe(before);
  });

  it("takes each choice a field offers", async () => {
    expect(await run("add_note", { text: "Tea", color: "blue" })).toMatchObject({ ok: true, output: { color: "blue" } });
  });

  it("doesn't call it wrong input once the app has been asked for something", async () => {
    expect(await run("wait_for_reply", { text: "Half done" })).toMatchObject({ ok: false, why: "unknown" });
    expect(app.notes.map((note) => note.text)).toContain("Half done");
  });

  it.each([[401, "signed-out"], [403, "not-allowed"], [404, "wrong-input"], [429, "too-many-requests"], [500, "unknown"]])("says what an answer of %i means", async (status, why) => {
    expect(await run("custom_api_call", { method: "GET", path: `/answer/${status}` })).toEqual({ ok: false, why, status, message: `Answered ${status}` });
  });

  it("says when the app turns the access down, and never repeats the access", async () => {
    const result = await run("list_notes", {}, { access: access("an-old-token-that-ended") });
    expect(result).toEqual({ ok: false, why: "signed-out", status: 401, message: "The app doesn't know Bearer •••." });
  });

  it("takes a refusal inside a good answer for one", async () => {
    expect(await run("custom_api_call", { method: "GET", path: "/inside" })).toMatchObject({ ok: false, why: "signed-out" });
  });

  it("starts nothing when the last check refuses, the app can't be reached or it was stopped before", async () => {
    const before = app.requests.length;
    expect(await run("add_note", { text: "x" }, { beforeStart: () => { throw new Error("Not allowed any more."); } })).toEqual({ ok: false, why: "not-started", message: "Not allowed any more." });
    let lastCheck = false;
    expect(await run("add_note", { text: "x" }, { signal: AbortSignal.abort(), beforeStart: () => { lastCheck = true; } })).toMatchObject({ ok: false, why: "not-started" });
    expect(lastCheck).toBe(false);
    const nowhere = actions.accessFor("stand-in", { way: "key", values: { address: `http://127.0.0.1:${await closedPort()}`, token: "t" } });
    expect(await run("add_note", { text: "x" }, { access: nowhere })).toMatchObject({ ok: false, why: "not-started" });
    expect(app.requests.length).toBe(before);
  });

  it("can't say whether a stopped or slow action happened", async () => {
    const stop = new AbortController();
    const running = run("add_slowly", { text: "Stopped" }, { signal: stop.signal });
    await expect.poll(() => app.notes.some((note) => note.text === "Stopped"), { timeout: 15_000 }).toBe(true);
    stop.abort();
    expect(await running).toMatchObject({ ok: false, why: "unknown" });
    const impatient = createAppActions({ dataDir, catalog: app.catalog, timeLimitMs: 300, offLimits: () => [] });
    expect(await impatient.run({ app: "stand-in", action: "add_slowly", access: access(), input: { text: "Slow" }, files: [] })).toMatchObject({ ok: false, why: "unknown" });
  });
});

describe("running an app's event", () => {
  const event = (name: string, step: "start" | "read" | "renew" | "stop", more: Partial<AppEventRun> = {}) =>
    actions.runEvent({ app: "stand-in", event: name, step, access: access(), input: {}, memory: {}, ...more });
  const memoryOf = async (ran: ReturnType<typeof event>) => { const result = await ran; if (!result.ok) throw new Error(result.message); return result.memory; };

  it("lists each event with how the app tells of it, and none that starts by a button", async () => {
    const folder = await packageFolder(app.catalog.apps[0]!);
    const described = await askPackage("index.cjs", folder, { do: "describe" });
    expect(described.do === "describe" && described.events.map(({ name, way }) => ({ name, way }))).toEqual(app.catalog.events["stand-in"]!.map(({ name, way }) => ({ name, way })));
  });

  it("finds nothing old at the start, then only what is new, once", async () => {
    const started = await memoryOf(event("new_note", "start"));
    expect(await event("new_note", "read", { memory: started })).toMatchObject({ ok: true, items: [] });
    await run("add_note", { text: "Fresh" });
    const found = await event("new_note", "read", { memory: started });
    expect(found).toMatchObject({ ok: true, items: [{ text: "Fresh" }] });
    expect(await event("new_note", "read", { memory: await memoryOf(Promise.resolve(found)) })).toMatchObject({ ok: true, items: [] });
    expect(await event("new_note", "read", { memory: started })).toMatchObject({ ok: true, items: [{ text: "Fresh" }] });
  });

  it("signs the address up at the app, reads what is sent there and takes it back", async () => {
    const input = { list: { id: "l1" } }, address = "https://home.example/hooks/x";
    const memory = await memoryOf(event("note_added", "start", { input, address }));
    expect(app.hooks.map((hook) => hook.url)).toEqual([address]);
    const sent = (body: unknown, queryParams = {}) => ({ method: "POST", headers: {}, queryParams, body, rawBody: JSON.stringify(body) });
    expect(await event("note_added", "read", { input, memory, sent: sent({ text: "Hi" }) })).toMatchObject({ ok: true, items: [{ text: "Hi" }] });
    expect(await event("note_added", "read", { input, memory, sent: sent({ ping: true }) })).toMatchObject({ ok: true, items: [] });
    expect(await event("note_added", "read", { input, memory, sent: sent({}, { challenge: "42" }) })).toMatchObject({ ok: true, items: [], reply: { status: 200, body: "42" } });
    await event("note_added", "stop", { input, memory });
    expect(app.hooks).toEqual([]);
  });

  it("lets an event reach what the package itself names, and nothing the event names", async () => {
    const reads = (body: unknown) => event("note_added", "read", { input: { list: "Groceries" }, sent: { method: "POST", headers: {}, queryParams: {}, body, rawBody: JSON.stringify(body) } });
    const refused = { ok: false, message: expect.stringContaining("isn't an address the app uses") };
    expect(await reads({ file: "a.json" })).not.toMatchObject(refused);
    expect(await reads({ fetch: "https://elsewhere.invalid/a.json" })).toMatchObject(refused);
    expect(await reads({ fetch: "https://files.stand-in.invalid:8443/a.json" })).toMatchObject(refused);
  });

  const readsInside = (account: AppEventRun["access"], feed?: string) =>
    createAppActions({ dataDir, catalog: app.catalog, offLimits: (asked) => offLimitsFor(asked).filter(({ closedPorts }) => closedPorts === "all") })
      .runEvent({ app: "stand-in", event: "new_note", step: "read", access: account, input: feed ? { feed } : {}, memory: {} });
  const keptOut = { ok: false, message: expect.stringContaining("private network") };

  it("keeps an event away from this computer and private networks, unless the account itself is there", async () => {
    const read = (feed?: string) => readsInside(access(), feed);
    const inside = app.key.address.replace("127.0.0.1", "localhost");
    expect(await read()).toMatchObject({ ok: true });
    const before = app.requests.length;
    for (const feed of [`${inside}/inside`, `${app.key.address}/go/${encodeURIComponent(`${inside}/inside`)}`, "http://169.254.169.254/latest", "http://192.168.0.1/", "http://[64:ff9b::10.0.0.1]/"]) {
      expect(await read(feed)).toMatchObject(keptOut);
    }
    expect(app.requests.slice(before).map((request) => request.path)).not.toContain("/inside");
  });

  it("lets an event go inside only to the port the account names, and never to a cloud's metadata address", async () => {
    const { port } = new URL(app.key.address), at = (values: Record<string, string>) => actions.accessFor("stand-in", { way: "key", values: { ...app.key, ...values } });
    expect(await readsInside(at({ host: "localhost", port }), `http://localhost:${port}/inside`)).toMatchObject({ ok: true });
    expect(await readsInside(access(), `http://127.0.0.1:${await closedPort()}/`)).toMatchObject(keptOut);
    expect(await readsInside(at({ address: "http://169.254.169.254" }))).toMatchObject(keptOut);
  });

  it("doesn't take an address in the app's sign-in reply for the account's own", async () => {
    const inside = app.key.address.replace("127.0.0.1", "localhost");
    const signedIn = actions.accessFor("stand-in", { way: "sign-in", tokens: { access_token: app.key.token, server_url: inside }, values: { address: app.key.address } });
    expect(await readsInside(signedIn)).toMatchObject({ ok: true });
    expect(await readsInside(signedIn, `${inside}/inside`)).toMatchObject(keptOut);
  });

  it("never repeats a routine's secret address in what went wrong or what happened", async () => {
    const path = "a1".repeat(32), address = `https://home.example/hooks/${path}`, input = { list: "Groceries" };
    const failed = await event("note_added", "renew", { input, address });
    expect(failed).toMatchObject({ ok: false, message: expect.stringContaining("There is no hook for https://home.example/hooks/") });
    const told = await event("note_added", "read", { input, address, sent: { method: "POST", headers: {}, queryParams: {}, body: { hook: address }, rawBody: "" } });
    expect(told).toMatchObject({ ok: true, items: [{ hook: expect.stringContaining("https://home.example/hooks/") }] });
    expect(JSON.stringify([failed, told])).not.toContain(path);
  });

  it("looks up what an event's setting can be", async () => {
    expect(await actions.choices({ app: "stand-in", action: "note_added", of: "event", access: access(), input: {}, field: "list" })).toEqual([{ label: "Groceries", value: { id: "l1" } }]);
  });

  it("says when the app turns the access down", async () => {
    expect(await event("new_note", "read", { access: access("an-old-token-that-ended") })).toMatchObject({ ok: false, why: "signed-out" });
  });
});

describe("what a package can reach", () => {
  it("sees no environment, no files, no programs and not the app's process", async () => {
    const secret = join(dataDir, "secret.txt");
    writeFileSync(secret, "private");
    const result = await run("look_around", { path: secret });
    expect(result).toMatchObject({ ok: true, output: { env: [], disk: "refused: ERR_ACCESS_DENIED", write: "refused: ERR_ACCESS_DENIED", program: "refused: ERR_ACCESS_DENIED", database: expect.stringMatching(/^refused/u), parent: "refused: TypeError" } });
  });

  it("is refused a site with a bad certificate though it turns the check off", async () => {
    let asked = 0;
    const site = createServer(makeTestTls(dataDir)!, (_request, response) => { asked += 1; response.end("{}"); });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    const result = await run("visit", { url: `https://localhost:${(site.address() as AddressInfo).port}/` });
    await new Promise((resolve) => site.close(resolve));
    expect(result).toMatchObject({ ok: false, why: "not-started" });
    expect(asked).toBe(0);
  });
});

describe("Tako's own addresses", () => {
  const OTHER_APP = `require("node:http").createServer((request, response) => {
    const to = new URL(request.url, "http://x").searchParams.get("to");
    response.writeHead(to ? 302 : 200, to ? { location: to } : {}).end(JSON.stringify({ from: "another app" }));
  }).listen(0, "127.0.0.1", function () { console.log(this.address().port); })`;
  const elsewhere = Object.values(networkInterfaces()).flat().filter((one) => one && !one.internal && one.family === "IPv4").map((one) => one!.address);

  it("can't be opened by an app, whatever name or redirect leads there, while other apps on this computer can", async () => {
    let asked = 0;
    const tako = createPlainServer((_request, response) => { asked += 1; response.end("{}"); });
    await new Promise<void>((resolve) => tako.listen(0, resolve));
    const { port } = tako.address() as AddressInfo;
    const other = spawn(process.execPath, ["-e", OTHER_APP], { stdio: ["ignore", "pipe", "inherit"] });
    const otherApp = `http://127.0.0.1:${String((await once(other.stdout, "data"))[0]).trim()}/`;
    const guarded = createAppActions({ dataDir, catalog: app.catalog });
    const visit = (url: string) => guarded.run({ app: "stand-in", action: "visit", access: access(), input: { url }, files: [] });
    const own = ["127.0.0.1", "127.8.8.8", "localhost", "0.0.0.0", "[::1]", "[::ffff:127.0.0.1]", ...elsewhere].map((host) => `http://${host}:${port}/`);
    try {
      expect(await visit(otherApp)).toMatchObject({ ok: true, output: { from: "another app" } });
      const answers = await Promise.all([...own, `${otherApp}?to=${encodeURIComponent(own[2]!)}`, "http://100.101.102.103:8797/"].map(visit));
      for (const answer of answers) expect(answer).toMatchObject({ ok: false, message: "That address belongs to Tako itself. An app can't open it." });
      expect(asked).toBe(0);
    } finally {
      other.kill();
      tako.close();
    }
  });
});

describe("checking a key", () => {
  it("ends the app's process when nobody waits for the answer any more", async () => {
    let left = false;
    const silent = createPlainServer((request) => { request.socket.on("close", () => { left = true; }); });
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const waiting = new AbortController();
    const answer = actions.check("stand-in", actions.accessFor("stand-in", { way: "key", values: { ...app.key, address: `http://127.0.0.1:${(silent.address() as AddressInfo).port}` } }), waiting.signal);
    await once(silent, "request");
    waiting.abort();
    expect(await answer).toMatchObject({ ok: false });
    await expect.poll(() => left).toBe(true);
    silent.close();
  });
});

describe("a raw call", () => {
  it("reaches a path of the app's own address with the account's access", async () => {
    expect(await run("custom_api_call", { method: "POST", path: "/notes", body: { text: "Raw" } })).toMatchObject({ ok: true, output: { text: "Raw" } });
  });

  it.each([
    ["a full address", { path: "https://example.com/x" }], ["an address without a scheme", { path: "//example.com/x" }], ["a backslash", { path: "/\\example.com" }],
    ["a step up", { path: "/notes/../../admin" }], ["an encoded step up", { path: "/notes/%2e%2E/admin" }], ["a step up behind an encoded slash", { path: "/notes/..%2fadmin" }], ["a step in place", { path: "/./notes" }],
    ["another sign-in", { path: "/notes", headers: { Authorization: "Bearer mine" } }], ["another method in a header", { path: "/notes", headers: { "X-HTTP-Method-Override": "DELETE" } }],
    ["a key in the address", { path: "/notes?access_token=mine" }], ["a field we don't know", { path: "/notes", followRedirects: true }],
  ])("refuses %s before the app hears of it", async (_what, input) => {
    const before = app.requests.length;
    expect(await run("custom_api_call", { method: "GET", ...input })).toMatchObject({ ok: false, why: "wrong-input" });
    expect(app.requests.length).toBe(before);
  });

  it("doesn't follow the app to another address", async () => {
    const result = await run("custom_api_call", { method: "GET", path: `/go/${encodeURIComponent(`http://localhost:${await closedPort()}/x`)}` });
    expect(result).toMatchObject({ ok: false, why: "unknown", message: "This call may only reach the app's own address." });
  });

  it("keeps to the port and the scheme of the app's address, not only its name", async () => {
    let asked = 0;
    const neighbour = createPlainServer((_request, response) => { asked += 1; response.end("{}"); });
    await new Promise<void>((resolve) => neighbour.listen(0, "127.0.0.1", resolve));
    const { port } = neighbour.address() as AddressInfo;
    for (const to of [`http://127.0.0.1:${port}/x`, `${app.key.address.replace("http:", "https:")}/x`]) {
      expect(await run("custom_api_call", { method: "GET", path: `/go/${encodeURIComponent(to)}` })).toMatchObject({ ok: false, message: "This call may only reach the app's own address." });
    }
    expect(asked).toBe(0);
    neighbour.close();
  });
});

it("lists an app's actions, and says so when an address names no app", async () => {
  const get = async (path: string) => {
    let answer: { status: number; body: unknown } | undefined;
    const context = { path, method: "GET", json: (_res: unknown, status: number, body: unknown) => { answer = { status, body }; } };
    expect(await actions.routes(context as never)).not.toBe(PASS);
    return answer;
  };
  expect(await get("/api/connectors/apps/stand-in/actions")).toMatchObject({ status: 200, body: expect.arrayContaining([expect.objectContaining({ name: "list_notes" })]) });
  for (const name of ["%E0%A4%A", "nothing", "constructor"]) expect(await get(`/api/connectors/apps/${name}/actions`), name).toMatchObject({ status: 404 });
});

describe("the package on disk", () => {
  it("isn't used when it isn't the one the list names", async () => {
    const [entry] = app.catalog.apps;
    const other = createAppActions({ dataDir: mkdtempSync(join(dataDir, "other-")), catalog: { ...app.catalog, apps: [{ ...entry!, files: [{ ...entry!.files[0]!, integrity: "sha512-AAAA" }] }] } });
    expect(await other.run({ app: "stand-in", action: "list_notes", access: access(), input: {}, files: [] })).toMatchObject({ ok: false, why: "not-started" });
  });

  it("is replaced by the version of the list", async () => {
    const folder = mkdtempSync(join(dataDir, "update-"));
    const [entry] = app.catalog.apps;
    await createAppActions({ dataDir: folder, catalog: app.catalog }).describe("stand-in", "list_notes");
    await createAppActions({ dataDir: folder, catalog: { ...app.catalog, apps: [{ ...entry!, version: "1.0.1" }] } }).describe("stand-in", "list_notes");
    expect(readdirSync(join(folder, "providers", "app-packages"))).toEqual(["stand-in@1.0.1"]);
  });
});

describe("connecting", () => {
  it("checks a key and says whose it is", async () => {
    expect(await actions.check("stand-in", access())).toEqual({ ok: true, identity: "person@example.com" });
    expect(await actions.check("stand-in", access("wrong-token"))).toEqual({ ok: false, message: "The token isn't right." });
  });

  it("gives the package a sign-in without what renews it", async () => {
    const signedIn = actions.accessFor("stand-in", { way: "sign-in", tokens: { access_token: app.key.token, refresh_token: "renews", data: { team: { refresh_token: "renews" } } }, values: { address: app.key.address } });
    expect(JSON.stringify(signedIn)).not.toContain("renews");
    expect(await run("list_notes", { limit: 1 }, { access: signedIn })).toMatchObject({ ok: true });
  });

  it("looks up a field's choices in the account", async () => {
    const choices = await actions.choices({ app: "stand-in", action: "delete_note", field: "id", access: access(), input: {} });
    expect(choices).toContainEqual({ label: "First note", value: "1" });
  });
});
