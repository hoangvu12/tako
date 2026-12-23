import type { BotJobs } from "../host/bot-jobs.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createBotJobRoutes(deps: { jobs: Pick<BotJobs, "stop"> }): RouteHandler {
  return async ({ res, path, method, json }) => {
    const stop = method === "POST" ? path.match(/^\/api\/bots\/([\w-]+)\/bot-jobs\/([\w-]+)\/stop$/) : null;
    if (!stop) return PASS;
    return json(res, 200, { stopped: deps.jobs.stop(stop[1]!, stop[2]!, { kind: "person" }) });
  };
}
