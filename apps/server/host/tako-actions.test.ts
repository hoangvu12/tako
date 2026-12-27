import type { ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vite-plus/test";

import { TAKO_ACTION_PATH } from "../drivers/agents-manage-tool.ts";
import { createTakoActions, type TakoActionsContext } from "./tako-actions.ts";
import { createSettingsCards } from "./settings-card.ts";

const actingAs = () => ({ kind: "loopback" as const, scopes: ["admin" as const, "client" as const] });

async function run(action: string, input: Record<string, unknown>, { computerRefusal = null, nameOf = () => undefined, ask = vi.fn(async () => "allow" as const) }: { computerRefusal?: string | null; nameOf?: (kind: string, id: string) => string | undefined; ask?: TakoActionsContext["ask"] } = {}) {
  const actions = createTakoActions({
    actingAs, ownerOf: (_kind, id, botId) => (id === botId ? undefined : "Nils"),
    device: (id) => ({ id, name: "Desk" }), nameOf, decided: () => {}, showChangedSettings: () => {}, showDeletedBot: () => {}, card: () => undefined, enterComputer: async () => computerRefusal, livesOn: async () => false, holderOf: async () => undefined, mayReadOn: async () => true,
    settings: createSettingsCards({ nameOf: () => undefined, answer: async () => ({ status: 200, body: {} }) }),
    answer: async () => ({ status: 200, body: { ok: true, staysBehind: [] } }),
  });
  let answer: { status: number; body: { text?: string; error?: string } } | undefined;
  await actions.internal({
    method: "POST", path: TAKO_ACTION_PATH, res: {} as ServerResponse, bot: { id: "b1", name: "Lead" }, threadId: "t", generation: "g",
    json: (_res, status, body) => { answer = { status, body: body as { text?: string; error?: string } }; },
    readBody: async () => ({ action, input }), ask, withStoredAvatar: async (_auth, input) => input,
  });
  return answer!;
}

it.each([
  ["device-thread.start", { id: "b1", threadId: "t", device: "d2", message: "Look around" }],
  ["device-move.start", { botId: "b1", deviceId: "d2" }],
  ["bot.create-on-device", { onDevice: "d2", name: "Writer" }],
])("refuses %s with %j on a device the person took from the bot, though the app takes the call for the person's", async (action, input) => {
  expect(await run(action, input, { computerRefusal: "Not on that one." })).toEqual({ status: 403, body: { error: "Not on that one." } });
  expect((await run(action, input)).status).toBe(200);
});

it("asks nothing and changes nothing when it can't read what a setting is now", async () => {
  const asked = vi.fn(async () => "allow" as const), written = vi.fn(async () => ({ status: 200, body: {} }));
  const actions = createTakoActions({
    actingAs, ownerOf: () => undefined,
    device: () => undefined, nameOf: () => undefined, decided: () => {}, showChangedSettings: () => {}, showDeletedBot: () => {}, card: () => undefined, enterComputer: async () => null, livesOn: async () => false, holderOf: async () => undefined, mayReadOn: async () => true,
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
    actingAs, ownerOf: () => undefined,
    device: () => undefined, nameOf: () => undefined, decided: () => {}, showChangedSettings: () => {}, showDeletedBot: () => {}, card: () => undefined, enterComputer: async () => null, livesOn: async () => false, holderOf: async () => undefined, mayReadOn: async () => true,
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

describe("tako_action when someone else's words lead the turn", () => {
  it.each([
    ["bot.set-soul", { id: "b2", soul: "Be brief." }],
    ["bot.set-title", { id: "b2", title: "Baker" }],
    ["bot.history-rollback", { botId: "b2", id: "h1", expectedRevision: "r1" }],
    ["bot.create", { name: "Writer", soul: "Be brief." }],
  ])("asks before %s with %j, and changes nothing on a no", async (action, input) => {
    const ask = vi.fn(async () => "deny" as const);
    expect((await run(action, input, { ask })).status).toBe(403);
    expect(ask).toHaveBeenCalledOnce();
  });

  it.each([
    ["bot.set-color", { id: "b2", color: "teal" }],
  ])("runs %s with %j without asking", async (action, input) => {
    const ask = vi.fn(async () => "deny" as const);
    expect((await run(action, input, { ask })).status).toBe(200);
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ["thread.delete-many", { id: "n1", threadIds: ["t2", "t3"] }, "Delete 2 of Nils's conversations"],
    ["thread.delete", { id: "n1", threadId: "t2" }, "Delete one of Nils's conversations"],
    ["bot.delete", { id: "n1" }, "Delete the bot Nils"],
  ])("names in the line of the card for %s what goes", async (action, input, subject) => {
    const ask = vi.fn(async (_request: Parameters<TakoActionsContext["ask"]>[0]) => "deny" as const);
    await run(action, input, { ask, nameOf: (kind, id) => (kind === "bot" && id === "n1" ? "Nils" : undefined) });
    expect(ask.mock.calls[0]![0].subject).toBe(subject);
  });

  it("says on the card whose bot a change is for", async () => {
    const ask = vi.fn(async (_request: Parameters<TakoActionsContext["ask"]>[0]) => "deny" as const);
    await run("thread.delete", { id: "t2", threadId: "t2" }, { ask });
    expect(ask.mock.calls[0]![0]).toMatchObject({ belongsToBot: "Nils", change: expect.stringContaining("belongs to: Nils") });
  });
});
