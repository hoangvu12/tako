import type { NotForReview, TrackedTaskView } from "../../../packages/shared/tracked-task-view.ts";
import type { RequestAuth } from "../request-auth.ts";
import { everyBotsTasks, firstLine, setTrackedState, type TaskHeadline, trackedTask } from "../tracked-tasks.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface TrackedTaskViewDeps {
  sees: (auth: RequestAuth) => (botId: string) => boolean;
  changed(botId: string): void;
}

const FINISH = /^\/api\/bots\/([\w-]{1,128})\/tracked-tasks\/([A-Z]{1,3}-\d{1,9})\/finish$/;

const trackedTaskView = (botId: string, task: TaskHeadline): TrackedTaskView => ({
  botId, key: task.key, title: task.title, status: task.status, firstLine: firstLine(task.body), updatedAt: task.updatedAt, originThreadId: task.originThread,
  ...(task.workerThread ? { workerThreadId: task.workerThread } : {}),
});

export function createTrackedTaskViewRoutes(deps: TrackedTaskViewDeps): RouteHandler {
  return async ({ res, path, method, auth, json }) => {
    if (method === "GET" && path === "/api/tracked-tasks") {
      const sees = deps.sees(auth);
      return json(res, 200, { tasks: everyBotsTasks().filter(({ botId }) => sees(botId)).map(({ botId, ...task }) => trackedTaskView(botId, task)) });
    }
    const finish = method === "POST" ? FINISH.exec(path) : null;
    if (!finish) return PASS;
    const [, botId, key] = finish as unknown as [string, string, string];
    const task = deps.sees(auth)(botId) ? trackedTask(botId, key) : undefined;
    if (!task) return json(res, 404, { error: "no such task" });
    if (task.status !== "review") return json(res, 409, { error: "only a task waiting for review can be finished", notForReview: true } satisfies NotForReview);
    const finished = setTrackedState(botId, key, "done", null, undefined, "person");
    deps.changed(botId);
    return json(res, 200, { task: trackedTaskView(botId, finished!) });
  };
}
