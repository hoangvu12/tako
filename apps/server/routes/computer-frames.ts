import * as vps from "../vps-computer.ts";
import { vpsAliasesInPlay, vpsSshAliasForBot } from "../vps-hosts.ts";
import type { ComputerControl } from "../computer-control.ts";
import type { MapComputer, MapComputersPayload } from "../../../packages/shared/map-computer.ts";
import { onlyComputer } from "../../../packages/shared/computers.ts";
import { createComputerFrames, mapComputerState, type ComputerFrames, type FrameMachine } from "../computer-frames.ts";
import type { AppConfig } from "../config.ts";
import { latestTurnFrame } from "../screen-frame-source.ts";
import type { BotRecord, Store } from "../store.ts";
import type { RemoteComputerProvider } from "./config.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ComputerFramesRouteDeps {
  cfg: AppConfig;
  store: Pick<Store, "bots">;
  computerControl: Pick<ComputerControl, "snapshot">;
  computerProviderConfigTransitions: Pick<Set<RemoteComputerProvider>, "has">;
  managedVpsOwners(): vps.ManagedVpsOwner[];
  botHasActiveTurn(botId: string): boolean;
}

type MapBot = Pick<BotRecord, "id" | "name" | "computer" | "hidden">;

export function mapComputers(input: {
  bots: readonly MapBot[];
  machine(owner: string): FrameMachine | undefined;
  working(owner: string): boolean;
}): Omit<MapComputer, "frame">[] {
  return input.bots.filter((bot) => !bot.hidden && (onlyComputer(bot.computer)?.place === "cloud" || input.machine(bot.id) !== undefined))
    .map((bot) => ({ id: bot.id, name: bot.name, state: mapComputerState(input.machine(bot.id), input.working(bot.id)) }));
}

export function parseHave(raw: string | null): Map<string, string> {
  const have = new Map<string, string>();
  for (const entry of (raw ?? "").split(",").slice(0, 500)) {
    const at = entry.lastIndexOf(":");
    if (at > 0) have.set(entry.slice(0, at), entry.slice(at + 1));
  }
  return have;
}

/** Map frames go to anyone without that version; a turn frame only to a caller with no frame yet, since the event stream carries the rest. */
export function frameForCaller(frame: NonNullable<ReturnType<ComputerFrames["frame"]>>, held: string | undefined): NonNullable<MapComputer["frame"]> {
  const send = held === undefined || (frame.source === "map" && held !== frame.version);
  return { version: frame.version, at: frame.at, mime: frame.mime, source: frame.source, ...(send ? { data: frame.data } : {}) };
}

/** GET /api/computers/frames?have=ID:VERSION,… → `{ configured, available, now, computers }`. Admin-only like every computer route. */
export function createComputerFramesRoutes(deps: ComputerFramesRouteDeps, frames?: ComputerFrames): RouteHandler {
  const { cfg, store, computerControl } = deps;
  const targets = new Map<string, { config: AppConfig; owner: string }>();
  const configured = () => vpsAliasesInPlay(cfg, store.bots).length > 0;
  const cache = frames ?? createComputerFrames({
    listMachines: async () => {
      const inventory = await vps.listManagedVpsComputers(cfg, deps.managedVpsOwners(), undefined, vpsAliasesInPlay(cfg, store.bots));
      if (!inventory.available) return null;
      targets.clear();
      return inventory.instances.flatMap((instance) => {
        if (!instance.ownerBotId || instance.state === "removing") return [];
        const bot = store.bots.find((candidate) => candidate.id === instance.ownerBotId);
        const alias = bot && vpsSshAliasForBot(cfg, bot);
        if (!alias || alias !== instance.vpsAlias) return [];
        const boxId = `computer:vps:${alias}:${instance.ownerBotId}`;
        targets.set(boxId, { config: { vps: { sshAlias: alias } }, owner: instance.ownerBotId });
        return [{ owner: instance.ownerBotId, boxId, state: instance.state }];
      });
    },
    capture: async (resource, signal) => {
      const target = targets.get(resource);
      if (!target || signal.aborted) throw new Error("Computer preview is no longer available");
      const image = await vps.vpsComputerScreenshot(target.config, target.owner);
      if (signal.aborted) throw new Error("Computer preview was cancelled");
      return { data: image.png, mime: image.format === "jpeg" ? "image/jpeg" : "image/png" };
    },
    turnFrame: (resource) => {
      const turn = latestTurnFrame(resource);
      return turn ? { data: turn.frame.png, mime: turn.frame.mime, at: turn.at } : undefined;
    },
    working: deps.botHasActiveTurn,
    held: (owner) => computerControl.snapshot(owner).held,
    paused: () => deps.computerProviderConfigTransitions.has("vps") || !configured(),
  });
  return async ({ res, url, path, method, json }) => {
    if (method !== "GET" || path !== "/api/computers/frames") return PASS;
    res.setHeader("cache-control", "private, no-store");
    const connected = configured();
    if (connected) await cache.watch();
    const have = parseHave(url.searchParams.get("have"));
    const computers: MapComputer[] = mapComputers({
      bots: store.bots,
      machine: (owner) => connected ? cache.machine(owner) : undefined, working: deps.botHasActiveTurn,
    }).map((computer) => {
      const frame = connected ? cache.frame(computer.id) : undefined;
      return frame ? { ...computer, frame: frameForCaller(frame, have.get(computer.id)) } : computer;
    });
    const payload: MapComputersPayload = { configured: connected, available: connected && cache.available(), now: Date.now(), computers };
    return json(res, 200, payload);
  };
}
