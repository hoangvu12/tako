import type { ServerResponse } from "node:http";
import { describe, expect, it } from "vite-plus/test";

import { DUSK_ACTION_PATH } from "../drivers/agents-manage-tool.ts";
import { createDuskActions } from "./dusk-actions.ts";
import { CONTROL_REFUSALS, ownerControlRefusal } from "./owner-control.ts";

const SKILL = "---\nname: blog-writer\ndescription: Writes a blog post.\n---\n\nWrite it plainly.\n";

async function run(action: string, input: Record<string, unknown>, readOutside: boolean) {
  const actions = createDuskActions({
    refusal: (_bot, _thread, writesInstructions) => ownerControlRefusal({
      owned: true, chatApp: false, guest: false, botApi: false, outsideDriven: false, fenced: false, handedOn: false, personStarted: true, routineRun: null, readOutside, writesInstructions,
    }),
    actingAs: () => ({ auth: { kind: "loopback", scopes: ["admin", "client"] }, person: false }),
    device: () => undefined, nameOf: () => undefined, decided: () => {},
    answer: async () => ({ status: 200, body: { ok: true } }),
  });
  let answer: { status: number; body: { text?: string; error?: string } } | undefined;
  await actions.internal({
    method: "POST", path: DUSK_ACTION_PATH, res: {} as ServerResponse, bot: { id: "b1", name: "Lead" }, threadId: "t", generation: "g",
    json: (_res, status, body) => { answer = { status, body: body as { text?: string; error?: string } }; },
    readBody: async () => ({ action, input }), ask: async () => "allow",
  });
  return answer!;
}

describe("tako_action after the bot read a page", () => {
  it.each([
    ["bot.set-soul", { id: "b2", soul: "Be brief." }],
    ["bot.soul-apply-file", { id: "b2", expectedRevision: "r1", fileText: "Be brief." }],
    ["bot.history-rollback", { botId: "b2", id: "h1", expectedRevision: "r1" }],
    ["bot.create", { name: "Writer", soul: "Be brief." }],
    ["bot.create-on-device", { onDevice: "d2", name: "Writer", soul: "Be brief." }],
    ["skill.import", { id: "b2", source: "owner/repo" }],
    ["skill.add-text", { id: "b2", text: SKILL }],
    ["skill.set-enabled", { id: "b2", name: "blog-writer", enabled: true }],
    ["library.import", { text: SKILL }],
    ["library.set", { name: "blog-writer", enabled: true }],
    ["library.set", { name: "blog-writer", everyBot: true }],
    ["library.assign", { id: "b2", skills: ["blog-writer"] }],
    ["app-settings.set", { claudeUserSkills: true }],
    ["setup-import.apply", { instructions: true }],
    ["config.set-new-bot-defaults", { newBotDefaults: { profile: { soul: "Be brief." } } }],
    ["team.import-library", { mode: "add", library: "writers" }],
    ["team.import-file", { mode: "add", document: {} }],
    ["team.import-backup", { mode: "add", document: {} }],
    ["team.import-project", { mode: "project", cwd: "/tmp", document: {} }],
  ])("may not run %s with %j, which writes or switches on standing instructions", async (action, input) => {
    expect(await run(action, input, true)).toEqual({ status: 403, body: { error: CONTROL_REFUSALS.readOutside } });
    expect((await run(action, input, false)).status).toBe(200);
  });

  it.each([
    ["bot.create", { name: "Writer" }],
    ["skill.set-enabled", { id: "b2", name: "blog-writer", enabled: false }],
    ["library.set", { name: "blog-writer", enabled: false }],
    ["bot.set-color", { id: "b2", color: "teal" }],
    ["config.set-new-bot-defaults", { defaultModelSelection: { instanceId: "claude", model: "m1" } }],
  ])("may still run %s with %j", async (action, input) => {
    expect((await run(action, input, true)).status).toBe(200);
  });
});
