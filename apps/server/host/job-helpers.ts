import type { Coordinator } from "../coordinator.ts";
import { createHelperWorktree } from "../helper-worktree.ts";
import type { ThreadResult } from "./result-wakes.ts";

export type OpenedThread = { state: "running" } | { state: "queued"; position: number } | { state: "failed"; error: string };

export interface JobHelpersDeps {
  coordinator: Pick<Coordinator, "node" | "helperOpened" | "helperNotStarted" | "helperResult" | "worksIn">;
  dataDir: string;
  betweenBots(threadId: string): boolean;
  /** Stops threads this bot opened, with what they opened. */
  stop(botId: string, threadIds: readonly string[]): Promise<void>;
}

const JOB_OVER = "The job this was for has ended, so it did not start.";

/** The subagents of a job another bot gave: the job stays open until each one's result reached a turn of it. */
export function createJobHelpers(deps: JobHelpersDeps) {
  const { coordinator } = deps;
  const over = (id: string): boolean => ["completed", "failed", "cancelled"].includes(coordinator.node(id)!.status);
  const jobOf = (assignmentId: string | undefined): string | undefined =>
    assignmentId !== undefined && coordinator.node(assignmentId)?.job ? assignmentId : undefined;

  return {
    jobOf,

    /** The folder the job's requester chose for it. */
    async folder(jobId: string): Promise<string | undefined> {
      const folder = coordinator.node(jobId)!.folder;
      if (!folder?.worktreeOf) return folder?.cwd;
      const { cwd } = await createHelperWorktree(folder.worktreeOf, deps.dataDir);
      coordinator.worksIn(jobId, cwd);
      return cwd;
    },

    async start(jobId: string, thread: { botId: string; threadId: string }, title: string, start: () => Promise<OpenedThread>): Promise<OpenedThread> {
      if (!coordinator.helperOpened(jobId, { threadId: thread.threadId, title })) return { state: "failed", error: JOB_OVER };
      const outcome = await start();
      if (outcome.state === "failed") coordinator.helperNotStarted(jobId, thread.threadId);
      else if (over(jobId)) await deps.stop(thread.botId, [thread.threadId]);
      return outcome;
    },

    /** The jobs that wait for this thread keep its result, and only a turn of one of them reads it. A chat between two
     * bots is nobody's to wake once the job is over. */
    take(parentThreadId: string, result: ThreadResult): boolean {
      if (!coordinator.helperResult(result.threadId, { id: result.id, text: result.text }) && !deps.betweenBots(parentThreadId)) return false;
      result.accepted();
      return true;
    },
  };
}
