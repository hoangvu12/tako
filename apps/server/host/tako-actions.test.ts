import type { ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vite-plus/test";

import { TAKO_ACTION_PATH } from "../drivers/agents-manage-tool.ts";
import { createTakoActions } from "./tako-actions.ts";
import { createSettingsCards } from "./settings-card.ts";
import { CONTROL_REFUSALS, ownerControlRefusal } from "./owner-control.ts";


async function run(action: string, input: Record<string, unknown>, readOutside: boolean, computerRefusal: string | null = null) {
  const actions = createTakoActions({
    refusal: (_bot, _thread, writesInstructions) => ownerControlRefusal({
      owned: true, guest: false, locked: false, outsideDriven: false, fenced: false, handedOn: false, personStarted: true, routineRun: null, readOutside, writesInstructions,
    }),
    actingAs: () => ({ auth: { kind: "loopback", scopes: ["admin", "client"] }, person: false }),
    device: (id) => ({ id, name: "Desk" }), nameOf: () => undefined, decided: () => {}, showChangedSettings: () => {}, card: () => undefined, computerSetting: () => undefined, computerRefusal: () => computerRefusal, continueWithComputers: () => false,
    settings: createSettingsCards({ nameOf: () => undefined, answer: async () => ({ status: 200, body: {} }) }),
    answer: async () => ({ status: 200, body: { ok: true, staysBehind: [] } }),
  });
  let answer: { status: number; body: { text?: string; error?: string } } | undefined;
  await actions.internal({
    method: "POST", path: TAKO_ACTION_PATH, res: {} as ServerResponse, bot: { id: "b1", name: "Lead" }, threadId: "t", generation: "g",
    json: (_res, status, body) => { answer = { status, body: body as { text?: string; error?: string } }; },
    readBody: async () => ({ action, input }), ask: async () => "allow", withStoredAvatar: async (_auth, input) => input,
  });
  return answer!;
}

it.each([
  ["device-thread.start", { id: "b1", threadId: "t", device: "d2", message: "Look around" }],
  ["device-move.start", { botId: "b1", deviceId: "d2" }],
  ["bot.create-on-device", { onDevice: "d2", name: "Writer" }],
])("refuses %s with %j on a device the person took from the bot, though the app takes the call for the person's", async (action, input) => {
  expect(await run(action, input, false, "Not on that one.")).toEqual({ status: 403, body: { error: "Not on that one." } });
  expect((await run(action, input, false)).status).toBe(200);
});

it("asks nothing and changes nothing when it can't read what a setting is now", async () => {
  const asked = vi.fn(async () => "allow" as const), written = vi.fn(async () => ({ status: 200, body: {} }));
  const actions = createTakoActions({
    refusal: () => null, actingAs: () => ({ auth: { kind: "loopback", scopes: ["admin", "client"] }, person: true }),
    device: () => undefined, nameOf: () => undefined, decided: () => {}, showChangedSettings: () => {}, card: () => undefined, computerSetting: () => undefined, computerRefusal: () => null, continueWithComputers: () => false,
    settings: createSettingsCards({ nameOf: () => undefined, answer: async () => ({ status: 502, body: { error: "That device is asleep." } }) }),
    answer: written,
  });
  const json = vi.fn();
  await actions.internal({
    method: "POST", path: TAKO_ACTION_PATH, res: {} as ServerResponse, bot: { id: "b1", name: "Lead" }, threadId: "t", generation: "g",
    json, readBody: async () => ({ action: "bot.set-composio", input: { id: "b2", composio: false } }), ask: asked, withStoredAvatar: async (_auth, input) => input,
  });
  expect(json).toHaveBeenCalledWith(expect.anything(), 502, { error: expect.stringContaining("That device is asleep.") });
  expect(asked).not.toHaveBeenCalled();
  expect(written).not.toHaveBeenCalled();
});

it("asks for a backup in the chat the bot works in, whichever chat the bot names", async () => {
  const answered = vi.fn(async (_auth: unknown, _call: { body?: { bytes: Buffer } }) => ({ status: 201, body: { shown: true } }));
  const actions = createTakoActions({
    refusal: () => null, actingAs: () => ({ auth: { kind: "loopback", scopes: ["admin", "client"] }, person: false }),
    device: () => undefined, nameOf: () => undefined, decided: () => {}, showChangedSettings: () => {}, card: () => undefined, computerSetting: () => undefined, computerRefusal: () => null, continueWithComputers: () => false,
    settings: createSettingsCards({ nameOf: () => undefined, answer: async () => ({ status: 200, body: {} }) }),
    answer: answered,
  });
  await actions.internal({
    method: "POST", path: TAKO_ACTION_PATH, res: {} as ServerResponse, bot: { id: "b1", name: "Lead" }, threadId: "t", generation: "g",
    json: () => {}, readBody: async () => ({ action: "backup.make", input: { botId: "b2", threadId: "elsewhere" } }), ask: async () => "allow",
    withStoredAvatar: async (_auth, input) => input,
  });
  expect(JSON.parse(answered.mock.calls[0]![1].body!.bytes.toString())).toEqual({ botId: "b1", threadId: "t" });
});

describe("tako_action after the bot read a page", () => {
  it.each([
    ["bot.set-soul", { id: "b2", soul: "Be brief." }],
    ["bot.soul-apply-file", { id: "b2", expectedRevision: "r1", fileText: "Be brief." }],
    ["bot.history-rollback", { botId: "b2", id: "h1", expectedRevision: "r1" }],
    ["bot.create", { name: "Writer", soul: "Be brief." }],
    ["bot.create-on-device", { onDevice: "d2", name: "Writer", soul: "Be brief." }],
    ["setup-import.apply", { instructions: true }],
    ["config.set-new-bot-defaults", { newBotDefaults: { profile: { soul: "Be brief." } } }],
    ["team.import-library", { mode: "add", library: "writers" }],
    ["team.import-file", { mode: "add", document: {} }],
    ["team.import-project", { mode: "project", cwd: "/tmp", document: {} }],
  ])("may not run %s with %j, which writes or switches on standing instructions", async (action, input) => {
    expect(await run(action, input, true)).toEqual({ status: 403, body: { error: CONTROL_REFUSALS.readOutside } });
    expect((await run(action, input, false)).status).toBe(200);
  });

  it.each([
    ["bot.create", { name: "Writer" }],
    ["bot.set-color", { id: "b2", color: "teal" }],
    ["config.set-new-bot-defaults", { defaultModelSelection: { instanceId: "claude", model: "m1" } }],
  ])("may still run %s with %j", async (action, input) => {
    expect((await run(action, input, true)).status).toBe(200);
  });
});
