import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vite-plus/test";

import { CHECK_IN_PAUSE_AFTER_MS } from "../../../packages/shared/check-in.ts";
import { createWishRules } from "../permissions/wish-rules.ts";
import { Store } from "../store.ts";
import { googleReads } from "../testing/fake-google.ts";
import { createToDoList } from "../to-do/to-do-list.ts";
import { createCheckIn } from "./check-in.ts";
import { createHelperNotes } from "./helper-notes.ts";
import { createLookNotes } from "./look-notes.ts";
import { createNews } from "./news.ts";
import { readCheckIn, writeCheckIn } from "./state.ts";

const HOUR = 3_600_000;

it("pauses after two weeks without an answer before it looks again, also when time passes while it decides", async () => {
  const folder = mkdtempSync(join(tmpdir(), "check-in-pause-")), file = join(folder, "check-in.json");
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  let time = Date.parse("2026-12-29T10:30:00Z");
  const now = () => (time += 1);
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" })), bot = store.createBot({ name: "Tako" });
  const wishRules = createWishRules({ saved: { read: () => ({ askFirst: [], neverAsk: [] }), save: () => {} }, ruleTakenBack: () => {} });
  const toDo = createToDoList({ file: join(folder, "to-do.json"), changed: () => {}, rules: wishRules, now });
  writeCheckIn(file, {
    ...readCheckIn(file), enabled: true, startingPointsKnown: true, slotsHandledUntil: time - 4 * HOUR, reviewedUntil: time,
    seen: { since: time, unansweredSince: {}, apps: {}, wokenPromiseKeys: [], knownApps: [] },
    sent: [{ at: time - CHECK_IN_PAUSE_AFTER_MS - HOUR, threadId: bot.threadId }],
  });
  const checkIn = createCheckIn({
    file, store, toDo, now, looks: createLookNotes(), helperNotes: createHelperNotes(join(folder, "notes.json")),
    news: createNews({
      chats: () => [], toDo: () => [], localTime: (at) => new Date(at).toISOString().slice(0, 16), reads: googleReads({ accounts: [] }).reads, accounts: async () => [], choices: () => ({ defaults: {}, bots: {} }),
      read: async () => ({}), events: () => [], eventInput: async () => ({}), runEvent: async () => { throw new Error("no events"); }, appName: (app) => app, mailboxes: () => [],
    }),
    owner: () => bot, mainThread: () => bot.threadId, busy: () => false, quietSince: () => 0, timeZone: () => "UTC", quiet: () => null, wishes: () => "", neverAskRules: () => [], language: () => "en",
    startTurn: async () => { throw new Error("no AI turn is due"); }, stopTurn: async () => {}, forgetCutTurn: () => {}, carryIntoNextTurn: () => {}, notify: () => {}, postJobOffers: () => {}, changed: () => {},
  });
  checkIn.start();
  onTestFinished(() => checkIn.stop());
  await expect.poll(() => checkIn.view().looks.length).toBeGreaterThan(0);
  expect(checkIn.view()).toMatchObject({ status: { enabled: false }, looks: [{ outcome: { kind: "paused" } }] });
});
