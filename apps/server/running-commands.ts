import type { WireCommand } from "../../packages/shared/bot-work.ts";
import { threadJobs, type JobSupervisor } from "./jobs/supervisor.ts";

export const COMMAND_OUTPUT_MAX_CHARS = 16_000;

export interface CommandOutput { text: string; truncated: boolean; state: WireCommand["state"] }

export function createRunningCommands(jobs: Pick<JobSupervisor, "list" | "tail" | "stop">) {
  const jobOf = (threadId: string, id: string) => jobs.list().find((job) => job.id === id && job.threadId === threadId);
  return {
    of: (threadId: string): WireCommand[] => threadJobs(jobs.list(), threadId),
    async output(threadId: string, id: string): Promise<CommandOutput | null> {
      const job = jobOf(threadId, id);
      const tail = job && jobs.tail(id, job.botId, COMMAND_OUTPUT_MAX_CHARS);
      return tail ? { ...tail, state: job.state } : null;
    },
    async stop(threadId: string, id: string): Promise<boolean> {
      const job = jobOf(threadId, id);
      return job?.state === "running" && jobs.stop(id, job.botId, "stopped by the person") !== null;
    },
  };
}

export type RunningCommands = ReturnType<typeof createRunningCommands>;
