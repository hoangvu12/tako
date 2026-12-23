import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { createServer as createSocketServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { startStandInApp, type StandInApp } from "../testing/stand-in-app.ts";
import { makeTestTls } from "../testing/test-tls.ts";
import type { AppRun } from "./contract.ts";
import { createAppActions } from "./service.ts";

let app: StandInApp;
let dataDir: string;
let actions: ReturnType<typeof createAppActions>;

beforeAll(async () => {
  app = await startStandInApp();
  dataDir = mkdtempSync(join(tmpdir(), "app-actions-"));
  actions = createAppActions({ dataDir, catalog: app.catalog });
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
    const impatient = createAppActions({ dataDir, catalog: app.catalog, timeLimitMs: 300 });
    expect(await impatient.run({ app: "stand-in", action: "add_slowly", access: access(), input: { text: "Slow" }, files: [] })).toMatchObject({ ok: false, why: "unknown" });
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

describe("a raw call", () => {
  it("reaches a path of the app's own address with the account's access", async () => {
    expect(await run("custom_api_call", { method: "POST", path: "/notes", body: { text: "Raw" } })).toMatchObject({ ok: true, output: { text: "Raw" } });
  });

  it.each([
    ["a full address", { path: "https://example.com/x" }], ["an address without a scheme", { path: "//example.com/x" }], ["a backslash", { path: "/\\example.com" }],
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
