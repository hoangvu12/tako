import { isMobileOrigin, mobileBearer } from "../../mobile/request.ts";
import { isSameOrigin } from "../../request-auth.ts";
import { PASS, type RouteHandler } from "../../routes/table.ts";
import type { Upgrades } from "../../routes/upgrades.ts";
import type { DictationService } from "./contract.ts";

const DICTATION = "/api/voice/dictation";

export interface DictationRouteDeps {
  upgrades: Upgrades;
  /** What dictation uses now, or null while nothing is set up. */
  now(): { service: DictationService; key: string; language: string } | null;
}

export function createDictationRoute({ upgrades, now }: DictationRouteDeps): RouteHandler {
  upgrades.route((path) => path === DICTATION);
  return async ({ req, res, path, method, auth, json }) => {
    if (method !== "GET" || path !== DICTATION) return PASS;
    if (!auth.scopes.includes("admin") || (isMobileOrigin(req.headers.origin) ? !mobileBearer(req, auth) : !isSameOrigin(req))) return json(res, 403, { error: "forbidden" });
    if (!now()) return json(res, 409, { error: "No dictation service is set up." });
    return json(res, 426, { error: "WebSocket upgrade required" });
  };
}
