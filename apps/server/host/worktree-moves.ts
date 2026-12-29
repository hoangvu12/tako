import { sharedProjectFolder } from "../bot-cwd.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Store } from "../store.ts";
import type { OpenedWorktree, ThreadWorktrees } from "./thread-worktrees.ts";

const CARRY_ON = "[This thread works in its own worktree now. Go on there with what you were doing.]";
const LOOK_IF_FREE_MS = 400;

export interface WorktreeMovesDeps {
  dataDir: string;
  store: Pick<Store, "taskByThread" | "placeThread" | "patchTask">;
  worktrees: Pick<ThreadWorktrees, "holds" | "startFor" | "open" | "undo">;
  mainThread(botId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  stoppedByPerson(threadId: string): boolean;
  carryOn(botId: string, threadId: string, note: string): Promise<unknown>;
  settled(): void;
}

export function createWorktreeMoves({ dataDir, store, worktrees, mainThread, busy, stoppedByPerson, carryOn, settled }: WorktreeMovesDeps) {
  const leaving = new Map<string, OpenedWorktree | "opening">();
  const goingOn = new Set<string>();

  function place(botId: string, threadId: string, { cwd }: OpenedWorktree): void {
    store.placeThread(botId, threadId, { cwd, project: store.taskByThread(botId, threadId)!.project });
    store.patchTask(botId, threadId, { resumeCursors: {} });
  }

  function goOnWhenFree(botId: string, threadId: string): void {
    setTimeout(() => {
      if (!goingOn.has(threadId)) return;
      const isWanted = store.taskByThread(botId, threadId) && !stoppedByPerson(threadId);
      if (isWanted && busy(botId, threadId)) return goOnWhenFree(botId, threadId);
      goingOn.delete(threadId);
      const started = isWanted ? carryOn(botId, threadId, CARRY_ON) : Promise.resolve();
      started.catch((error: Error) => console.warn(`worktree move: ${error.message}`)).finally(settled);
    }, LOOK_IF_FREE_MS);
  }

  async function move(botId: string, threadId: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const refuse = (status: number, error: string) => ({ status, body: { error } });
    const task = store.taskByThread(botId, threadId);
    if (!task) return refuse(404, "no such thread");
    if (mainThread(botId) === threadId) return refuse(409, 'The main chat stays where it is: start a thread with isolation "worktree" instead.');
    if (leaving.has(threadId) || worktrees.holds(task.cwd)) return refuse(409, "This thread has its own worktree already.");
    const folder = sharedProjectFolder(task.cwd, dataDir);
    if (!folder) return refuse(400, "This thread works in no project's folder, so there is nothing to make a worktree of.");
    leaving.set(threadId, "opening");
    try {
      const start = await worktrees.startFor(task, { cwd: folder });
      if ("error" in start) return refuse(400, start.error);
      const opened = await worktrees.open(start.from), isWorking = busy(botId, threadId);
      if (!store.taskByThread(botId, threadId)) {
        await worktrees.undo(opened);
        return refuse(404, "no such thread");
      }
      if (isWorking) leaving.set(threadId, opened);
      else place(botId, threadId, opened);
      const next = isWorking ? "The thread moves when this turn ends, and goes on there by itself: end the turn now." : "The thread's next turn starts there.";
      return { status: 200, body: { path: opened.cwd, branch: opened.made.branch, told: `${start.told} ${next}` } };
    } finally {
      if (leaving.get(threadId) === "opening") leaving.delete(threadId);
    }
  }

  return {
    goesOn: (threadId: string): boolean => goingOn.has(threadId),
    folders: (): string[] => [...leaving.values()].flatMap((opened) => (opened === "opening" ? [] : [opened.cwd])),

    turnStarted: (threadId: string): boolean => goingOn.delete(threadId),

    turnEnded(botId: string, threadId: string, wantsMore: boolean): void {
      const opened = leaving.get(threadId);
      if (!opened || opened === "opening") return;
      leaving.delete(threadId);
      place(botId, threadId, opened);
      if (!wantsMore) return;
      goingOn.add(threadId);
      goOnWhenFree(botId, threadId);
    },

    routes: (async ({ res, path, method, json }) => {
      const m = path.match(/^\/api\/bots\/([\w-]+)\/tasks\/([\w-]+)\/worktree$/);
      if (m && method === "POST") {
        const { status, body } = await move(m[1]!, m[2]!);
        return json(res, status, body);
      }
      return PASS;
    }) satisfies RouteHandler,
  };
}
