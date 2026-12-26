import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { keptInDataDir as kept } from "../desktop/start-fresh.mjs";
import type { RequestAuth } from "./request-auth.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";

export const START_FRESH_MARKER = "start-fresh.pending";

export function requestStartFresh(dataDir: string): void {
  writeFileSync(join(dataDir, START_FRESH_MARKER), JSON.stringify({ v: 1, at: Date.now() }), { mode: 0o600 });
}

export function applyPendingStartFresh(dataDir: string): boolean {
  if (!existsSync(join(dataDir, START_FRESH_MARKER))) return false;
  for (const name of readdirSync(dataDir)) {
    if (name === START_FRESH_MARKER || kept(name)) continue;
    rmSync(join(dataDir, name), { recursive: true, force: true });
  }
  rmSync(join(dataDir, START_FRESH_MARKER), { force: true });
  return true;
}

export interface StartFreshRouteDeps {
  dataDir: string;
  owner(auth: RequestAuth): boolean;
  restart(): void;
}

export function createStartFreshRoutes({ dataDir, owner, restart }: StartFreshRouteDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    if (path !== "/api/start-fresh") return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const allowed = auth.kind === "loopback" ? auth.trust !== "service" : owner(auth);
    if (!allowed) return json(res, 403, { error: "Only this server's owner can delete everything on it." });
    requestStartFresh(dataDir);
    json(res, 202, { wiping: true });
    restart();
  };
}
