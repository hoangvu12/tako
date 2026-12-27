import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import { TRACKED_TASKS_FRAME, type NotForReview, type TrackedTaskView } from "../../../../../packages/shared/tracked-task-view";
import { ApiError, snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
import { useAskedDevice, useRead, type Shown } from "./use-read";

interface TrackedTasks { tasks: TrackedTaskView[]; missing: DeviceName[] }

const TRACKED_TASKS: Read<TrackedTasks> = {
  path: "/api/tracked-tasks",
  due: { on: [TRACKED_TASKS_FRAME] },
  answer: (body) => {
    const { tasks, missingDevices = [] } = snapshotArrays(body as { tasks: TrackedTaskView[] } & MissingDevices, "tasks");
    return { tasks, missing: missingDevices };
  },
};

export const useTrackedTasks = (): Shown<TrackedTasks> => useRead(TRACKED_TASKS);

const isNotForReview = (error: unknown): boolean => error instanceof ApiError && (error.body as Partial<NotForReview> | undefined)?.notForReview === true;

export function useFinishTask(): (task: TrackedTaskView) => Promise<void> {
  const device = useAskedDevice(), answers = useKeptAnswers();
  const queryKey = keyOf(device, TRACKED_TASKS);
  return async ({ botId, key }) => {
    try {
      const { task } = await sendTo<{ task: TrackedTaskView }>(device, { path: `/api/bots/${encodeURIComponent(botId)}/tracked-tasks/${key}/finish`, method: "POST" });
      await answers.cancelQueries({ queryKey, exact: true });
      answers.setQueryData<Kept<TrackedTasks>>(queryKey, (kept) => kept && {
        ...kept, answer: { ...kept.answer, tasks: kept.answer.tasks.map((one) => (one.botId === botId && one.key === key ? task : one)) },
      });
      void makeDueOn(answers, TRACKED_TASKS_FRAME);
    } catch (error) {
      if (!isNotForReview(error)) throw error;
      await makeDueOn(answers, TRACKED_TASKS_FRAME);
    }
  };
}
