import type { ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";

import type { ComputerMay, ComputerUseView } from "../../../packages/shared/computer-use.ts";
import { onlyComputer, type WireComputer } from "../../../packages/shared/computers.ts";
import type { WireDevice } from "../../../packages/shared/device-link.ts";
import type { Surface } from "../../../packages/shared/wire.ts";
import { computerPickRefusal } from "../agents-turn.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import type { json as sendJson } from "../harness/http.ts";
import { PASS } from "../routes/table.ts";
import { systemName } from "./computer-page.ts";
import { whyNotUsed } from "./device-computers.ts";

const CHOICE = "/api/internal/computer/choice";
const deviceId = z.uuid();
const STATE = { offline: "off", locked: "locked", "older-version": "needs a Tako update",
  unsupported: "bots can't control its desktop yet, only Windows so far; run_command works there for commands and files" } as const;
const PERMISSION: Record<ComputerMay, string> = {
  always: "given", ask: "Tako asks the person before your first action there", never: "the person doesn't let you use it",
};

export interface ComputerChoiceContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
  whyNoComputer(): string | undefined;
  hasTools: boolean;
  moveNow(surface: "local" | "cloud"): Promise<string | null>;
  moveAfterTurn(surface: Surface): boolean;
}

export interface ComputerChoiceDeps {
  dataDir: string;
  setting(botId: string, threadId: string): string | undefined;
  computers(): WireComputer[];
  devices: { list(): WireDevice[]; use(deviceId: string): Promise<ComputerUseView>; selfHasDesktop(): boolean };
}

export function createComputerChoice(deps: ComputerChoiceDeps) {
  const file = join(deps.dataDir, "thread-computers.json");
  const key = (botId: string, threadId: string) => `${botId} ${threadId}`;
  const load = () => readSavedStateOrEmpty(file, z.record(z.string(), z.string()), {});
  const only = (botId: string, threadId: string) => onlyComputer(deps.setting(botId, threadId));
  const picked = (botId: string, threadId: string) => only(botId, threadId)?.id ?? load()[key(botId, threadId)];
  const chosen = (botId: string, threadId: string) => deps.computers().find((computer) => computer.id === picked(botId, threadId));

  const pin = (botId: string, threadId: string, id: string) =>
    writeFileAtomicIfChanged(file, `${JSON.stringify({ ...load(), [key(botId, threadId)]: id }, null, 2)}\n`);
  const chosenDevice = (botId: string, threadId: string) => deviceId.safeParse(picked(botId, threadId)).data ?? null;
  const usable = <T extends { id: string }>(botId: string, threadId: string, all: T[]) => all.filter(({ id }) => (only(botId, threadId)?.id ?? id) === id);
  const nameOf = (id: string | null) => [...deps.computers(), ...deps.devices.list()].find((one) => one.id === id)?.name;
  /** Security: asked again on every call, so a setting the person narrows during a turn holds from the next call on. */
  function refusal(botId: string, threadId: string, id: string | null): string | null {
    if (id !== null && deps.setting(botId, threadId) === "off") return "The person switched \"Use computer\" off for you, so nothing ran.";
    const limit = only(botId, threadId);
    if (!limit || limit.id === id) return null;
    return `The person lets you use only ${nameOf(limit.id) ?? "one computer, which is gone"}, so nothing ran. ${nameOf(limit.id) ? "Pick it with select_computer and work there" : "Work without one"}; for more, ask them with tako_action bot.set-computer.`;
  }
  const mayUse = ({ bots }: ComputerUseView, botId: string): ComputerMay => bots.find((bot) => bot.botId === botId)?.may ?? "ask";
  const ready = (computer: string, guide: string) => ({ status: "ready", computer, guide,
    message: `You work on ${computer} now, and in this conversation until you pick another: your desktop and browser tools act there from your next call on.` });
  const pending = (computer: string) => ({ status: "pending", computer,
    message: `End this turn now without using the previous computer tools. Tako will continue the original request on ${computer} with a fresh tool connection.` });

  async function listed(botId: string, threadId: string) {
    const devices = await Promise.all(usable(botId, threadId, deps.devices.list()).map(async (device) => ({ device, view: await deps.devices.use(device.id) })));
    return [
      ...usable(botId, threadId, deps.computers()).map(({ name, kind }) => ({ name, kind, system: systemName("linux"), whose: "yours alone" })),
      ...devices.flatMap(({ device, view }) => view.unavailable === "no-app" ? [] : [{
        name: device.name, kind: "device", system: systemName(device.platform), whose: "the person's own, with their apps, files and sign-ins",
        state: view.unavailable ? STATE[view.unavailable] : "on", permission: PERMISSION[mayUse(view, botId)],
      }]),
    ];
  }

  async function chooseDevice({ botId, threadId, hasTools, moveNow, moveAfterTurn }: ComputerChoiceContext, device: WireDevice) {
    const view = await deps.devices.use(device.id);
    const why = view.unavailable ?? (mayUse(view, botId) === "never" ? "never" : null);
    if (why) return { status: 409, body: { error: whyNotUsed(why, device.name) } };
    if (!hasTools && !moveAfterTurn("local")) return { status: 409, body: { error: computerPickRefusal(undefined) } };
    pin(botId, threadId, device.id);
    const guide = await moveNow("local");
    return { status: 200, body: guide === null ? pending(device.name) : ready(device.name, guide) };
  }

  return {
    alias: (botId: string, threadId: string): string | null => chosen(botId, threadId)?.alias ?? null,
    refusal,
    nameOf,
    cloudName: (botId: string, threadId: string): string | undefined => chosen(botId, threadId)?.name,
    names: (botId: string, threadId: string): Array<{ name: string; self: boolean }> => [...usable(botId, threadId, deps.computers()).map(({ name }) => ({ name, self: false })),
      ...usable(botId, threadId, deps.devices.list()).filter(({ self }) => !self || deps.devices.selfHasDesktop()).map(({ name, self }) => ({ name, self }))],
    /** The person's own device a chat works on. */
    deviceId: chosenDevice,
    chosenByThreadsOf: (botId: string): Set<string> => new Set(Object.entries(load()).filter(([pinned]) => pinned.startsWith(`${botId} `)).map(([, id]) => id)),
    of: (botId: string): Record<string, string> => Object.fromEntries(Object.entries(load()).filter(([pinned]) => pinned.startsWith(`${botId} `)).map(([pinned, id]) => [pinned.slice(botId.length + 1), id])),
    keep(botId: string, choices: Record<string, string>): void {
      const pinned = Object.fromEntries(Object.entries(choices).map(([threadId, id]) => [key(botId, threadId), id]));
      writeFileAtomicIfChanged(file, `${JSON.stringify({ ...load(), ...pinned }, null, 2)}\n`);
    },
    async route(ctx: ComputerChoiceContext): Promise<typeof PASS | void> {
      if (ctx.path !== CHOICE) return PASS;
      const none = ctx.whyNoComputer();
      if (ctx.method === "GET") {
        if (none) return void ctx.json(ctx.res, 200, { computers: [], chosen: null });
        return void ctx.json(ctx.res, 200, { computers: await listed(ctx.botId, ctx.threadId),
          chosen: nameOf(picked(ctx.botId, ctx.threadId) ?? null) ?? null });
      }
      if (ctx.method !== "POST") return void ctx.json(ctx.res, 405, { error: "method not allowed" });
      if (none) return void ctx.json(ctx.res, 403, { error: none });
      const body = await ctx.readBody().catch(() => null) as { name?: unknown } | null;
      const name = typeof body?.name === "string" ? body.name.trim().toLowerCase() : "";
      const named = <T extends { name: string }>(all: T[]) => all.find((one) => one.name.toLowerCase() === name);
      const computer = named(deps.computers()), device = named(deps.devices.list());
      const refused = refusal(ctx.botId, ctx.threadId, (computer ?? device)?.id ?? null);
      if (refused) return void ctx.json(ctx.res, 403, { error: refused });
      if (!computer && device) {
        const { status, body: answer } = await chooseDevice(ctx, device);
        return void ctx.json(ctx.res, status, answer);
      }
      if (!computer) {
        const names = (await listed(ctx.botId, ctx.threadId)).map((one) => one.name);
        return void ctx.json(ctx.res, 404, { error: `No computer has that name. The person's computers: ${names.join(", ")}.` });
      }
      pin(ctx.botId, ctx.threadId, computer.id);
      const guide = await ctx.moveNow("cloud");
      if (guide !== null) return void ctx.json(ctx.res, 200, ready(computer.name, guide));
      if (ctx.moveAfterTurn("cloud")) return void ctx.json(ctx.res, 200, pending(computer.name));
      return void ctx.json(ctx.res, 200, { status: "chosen", computer: computer.name, message: `${computer.name} is chosen for this conversation. Its next screen action uses it.` });
    },
  };
}
