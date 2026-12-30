import assert from "node:assert/strict";
import fs, { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createDesktopPrefs, jsonFile, registerDesktopPrefs } from "./desktop-prefs.mjs";


test("a write reaches the disk before the new file takes the old one's name", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "desktop-prefs-"));
  try {
    const file = path.join(dir, "desktop-prefs.json"), order = [];
    const watched = { ...fs, fsyncSync: fd => { order.push("fsync"); fs.fsyncSync(fd); }, renameSync: (from, to) => { order.push("rename"); fs.renameSync(from, to); } };
    jsonFile(file, watched).write({ language: "en" });
    assert.deepEqual(order, ["fsync", "rename"]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { language: "en" });
    assert.deepEqual(readdirSync(dir), ["desktop-prefs.json"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a write that fails leaves the last whole record on disk", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "desktop-prefs-"));
  try {
    const file = path.join(dir, "desktop-prefs.json");
    createDesktopPrefs(jsonFile(file)).setLanguage("de");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { language: "de" });
    // As a full disk or a file-size limit does: the file is opened and emptied, then the write fails.
    const full = { ...fs, writeFileSync: target => { fs.writeFileSync(target, ""); throw Object.assign(new Error("file too large"), { code: "EFBIG" }); } };
    const launch = createDesktopPrefs({ ...jsonFile(file, full) });
    launch.setLanguage("fr");
    assert.equal(launch.language(), "fr", "kept for this launch");
    assert.throws(() => jsonFile(file, full).write({ language: "" }), /file too large/);
    assert.deepEqual(readdirSync(dir), ["desktop-prefs.json"], "no temporary file is left behind");
    const next = createDesktopPrefs(jsonFile(file));
    assert.equal(next.language(), "de", "the last whole record survives");
    assert.equal(createDesktopPrefs(jsonFile(path.join(dir, "missing.json"))).language(), null, "no file yet");
    const notepad = path.join(dir, "config.json");
    fs.writeFileSync(notepad, `\uFEFF${JSON.stringify({ language: "ja" })}`);
    assert.deepEqual(jsonFile(notepad).read(), { language: "ja" }, "a byte-order mark, as Notepad saves on Windows");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function desktopMain({ page = event => event.page, record = null } = {}) {
  const handlers = new Map(), listeners = new Map(), told = [];
  let saved = record;
  registerDesktopPrefs({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on: (channel, listener) => listeners.set(channel, listener) },
    prefs: createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } }), page,
    languageChanged: (language, sender) => told.push([language, sender]),
    systemName: async () => "Ada Lovelace",
    loginName: () => "ada",
  });
  const ask = (channel, page, ...args) => handlers.get(channel)({ page, sender: `${page}-page` }, ...args);
  const answer = channel => page => { const event = { page }; listeners.get(channel)(event); return event.returnValue; };
  return { ask, language: answer("desktop-language:read"), told, channels: [...handlers.keys()], saved: () => saved };
}

test("a first run's default name for the profile goes to this computer's own page only", async () => {
  const main = desktopMain();
  assert.equal(await main.ask("desktop-profile:system-name", "local"), "Ada Lovelace");
  for (const page of ["server"]) assert.throws(() => main.ask("desktop-profile:system-name", page), /only available in this app's window/, page);
  assert.equal(await main.ask("desktop-profile:login-name", "local"), "ada");
  for (const page of ["server"]) assert.throws(() => main.ask("desktop-profile:login-name", page), /only available in this app's window/, page);
});

test("the app language picked on any page of the window is the one every page reads, and it outlives a restart", async () => {
  const main = desktopMain();
  for (const page of ["local", "server", null]) assert.equal(main.language(page), null, `System until a pick: ${page}`);
  assert.equal(await main.ask("desktop-language:set", "local", "en"), true);
  for (const page of ["local", "server"]) assert.equal(main.language(page), "en", page);
  assert.deepEqual(main.told, [["en", "local-page"]], "the other pages hear it");
  assert.equal(await main.ask("desktop-language:set", "server", "de"), true, "a team's or a saved server's page picks for this computer too");
  assert.equal(await main.ask("desktop-language:set", "server", "de"), true);
  assert.equal(main.language("local"), "de");
  assert.deepEqual(main.told, [["en", "local-page"], ["de", "server-page"]], "told once per change");
  assert.equal(await main.ask("desktop-language:set", "server", ""), true, "System is a pick too");
  assert.equal(main.language("server"), "");
  assert.equal(main.language(null), null, "a page outside this desktop's window is told nothing");
  for (const bad of ["../../etc", "<b>", "x".repeat(40), 42, null, undefined, { toString: () => "en" }]) {
    assert.equal(await main.ask("desktop-language:set", "local", bad), false, String(bad));
  }
  assert.throws(() => main.ask("desktop-language:set", null, "en"), /only available in this app's window/);
  assert.equal(main.language("local"), "");
  assert.equal(main.told.length, 3);

  const restarted = desktopMain({ record: main.saved() });
  assert.equal(restarted.language("server"), "");
  await restarted.ask("desktop-language:set", "local", "pt-br");
  assert.equal(desktopMain({ record: restarted.saved() }).language("server"), "pt-br");
  for (const record of [{ language: "<script>" }, { language: 7 }, { language: "x".repeat(40) }]) {
    assert.equal(createDesktopPrefs({ read: () => record, write: () => {} }).language(), null, JSON.stringify(record));
  }
  const broken = desktopMain({ page: () => { throw new Error("Object has been destroyed"); } });
  assert.equal(broken.language("local"), null);
});

