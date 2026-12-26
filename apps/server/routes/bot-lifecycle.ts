import { PASS, type RouteHandler } from "./table.ts";

export interface BotLifecycleRouteDeps {
  mainBotDeleteRefusal(botId: string): string | null;
  stopOnThisDevice(): Promise<void>;
  deleteBotWithLifecycle(botId: string): Promise<{ status: number; body: unknown }>;
}

export function createBotLifecycleRoutes(deps: BotLifecycleRouteDeps): RouteHandler {
  const { stopOnThisDevice, deleteBotWithLifecycle, mainBotDeleteRefusal } = deps;
  return async ({ req, res, path, method, json }) => {
    let m: RegExpMatchArray | null = null;
    if (method === "POST" && path === "/api/local-computer/interrupt") {
      if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { error: "content-type must be application/json" });
      }
      await stopOnThisDevice();
      return json(res, 200, { ok: true });
    }
    m = path.match(/^\/api\/bots\/([\w-]+)$/);
    if (m && method === "DELETE") {
      const refused = mainBotDeleteRefusal(m[1]);
      if (refused) return json(res, 409, { error: refused });
      const result = await deleteBotWithLifecycle(m[1]);
      return json(res, result.status, result.body);
    }
    return PASS;
  };
}
