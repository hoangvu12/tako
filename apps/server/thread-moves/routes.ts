import { pressedByPerson } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { LeavingThreads } from "./leaving.ts";

export function threadMoveRoutes({ leaving, desktopManaged }: { leaving: LeavingThreads; desktopManaged: boolean }): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const m = path.match(/^\/api\/bots\/([\w-]+)\/tasks\/([\w-]+)\/device$/);
    if (m && method === "POST") {
      const { device } = await readBody(req) as { device?: unknown };
      if (typeof device !== "string" || !device.trim()) return json(res, 400, { error: "device is required" });
      const { status, body } = await leaving.move(m[1]!, m[2]!, device, pressedByPerson(auth, req, desktopManaged) ? "person" : "bot");
      return json(res, status, body);
    }
    return PASS;
  };
}
