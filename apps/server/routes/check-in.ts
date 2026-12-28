import { z } from "zod";

import { LOOKS_PER_DAY, type CheckInChange, type CheckInView, type LooksPerDay } from "../../../packages/shared/check-in.ts";
import type { CheckIn } from "../check-in/check-in.ts";
import { HomeOffline, type HomeVault } from "../home/vault.ts";
import type { ProactivePrefsStore } from "../host/proactive-prefs.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const looksPerDay = z.union(LOOKS_PER_DAY.map((count) => z.literal(count))) as z.ZodType<LooksPerDay>;
const changeSchema: z.ZodType<CheckInChange> = z.strictObject({ enabled: z.boolean().optional(), looksPerDay: looksPerDay.optional() })
  .refine((change) => Object.keys(change).length > 0);

export function createCheckInRoutes(deps: { checkIn: CheckIn; prefs: Pick<ProactivePrefsStore, "get">; runOnHome: HomeVault["runOnHome"]; mayChange(auth: RequestAuth): boolean }): RouteHandler {
  const { checkInView, changeCheckIn } = deps.runOnHome({
    checkInView: (): CheckInView => ({ ...deps.checkIn.view(), tellMe: deps.prefs.get() }),
    changeCheckIn: deps.checkIn.change,
  });
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/check-in" || (method !== "GET" && method !== "PATCH")) return PASS;
    if (!deps.mayChange(auth)) return json(res, 403, { error: "forbidden" });
    try {
      if (method === "GET") return json(res, 200, await checkInView());
      const change = changeSchema.safeParse(await readBody(req, 4_096));
      if (!change.success) return json(res, 400, { error: "send enabled, looksPerDay (12, 3 or 1), or both" });
      return json(res, 200, await changeCheckIn(change.data));
    } catch (error) {
      if (error instanceof HomeOffline) return json(res, error.status, { error: "Your home device is offline, and the check-in runs there." });
      throw error;
    }
  };
}
