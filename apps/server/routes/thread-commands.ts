import type { Viewer, VisibleSet } from "../bot-visibility.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import type { RunningCommands } from "../running-commands.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ThreadCommandRouteDeps {
  commands: Pick<RunningCommands, "output" | "stop">;
  viewerFor(auth: RequestAuth): Viewer;
  visibleTo(viewer: Viewer): Pick<VisibleSet, "thread">;
}

export function createThreadCommandRoutes({ commands, viewerFor, visibleTo }: ThreadCommandRouteDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    const [, threadId, id, action] = /^\/api\/threads\/([\w-]+)\/commands\/([\w-]+)\/(output|stop)$/.exec(path) ?? [];
    if (!threadId || !id || method !== (action === "output" ? "GET" : "POST")) return PASS;
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an admin can see or stop what a bot runs." });
    if (!visibleTo(viewerFor(auth)).thread(threadId)) return json(res, 404, { error: "no such conversation" });
    if (action === "stop") return json(res, 200, { stopping: await commands.stop(threadId, id) });
    const output = await commands.output(threadId, id);
    return output ? json(res, 200, output) : json(res, 404, { error: "no such command" });
  };
}
