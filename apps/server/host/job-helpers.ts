import type { Coordinator } from "../coordinator.ts";
import type { ThreadResult } from "./result-wakes.ts";
import type { ThreadWorktrees } from "./thread-worktrees.ts";

export type OpenedThread = { state: "running" } | { state: "queued"; position?: number } | { state: "failed"; error: string };

export interface JobHelpersDeps {
  coordinator: Pick<Coordinator, "node" | "waitForHelper" | "helperNotStarted" | "helperResult" | "worksIn">;
  worktrees: Pick<ThreadWorktrees, "open">;
  betweenBots(threadId: string): boolean;
  lastSender(threadId: string): string | undefined;
  stop(botId: string, threadIds: readonly string[]): Promise<void>;
}

const JOB_OVER = "The job this was for has ended, so it did not start.";

export function createJobHelpers(deps: JobHelpersDeps) {
  const { coordinator } = deps;
  const opening = new Map<string, Promise<string>>();
  const over = (id: string): boolean => ["completed", "failed", "cancelled"].includes(coordinator.node(id)!.status);
  const jobOf = (assignmentId: string | undefined): string | undefined =>
    assignmentId !== undefined && coordinator.node(assignmentId)?.job ? assignmentId : undefined;

  return {
    jobOf,

    async ensureFolder(jobId: string): Promise<string | undefined> {
      const folder = coordinator.node(jobId)!.folder;
      if (!folder?.makeWorktreeOf) return folder?.cwd;
      const made = opening.get(jobId) ?? deps.worktrees.open(folder.makeWorktreeOf).then(({ cwd }) => {
        coordinator.worksIn(jobId, cwd);
        return cwd;
      }).finally(() => opening.delete(jobId));
      opening.set(jobId, made);
      return made;
    },

    async start(jobId: string, thread: { botId: string; threadId: string }, title: string, start: () => Promise<OpenedThread>): Promise<OpenedThread> {
      if (!coordinator.waitForHelper(jobId, { threadId: thread.threadId, title })) return { state: "failed", error: JOB_OVER };
      const outcome = await start();
      if (outcome.state === "failed") coordinator.helperNotStarted(jobId, thread.threadId);
      else if (over(jobId)) await deps.stop(thread.botId, [thread.threadId]);
      return outcome;
    },

    keepForJobs: ({ threadId, id, text, files }: ThreadResult): boolean => coordinator.helperResult(threadId, { id, text, files }),

    chatToWake: (parentThreadId: string, { threadId }: ThreadResult): string | undefined =>
      [parentThreadId, deps.lastSender(threadId)].find((chat) => chat !== undefined && !deps.betweenBots(chat)),
  };
}
