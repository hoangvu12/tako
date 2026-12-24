import { knownTimeZone, type PersonZone } from "../time-zone.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createTimeZoneRoutes({ ownerActiveIn }: Pick<PersonZone, "ownerActiveIn">): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/time-zone" || method !== "PUT") return PASS;
    const zone = knownTimeZone((await readBody(req, 4096) as { timeZone?: unknown } | null)?.timeZone);
    if (!zone) return json(res, 400, { error: "timeZone must be an IANA time zone name, like Europe/London." });
    ownerActiveIn(zone);
    return json(res, 200, { ok: true });
  };
}
