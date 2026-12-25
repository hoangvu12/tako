import assert from "node:assert/strict";
import test from "node:test";

import { chatLinkFrom, chatLinkFromCommandLine } from "./chat-link.mjs";

const THREAD_LINK = "tako://thread/2633ea27-cc9d-4690-97bf-aca853eca4c6?bot=1f72ec75-821b-44a5-a7a3-93ff64276c7d";
const BOT_LINK = "tako://bot/1f72ec75-821b-44a5-a7a3-93ff64276c7d";

test("recognizes the links Copy link and a dashboard make", () => {
  assert.equal(chatLinkFrom(THREAD_LINK), THREAD_LINK);
  assert.equal(chatLinkFrom(BOT_LINK), BOT_LINK);
  assert.equal(chatLinkFrom(` ${BOT_LINK}\n`), BOT_LINK);
  assert.equal(chatLinkFrom("Tako://Bot/abc"), "Tako://Bot/abc");
});

test("takes the account website's connect link for an app, and only a plain app id", () => {
  assert.equal(chatLinkFrom("tako://apps/gmail"), "tako://apps/gmail");
  assert.equal(chatLinkFromCommandLine(["/usr/bin/tako", "tako://apps/googlecalendar/"]), "tako://apps/googlecalendar/");
  for (const other of ["tako://apps/", "tako://apps/../bot/x", "tako://apps/gmail?connect=1", "tako://apps/a%2Fb", "tako://apps/gmail/extra", `tako://apps/${"x".repeat(81)}`]) {
    assert.equal(chatLinkFrom(other), null, other);
  }
});

test("leaves every other link to its own handler", () => {
  for (const other of [
    "tako://cloud",
    "tako://install?url=https://github.com/a/b/team.md",
    "tako://threads/abc",
    "tako://bots/abc",
    "https://example.com/tako://bot/abc",
    `tako://bot/${"x".repeat(1024)}`,
    undefined,
    42,
  ]) assert.equal(chatLinkFrom(other), null);
});

test("finds the link among a second launch's arguments", () => {
  assert.equal(chatLinkFromCommandLine(["/usr/bin/tako", "--no-sandbox", THREAD_LINK]), THREAD_LINK);
  assert.equal(chatLinkFromCommandLine(["/usr/bin/tako", "--no-sandbox", BOT_LINK]), BOT_LINK);
  assert.equal(chatLinkFromCommandLine(["/usr/bin/tako", "tako://cloud"]), null);
});
