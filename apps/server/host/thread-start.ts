import { createTrackedTasks, trackedTask, type LedgerContext } from "../tracked-tasks.ts";
import { WORKER_WRITE_REFUSAL } from "../agent-tool-policy.ts";
import type { BotRecord } from "../store.ts";
import { setThreadSkills } from "../thread-picks.ts";
import type { TrackedTaskLifecycle } from "./tracked-task-lifecycle.ts";

export interface ThreadFields {
  projectId?: string;
  skills: string[];
  servers: string[];
  tracks: boolean;
  taskKey?: string;
}

interface OpenedThread { id: string; title: string }
type Checked = ThreadFields | { error: string } | { existing: { threadId: string; title: string; taskId: string; state: string } };

export interface ThreadStartDeps {
  skillsNotInPool(bot: BotRecord, threadId: string, names: readonly string[]): string[];
  askMcpServers(bot: BotRecord, fromThreadId: string, thread: OpenedThread, names: readonly string[]): Promise<string[]>;
  chatBetweenBots(threadId: string): boolean;
  openedThread(threadId: string): boolean;
  workerThread(botId: string, threadId: string): { title: string; state: string } | undefined;
  ledger(bot: BotRecord, threadId: string): LedgerContext;
  trackedTasks: Pick<TrackedTaskLifecycle, "launched">;
}

const names = (value: unknown): string[] => (Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : []);
const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function createThreadStart(deps: ThreadStartDeps) {
  return {
    check(from: BotRecord, fromThreadId: string, body: Record<string, unknown>): Checked {
      const folder = words(body.folder), projects = from.projects ?? [];
      const project = folder ? projects.find(({ id, name }) => id === folder || name.trim().toLowerCase() === folder.toLowerCase()) : undefined;
      if (folder && !project) return { error: `You have no folder named "${folder}"${projects.length ? `, the folders are: ${projects.map(({ name }) => name).join(", ")}` : ": you have no folders; leave folder out"}` };
      const skills = names(body.skills), strayed = deps.skillsNotInPool(from, fromThreadId, skills);
      if (strayed.length) return { error: `no skill named ${strayed.join(", ")} among the ones you can read; find one with read_skill query` };
      const forOtherBot = deps.chatBetweenBots(fromThreadId), tracks = !deps.openedThread(fromThreadId) && !forOtherBot;
      const taskKey = words(body.taskId), tracked = taskKey ? trackedTask(from.id, taskKey) : undefined;
      if (taskKey && !tracks) return { error: forOtherBot ? "Work on another bot's job has no tracked task: leave task_id out." : WORKER_WRITE_REFUSAL };
      if (taskKey && !tracked) return { error: `You have no task ${taskKey}: create it with create_tracked_tasks or find it with list_tracked_tasks.` };
      const bound = tracked?.workerThread ? deps.workerThread(from.id, tracked.workerThread) : undefined;
      if (tracked && bound) return { existing: { threadId: tracked.workerThread!, title: bound.title, taskId: tracked.key, state: bound.state } };
      return { ...(project ? { projectId: project.id } : {}), skills, servers: names(body.mcpServers), tracks, ...(tracked ? { taskKey: tracked.key } : {}) };
    },

    async equip(from: BotRecord, fromThreadId: string, { skills, servers }: ThreadFields, thread: OpenedThread): Promise<string[]> {
      if (skills.length) setThreadSkills(from.id, thread.id, skills);
      return servers.length ? deps.askMcpServers(from, fromThreadId, thread, servers) : [];
    },

    track(from: BotRecord, fromThreadId: string, { tracks, taskKey }: ThreadFields, thread: OpenedThread, started: boolean): string | undefined {
      if (!tracks) return undefined;
      const created = taskKey ? undefined : createTrackedTasks(deps.ledger(from, fromThreadId), [{ title: thread.title }]);
      const key = taskKey ?? (created?.ok ? created.tasks[0]!.key : undefined);
      if (key && started) deps.trackedTasks.launched(from.id, key, thread.id);
      return key;
    },
  };
}

export type ThreadStart = ReturnType<typeof createThreadStart>;
