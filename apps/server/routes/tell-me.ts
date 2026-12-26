import { z } from "zod";

import type { ProactivePrefs, TellMeLine, TellMeRemoval } from "../../../packages/shared/check-in.ts";
import { HomeOffline, type HomeVault } from "../home/vault.ts";
import { withRule, type ProactivePrefsStore } from "../host/proactive-prefs.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

const NOTHING_SAID: ProactivePrefs = { tell: [], never: [], quiet: null };
const lineSchema: z.ZodType<TellMeLine> = z.strictObject({ rule: z.enum(["tell", "never", "quiet"]), text: z.string() })
  .refine(({ rule, text }) => withRule(NOTHING_SAID, rule, text) !== null);
const removalSchema: z.ZodType<TellMeRemoval> = z.union([
  z.strictObject({ rule: z.enum(["tell", "never"]), text: z.string() }),
  z.strictObject({ rule: z.literal("quiet") }),
]);

export interface TellMeRouteDeps {
  prefs: Pick<ProactivePrefsStore, "get" | "rule" | "remove">;
  runOnHome: HomeVault["runOnHome"];
  mayChange(auth: RequestAuth): boolean;
}

export function createTellMeRoutes({ prefs, runOnHome, mayChange }: TellMeRouteDeps): RouteHandler {
  const { addTellMe, removeTellMe } = runOnHome({
    addTellMe: ({ rule, text }: TellMeLine) => (prefs.rule(rule, text, "person") ? prefs.get() : null),
    removeTellMe: prefs.remove,
  });
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== "/api/check-in/tell-me" || (method !== "POST" && method !== "DELETE")) return PASS;
    if (!mayChange(auth)) return json(res, 403, { error: "forbidden" });
    const body = await readBody(req, 4_096);
    let kept: ProactivePrefs | null;
    try {
      if (method === "POST") {
        const line = lineSchema.safeParse(body);
        if (!line.success) return json(res, 400, { error: "Send rule tell or never with one short line, or rule quiet with two different times, like 21:30 to 08:00." });
        kept = await addTellMe(line.data);
      } else {
        const gone = removalSchema.safeParse(body);
        if (!gone.success) return json(res, 400, { error: "Send rule tell or never with the line's text, or rule quiet." });
        kept = await removeTellMe(gone.data);
      }
    } catch (error) {
      if (error instanceof HomeOffline) return json(res, error.status, { error: "Your home device is offline, and this is kept there." });
      throw error;
    }
    return kept ? json(res, 200, kept) : json(res, 409, { error: "The main bot's memory is off, so this can't be saved." });
  };
}
