/** What the app may show of a bot's tracked task: never its private notes, only the first line of its body. */
export interface TrackedTaskView {
  botId: string;
  key: string;
  title: string;
  status: "queued" | "started" | "review" | "done" | "canceled";
  firstLine: string;
  updatedAt: number;
  /** The conversation the task was asked in. */
  originThreadId: string;
  /** The thread doing the work, once one started. */
  workerThreadId?: string;
}

/** The body of a refused finish when the task is no longer waiting for review. */
export interface NotForReview { error: string; notForReview: true }

export const TRACKED_TASKS_FRAME = "trackedTasks";
