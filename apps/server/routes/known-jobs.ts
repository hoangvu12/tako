import type { KnownJobs } from "../control/jobs/known-jobs.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createKnownJobRoutes({ jobs, bot }: { jobs: Pick<KnownJobs, "rows" | "view" | "remove">; bot(id: string): boolean }): RouteHandler {
  return async ({ res, path, method, json }) => {
    const [, botId, jobId] = /^\/api\/bots\/([\w-]+)\/known-jobs(?:\/([a-z0-9-]+))?$/u.exec(path) ?? [];
    if (!botId) return PASS;
    if (!bot(botId)) return json(res, 404, { error: "no such bot" });
    if (!jobId && method === "GET") return json(res, 200, { jobs: jobs.rows(botId) });
    if (jobId && method === "GET") {
      const job = jobs.view(botId, jobId);
      return job ? json(res, 200, job) : json(res, 404, { error: "The bot knows no such job." });
    }
    if (jobId && method === "DELETE") return jobs.remove(botId, jobId) ? json(res, 200, { ok: true }) : json(res, 404, { error: "The bot knows no such job." });
    return PASS;
  };
}
