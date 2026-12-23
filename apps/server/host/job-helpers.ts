import type { Coordinator } from "../coordinator.ts";
import { createHelperWorktree } from "../helper-worktree.ts";
import type { ThreadResult } from "./result-wakes.ts";

export type OpenedThread = { state: "running" } | { state: "queued"; position: number } | { state: "failed"; error: string };

export interface JobHelpersDeps {
  coordinator: Pick<Coordinator, "node" | "helperOpened" | "helperNotStarted" | "helperResult" | "worksIn">;
  dataDir: string;
  betweenBots(threadId: string): boolean;
  /** The chat of the same bot that last wrote to this thread. */
  lastSender(threadId: string): string | undefined;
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

    /** The chat to wake with a thread's result, if any. The jobs that wait for the thread keep it, and only a turn of one
     * of them reads it. A chat between two bots isn't woken once the job is over: the chat that wrote to the thread since is. */
    reader(parentThreadId: string, result: ThreadResult): string | undefined {
      const kept = coordinator.helperResult(result.threadId, { id: result.id, text: result.text });
      const reader = kept ? undefined : [parentThreadId, deps.lastSender(result.threadId)].find((threadId) => threadId !== undefined && !deps.betweenBots(threadId));
      if (!reader) result.accepted();
      return reader;
    },
  };
}
