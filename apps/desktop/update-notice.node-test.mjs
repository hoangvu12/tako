import assert from "node:assert/strict";
import test from "node:test";

import { createUpdateNotice } from "./update-notice.mjs";

function setup(answer) {
  const notes = [], opened = [];
  let saved = null;
  const notice = createUpdateNotice({
    request: async () => new Response(JSON.stringify(answer), { status: 200 }),
    notify: note => notes.push(note),
    open: url => opened.push(url),
    memory: { read: () => saved, write: value => { saved = value; } },
  });
  return { notice, notes, opened };
}

test("a newer release is told once, and clicking opens its download page", async () => {
  const releaseUrl = "https://github.com/hoangvu12/tako/releases";
  const { notice, notes, opened } = setup({ current: "0.1.141", install: "desktop", available: true, latest: "0.1.150", releaseUrl });
  assert.equal(await notice.check(), "0.1.150");
  assert.equal(await notice.check(), null);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, "Tako 0.1.150 is available");
  notes[0].click();
  assert.deepEqual(opened, [releaseUrl]);
});

test("nothing is told for an up-to-date app, another install kind or a link off the fork's releases", async () => {
  for (const answer of [
    { install: "desktop", available: false },
    { install: "npm", available: true, latest: "0.1.150", releaseUrl: "https://github.com/hoangvu12/tako/releases" },
    { install: "desktop", available: true, latest: "0.1.150", releaseUrl: "https://evil.example/download" },
    { install: "desktop", available: true, latest: "0.1.150", releaseUrl: "https://github.com/hoangvu12/takoyaki/releases" },
  ]) {
    const { notice, notes } = setup(answer);
    assert.equal(await notice.check(), null);
    assert.equal(notes.length, 0);
  }
});

test("a failing server is logged, never thrown", async () => {
  const lines = [];
  const notice = createUpdateNotice({ request: async () => { throw new Error("down"); }, notify: () => assert.fail(), open: () => {}, memory: { read: () => null, write: () => {} }, log: line => lines.push(line) });
  assert.equal(await notice.check(), null);
  assert.match(lines[0], /down/);
});
