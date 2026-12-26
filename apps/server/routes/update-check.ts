import { serverVersion } from "../environment.ts";
import { SERVER_ROOT } from "../proxy-paths.ts";
import { createChangelogReader, createUpdateChecker, installKind } from "../update-check.ts";
import type { UpdateCheck } from "../../../packages/shared/server-update.ts";
import { createSelfUpdater, selfUpdateBlocked } from "../self-update.ts";
import { defaultUpdateProbes } from "../cli-update.ts";
import type { WorkspaceBackupMaintenance } from "../workspace-backup-maintenance.ts";
import { PASS, type RouteHandler } from "./table.ts";
import type { Release } from "../../../packages/shared/release-notes.ts";

export interface UpdateCheckRouteDeps {
  check(): Promise<UpdateCheck>;
  /** GET /api/updates/changelog: what each release changed (packages/shared/release-notes.ts), empty when there is no list */
  changelog?: () => Promise<Release[]>;
}

export function createUpdateCheckRoutes(deps: UpdateCheckRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (path === "/api/updates/changelog" && method === "GET") {
      res.setHeader("cache-control", "no-store");
      return json(res, 200, { v: 1, releases: deps.changelog ? await deps.changelog() : [] });
    }
    if (path !== "/api/updates/check" || method !== "GET") return PASS;
    try {
      const check = await deps.check();
      res.setHeader("cache-control", "no-store");
      return json(res, 200, check);
    } catch (error) {
      return json(res, 502, { error: `Could not check for updates: ${error instanceof Error ? error.message : String(error)}` });
    }
  };
}

export function serverUpdatesFor(where: { desktopManaged: boolean; dataDir: string },
  busy: () => string[], maintenance: WorkspaceBackupMaintenance, restart: () => void) {
  const install = installKind({ ...where, serverRoot: SERVER_ROOT });
  const released = createUpdateChecker({ current: serverVersion(), install });
  const idle = () => busy().length === 0;
  const self = install === "npm" ? (() => {
    const deps = { install, current: serverVersion(), serverRoot: SERVER_ROOT, dataDir: where.dataDir, env: process.env };
    const probes = defaultUpdateProbes(deps.current, SERVER_ROOT, where.dataDir);
    const updater = createSelfUpdater({ ...deps, probes, idle, reserve: () => maintenance.reserveUpdate(idle), restart,
      log: (line) => console.log(line) });
    updater.start();
    return { updater, on: () => selfUpdateBlocked(deps, probes) === null };
  })() : undefined;
  const check = async (): Promise<UpdateCheck> => {
    const result = await released();
    return self?.on() ? { ...result, automatic: true } : result;
  };
  return { check, routes: createUpdateCheckRoutes({ check, changelog: createChangelogReader() }),
    settle: (selfTestOk: boolean) => self?.updater.settle(selfTestOk) ?? null };
}
