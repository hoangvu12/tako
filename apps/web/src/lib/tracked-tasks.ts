import { useSyncExternalStore } from "react";

import type { DeviceName, MissingDevices } from "../../../../packages/shared/device-link";
import { TRACKED_TASKS_FRAME, type NotForReview, type TrackedTaskView } from "../../../../packages/shared/tracked-task-view";
import { api, ApiError } from "@/state/api";
import type { Bot } from "@/state/store";
import { listenLiveFrames } from "./live-events";

interface Read { tasks: readonly TrackedTaskView[] | null; missing: readonly DeviceName[]; failed: boolean }

let read: Read = { tasks: null, missing: [], failed: false };
let loading: Promise<void> | null = null;
let changedWhileLoading = false;
let finishes = 0;
let unlisten: (() => void) | null = null;
const listeners = new Set<() => void>();
const LIST_CHANGED: ReadonlySet<string> = new Set([TRACKED_TASKS_FRAME, "lists.stale"]);

function show(next: Read): void {
  read = next;
  for (const listener of listeners) listener();
}

export function loadTrackedTasks(): Promise<void> {
  if (loading) { changedWhileLoading = true; return loading; }
  const finishesBefore = finishes;
  loading = api<{ tasks: TrackedTaskView[] } & MissingDevices>("/api/tracked-tasks")
    .then(({ tasks, missingDevices = [] }) => {
      if (finishes === finishesBefore) show({ tasks, missing: missingDevices, failed: false });
      else changedWhileLoading = true;
    })
    .catch(() => show({ ...read, failed: true }))
    .finally(() => {
      loading = null;
      if (changedWhileLoading) { changedWhileLoading = false; void loadTrackedTasks(); }
    });
  return loading;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    unlisten = listenLiveFrames({ onFrame: ({ kind }) => { if (LIST_CHANGED.has(kind)) void loadTrackedTasks(); }, onMissedFrames: () => void loadTrackedTasks() });
    void loadTrackedTasks();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { unlisten?.(); unlisten = null; }
  };
}

export function useTrackedTasks(): Read {
  return useSyncExternalStore(subscribe, () => read, () => read);
}

export async function finishTrackedTask({ botId, key }: TrackedTaskView): Promise<void> {
  try {
    const { task } = await api<{ task: TrackedTaskView }>(`/api/bots/${encodeURIComponent(botId)}/tracked-tasks/${key}/finish`, { method: "POST" });
    finishes++;
    show({ ...read, tasks: read.tasks?.map((one) => (one.botId === botId && one.key === key ? task : one)) ?? null });
  } catch (error) {
    if (!isNotForReview(error)) throw error;
    await loadTrackedTasks();
  }
}

const isNotForReview = (error: unknown): boolean => error instanceof ApiError && (error.body as Partial<NotForReview> | undefined)?.notForReview === true;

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
