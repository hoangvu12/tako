// The waits a bot set itself (wait_until), as a bot's Routines list shows them, and their Cancel.
import { waitView, type WaitManager } from "../waits.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface WaitListRouteDeps {
  waits: Pick<WaitManager, "all" | "cancel">;
}

export function createWaitListRoutes({ waits }: WaitListRouteDeps): RouteHandler {
  return async ({ res, path, method, json }: RouteContext) => {
    if (path === "/api/waits" && method === "GET") {
      return json(res, 200, { waits: waits.all().filter((wait) => !wait.ending).map(waitView) });
    }
    const cancel = method === "POST" ? /^\/api\/waits\/([\w-]{1,128})\/cancel$/.exec(path) : null;
    if (!cancel) return PASS;
    const wait = waits.all().find((candidate) => candidate.id === cancel[1] && !candidate.ending);
    if (!wait) return json(res, 404, { error: "no such wait" });
    waits.cancel(wait.id, wait.botId);
    return json(res, 200, { ok: true });
  };
}
