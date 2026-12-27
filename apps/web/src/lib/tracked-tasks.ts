import type { TrackedTaskView } from "../../../../packages/shared/tracked-task-view";
import type { Bot } from "@/state/store";

export type JobState = "needs-ok" | "review" | "working" | "waiting" | "queued" | "done" | "canceled";
export interface Job { bot: Bot; task: TrackedTaskView; threadId: string; state: JobState }

export const OPEN_GROUPS = [
  { name: "review", states: ["needs-ok", "review"] },
  { name: "started", states: ["working", "waiting"] },
  { name: "queued", states: ["queued"] },
] as const satisfies ReadonlyArray<{ name: string; states: readonly JobState[] }>;
const CLOSED: readonly JobState[] = ["done", "canceled"];

function stateOf({ status, workerThreadId }: TrackedTaskView, bot: Bot, threadId: string): JobState {
  const chat = bot.tasks?.find((one) => one.threadId === threadId);
  if (chat?.activity === "waiting-on-you" && (status === "started" || (status === "review" && workerThreadId))) return "needs-ok";
  if (status !== "started") return status;
  return chat?.busy || chat?.activity === "working" ? "working" : "waiting";
}

export function jobsOf(bots: readonly Bot[], tasks: readonly TrackedTaskView[]): Job[] {
  return tasks.flatMap((task) => {
    const bot = bots.find(({ id }) => id === task.botId);
    const threadId = task.workerThreadId ?? task.originThreadId;
    return bot ? [{ bot, task, threadId, state: stateOf(task, bot, threadId) }] : [];
  }).sort((a, b) => b.task.updatedAt - a.task.updatedAt);
}

export const jobsIn = (jobs: readonly Job[], states: readonly JobState[]): Job[] => states.flatMap((state) => jobs.filter((job) => job.state === state));
export const jobsForReview = (jobs: readonly Job[]): Job[] => jobsIn(jobs, OPEN_GROUPS[0].states);
export const closedJobs = (jobs: readonly Job[]): Job[] => jobs.filter(({ state }) => CLOSED.includes(state));
