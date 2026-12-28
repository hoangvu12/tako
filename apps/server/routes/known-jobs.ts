import type { KnownJobs } from "../control/jobs/known-jobs.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createKnownJobRoutes({ jobs, bot }: { jobs: Pick<KnownJobs, "list" | "view" | "remove">; bot(id: string): boolean }): RouteHandler {
  return async ({ res, path, method, json }) => {
    const [, botId, jobId] = /^\/api\/bots\/([\w-]+)\/known-jobs(?:\/([a-z0-9-]+))?$/u.exec(path) ?? [];
    if (!botId) return PASS;
    if (!bot(botId)) return json(res, 404, { error: "no such bot" });
    if (!jobId && method === "GET") return json(res, 200, { jobs: jobs.list(botId) });
    if (jobId && method === "GET") {
      const job = jobs.view(botId, jobId);
      return job ? json(res, 200, job) : json(res, 404, { error: "The bot knows no such job." });
    }
    if (jobId && method === "DELETE") { jobs.remove(botId, jobId); return json(res, 200, { ok: true }); }
    return PASS;
  };
}
