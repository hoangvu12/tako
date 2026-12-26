import type { ComputerControl } from "../computer-control.ts";
import { isValidSshAlias, type AppConfig } from "../config.ts";
import type { BotRecord, Store } from "../store.ts";
import * as vps from "../vps-computer.ts";
import { vpsAliasesInPlay } from "../vps-hosts.ts";
import type { RemoteComputerProvider } from "./config.ts";
import { createComputerFramesRoutes } from "./computer-frames.ts";
import { createComputerUsageRoutes } from "./computer-usage.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ComputerRouteDeps {
  store: Pick<Store, "bot" | "bots">;
  cfg: AppConfig;
  computerControl: Pick<ComputerControl, "snapshot">;
  computerProviderConfigTransitions: Pick<Set<RemoteComputerProvider>, "has">;
  managedVpsOwners(): vps.ManagedVpsOwner[];
  providerTransitionMessage(provider: RemoteComputerProvider): string;
  botHasActiveTurn(botId: string): boolean;
  computerPreviewBot(botId: string, url: URL): BotRecord | null;
  computerPreviewSurface(bot: BotRecord, threadId?: string): Promise<string | undefined>;
  claimManagedVpsMutation(containerName: string): () => void;
  /** Allowed while bots use the computer: it is how a stuck or out-of-memory computer is recovered. */
  restartManagedVpsComputer(containerName: string): Promise<unknown>;
}

export function createComputerRoutes(deps: ComputerRouteDeps): RouteHandler {
  const {
    store, cfg, computerProviderConfigTransitions, managedVpsOwners, providerTransitionMessage,
    claimManagedVpsMutation, restartManagedVpsComputer,
  } = deps;
  const usage = createComputerUsageRoutes(deps);
  const frames = createComputerFramesRoutes(deps);
  async function actAndReport(action: Parameters<typeof containerComputerAction>[0], target: LocalVmTarget, auth: RequestAuth) {
    const status = await containerComputerAction(action, undefined, undefined, target);
    if (action === "run" || action === "start") {
      localVmSeen.add(target.key);
      localVmIdleFor(target).touch();
    }
    if (action === "stop" || action === "remove") localVmIdleFor(target).cancel();
    return {
      ...localVmViewerStatus(status, auth),
      commands: setupCommands(status.runtime, process.platform, target),
      idle_timeout_ms: localVmIdleMs(),
      mode: localVmMode(cfg),
      max_instances: localVmMaxInstances(cfg),
    };
  }

  return async (context) => {
    if (await usage(context) !== PASS) return;
    if (await frames(context) !== PASS) return;
    const { req, res, path, method, json, readBody } = context;
    let m: RegExpMatchArray | null = null;
    if (method === "GET" && path === "/api/computers/vps") {
      res.setHeader("cache-control", "private, no-store");
      return json(res, 200, await vps.listManagedVpsComputers(
        cfg,
        managedVpsOwners(),
        undefined,
        vpsAliasesInPlay(cfg, store.bots),
      ));
    }
    m = path.match(/^\/api\/computers\/vps\/([\w-]+)\/restart$/);
    if (m && method === "POST") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      await readBody(req);
      if (computerProviderConfigTransitions.has("vps")) return json(res, 409, { error: providerTransitionMessage("vps") });
      return json(res, 200, await restartManagedVpsComputer(m[1]!));
    }
    m = path.match(/^\/api\/computers\/vps\/([\w-]+)\/remove$/);
    if (m && method === "POST") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      const body = await readBody(req);
      if (computerProviderConfigTransitions.has("vps")) {
        return json(res, 409, { error: providerTransitionMessage("vps") });
      }
      if (typeof body?.confirmName !== "string" || body.confirmName.length > 100) {
        return json(res, 400, { error: "confirmName must be the VPS computer name shown in Settings" });
      }
      const alias = body?.alias;
      if (alias !== undefined && !isValidSshAlias(alias)) {
        return json(res, 400, { error: "alias must be a simple SSH config alias" });
      }
      // An explicit alias may only name a server the inventory scans: anything else would open
      // docker-over-SSH to an arbitrary host from the user's SSH config.
      if (alias !== undefined && !vpsAliasesInPlay(cfg, store.bots).includes(alias)) {
        return json(res, 400, { error: "alias must be the default server or a bot's own SSH alias" });
      }
      const releaseComputerLifecycle = claimManagedVpsMutation(m[1]);
      try {
        return json(res, 200, await vps.removeManagedVpsComputer(
          alias ? { vps: { sshAlias: alias } } : cfg,
          managedVpsOwners(),
          m[1],
          body.confirmName,
        ));
      } finally {
        releaseComputerLifecycle();
      }
    }
    return PASS;
  };
}
