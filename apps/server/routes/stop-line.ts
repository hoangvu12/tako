import { isStopCommand } from "../stop-command.ts";
import { PASS, type RouteHandler } from "./table.ts";

const TEXT_MAX = 2_000;

export function createStopLineRoutes(): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (!(method === "POST" && path === "/api/stop-line")) return PASS;
    let body: unknown;
    try { body = await readBody(req, 8_192); } catch { return json(res, 400, { error: "expected a small JSON body" }); }
    const text = body && typeof body === "object" ? (body as { text?: unknown }).text : undefined;
    if (typeof text !== "string") return json(res, 400, { error: "text must be a string" });
    return json(res, 200, { stop: text.length <= TEXT_MAX && isStopCommand(text) });
  };
}
