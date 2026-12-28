import { friendlyError } from "@/lib/plain-error";
import type { KnownJob } from "../../../../../packages/shared/known-jobs";
import { snapshotArrays } from "../api";
import { useChanges, type Changes } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

export interface JobRef { id: string; name: string }

interface KnownJobs { jobs: KnownJob[] }

const JOBS_CHANGED = "known-jobs";
const pathOf = (botId: string) => `/api/bots/${encodeURIComponent(botId)}/known-jobs`;

const jobsOf = (botId: string): Read<KnownJobs> => ({
  path: pathOf(botId),
  due: { on: [JOBS_CHANGED] },
  answer: (body) => snapshotArrays(body as KnownJobs, "jobs"),
});

export const useKnownJobs = (botId: string): Shown<KnownJobs> => useRead(jobsOf(botId));

export interface NotDeleted { reason: string }

export interface JobSaves extends Pick<Changes<KnownJobs>, "busy"> {
  remove(id: string): Promise<NotDeleted | undefined>;
}

export function useJobSaves(botId: string): JobSaves {
  const { busy, saveForReply } = useChanges(jobsOf(botId), JOBS_CHANGED);
  return {
    busy,
    remove: (id) => saveForReply({
      of: id, path: `${pathOf(botId)}/${encodeURIComponent(id)}`, method: "DELETE",
      applied: (kept) => ({ ...kept, jobs: kept.jobs.filter((job) => job.id !== id) }),
    }).then(() => undefined, (error: unknown) => ({ reason: friendlyError(error, "") })),
  };
}
