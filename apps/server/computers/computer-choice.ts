import type { ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";

import type { ComputerMay, ComputerUseView } from "../../../packages/shared/computer-use.ts";
import type { WireComputer } from "../../../packages/shared/computers.ts";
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
const STATE = { offline: "off", locked: "locked", "older-version": "needs a Tako update" } as const;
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
  /** Why this bot can use no computer at all. */
  refusal: string | undefined;
  mounted: Surface | undefined;
  /** Carries the request on there once this turn ends; false when this turn can't move. */
  continuesOn(surface: Surface): boolean;
}

export interface ComputerChoiceDeps {
  dataDir: string;
  computers(): WireComputer[];
  devices: { list(): WireDevice[]; use(deviceId: string): Promise<ComputerUseView> };
}

export function createComputerChoice(deps: ComputerChoiceDeps) {
  const file = join(deps.dataDir, "thread-computers.json");
  const key = (botId: string, threadId: string) => `${botId} ${threadId}`;
  const load = () => readSavedStateOrEmpty(file, z.record(z.string(), z.string()), {});
  const chosen = (botId: string, threadId: string) => {
    const id = load()[key(botId, threadId)];
    return id === undefined ? undefined : deps.computers().find((computer) => computer.id === id);
  };

  const pin = (botId: string, threadId: string, id: string) =>
    writeFileAtomicIfChanged(file, `${JSON.stringify({ ...load(), [key(botId, threadId)]: id }, null, 2)}\n`);
  const chosenDevice = (botId: string, threadId: string) => deviceId.safeParse(load()[key(botId, threadId)]).data ?? null;
  const deviceName = (id: string | null) => deps.devices.list().find((device) => device.id === id)?.name;
  const mayUse = ({ bots }: ComputerUseView, botId: string): ComputerMay => bots.find((bot) => bot.botId === botId)?.may ?? "ask";
  const pending = (computer: string) => ({ status: "pending", computer,
    message: `End this turn now without using the previous computer tools. Tako will continue the original request on ${computer} with a fresh tool connection.` });

  async function listed(botId: string) {
    const devices = await Promise.all(deps.devices.list().map(async (device) => ({ device, view: await deps.devices.use(device.id) })));
    return [
      ...deps.computers().map(({ name, kind }) => ({ name, kind, system: systemName("linux"), whose: "yours alone" })),
      ...devices.flatMap(({ device, view }) => view.unavailable === "no-app" || view.unavailable === "unsupported" ? [] : [{
        name: device.name, kind: "device", system: systemName(device.platform), whose: "the person's own, with their apps, files and sign-ins",
        state: view.unavailable ? STATE[view.unavailable] : "on", permission: PERMISSION[mayUse(view, botId)],
      }]),
    ];
  }

  async function chooseDevice({ botId, threadId, mounted, continuesOn }: ComputerChoiceContext, device: WireDevice) {
    const view = await deps.devices.use(device.id);
    const why = view.unavailable ?? (mayUse(view, botId) === "never" ? "never" : null);
    if (why) return { status: 409, body: { error: whyNotUsed(why, device.name) } };
    if (mounted === "local" && device.id === (chosenDevice(botId, threadId) ?? deps.devices.list().find(({ self }) => self)?.id)) {
      return { status: 200, body: { status: "ready", computer: device.name, message: "You already work there. Use its mounted tools." } };
    }
    if (!continuesOn("local")) return { status: 409, body: { error: computerPickRefusal(undefined) } };
    pin(botId, threadId, device.id);
    return { status: 200, body: pending(device.name) };
  }

  return {
    alias: (botId: string, threadId: string): string | null => chosen(botId, threadId)?.alias ?? null,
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
      if (ctx.method === "GET") {
        if (ctx.refusal) return void ctx.json(ctx.res, 200, { computers: [], chosen: null });
        return void ctx.json(ctx.res, 200, { computers: await listed(ctx.botId),
          chosen: chosen(ctx.botId, ctx.threadId)?.name ?? deviceName(chosenDevice(ctx.botId, ctx.threadId)) ?? null });
      }
      if (ctx.method !== "POST") return void ctx.json(ctx.res, 405, { error: "method not allowed" });
      if (ctx.refusal) return void ctx.json(ctx.res, 403, { error: ctx.refusal });
      const body = await ctx.readBody().catch(() => null) as { name?: unknown } | null;
      const name = typeof body?.name === "string" ? body.name.trim().toLowerCase() : "";
      const named = <T extends { name: string }>(all: T[]) => all.find((one) => one.name.toLowerCase() === name);
      const computer = named(deps.computers()), device = named(deps.devices.list());
      if (!computer && device) {
        const { status, body: answer } = await chooseDevice(ctx, device);
        return void ctx.json(ctx.res, status, answer);
      }
      if (!computer) {
        const names = (await listed(ctx.botId)).map((one) => one.name);
        return void ctx.json(ctx.res, 404, { error: `No computer has that name. The person's computers: ${names.join(", ")}.` });
      }
      pin(ctx.botId, ctx.threadId, computer.id);
      if (ctx.continuesOn("cloud")) return void ctx.json(ctx.res, 200, pending(computer.name));
      return void ctx.json(ctx.res, 200, { status: "chosen", computer: computer.name, message: `${computer.name} is chosen for this conversation. Its next screen action uses it.` });
    },
  };
}
