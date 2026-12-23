import type { WireCommand } from "../../packages/shared/bot-work.ts";
import { OUTPUT_READ_CHARS, safeCommand, safeOutput } from "./command-text.ts";
import type { ProviderAdapter } from "./contracts.ts";
import { threadJobs, type JobSupervisor } from "./jobs/supervisor.ts";

export interface CommandOutput { text: string; truncated: boolean; state: WireCommand["state"] }

export interface RunningCommandsDeps {
  jobs: Pick<JobSupervisor, "list" | "tail" | "stop">;
  engines(): readonly Pick<ProviderAdapter, "commands">[];
  changed(threadId: string): void;
}

export function createRunningCommands({ jobs, engines, changed }: RunningCommandsDeps) {
  const heard = new WeakSet<object>();
  const shells = () => engines().flatMap(({ commands }) => {
    if (!commands) return [];
    if (!heard.has(commands)) {
      heard.add(commands);
      commands.onChange(changed);
    }
    return [commands];
  });
  const jobOf = (threadId: string, id: string) => jobs.list().find((job) => job.id === id && job.threadId === threadId);
  const shellOf = (threadId: string, id: string) => shells().find((shell) => shell.list(threadId).some((command) => command.id === id));
  return {
    of: (threadId: string): WireCommand[] => [
      ...threadJobs(jobs.list(), threadId).map((job) => ({ ...job, label: safeCommand(job.label), command: safeCommand(job.command) })),
      ...shells().flatMap((shell) => shell.list(threadId)),
    ].sort((a, b) => a.startedAt - b.startedAt),
    async output(threadId: string, id: string): Promise<CommandOutput | null> {
      const job = jobOf(threadId, id);
      if (job) {
        const tail = jobs.tail(id, job.botId, OUTPUT_READ_CHARS);
        return tail && { ...safeOutput({ text: tail.text, startCut: tail.truncated }), state: job.state };
      }
      const shell = shellOf(threadId, id), command = shell?.list(threadId).find((one) => one.id === id);
      const output = await shell?.output(threadId, id);
      return output && command ? { ...output, state: command.state } : null;
    },
    async stop(threadId: string, id: string): Promise<boolean> {
      const job = jobOf(threadId, id);
      if (job) return job.state === "running" && jobs.stop(id, job.botId, "stopped by the person") !== null;
      return (await shellOf(threadId, id)?.stop(threadId, id)) ?? false;
    },
  };
}

export type RunningCommands = ReturnType<typeof createRunningCommands>;
