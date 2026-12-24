import { knownTimeZone } from "../time-zone.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** PUT /api/time-zone {timeZone}: the owner's phone is in use in this zone. Needs admin scope (request-auth's default),
 * so a guest's phone never decides it. */
export function createTimeZoneRoutes({ used }: { used(timeZone: string): void }): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/time-zone" || method !== "PUT") return PASS;
    const zone = knownTimeZone((await readBody(req, 4096) as { timeZone?: unknown } | null)?.timeZone);
    if (!zone) return json(res, 400, { error: "timeZone must be an IANA time zone name, like Europe/London." });
    used(zone);
    return json(res, 200, { ok: true });
  };
}
