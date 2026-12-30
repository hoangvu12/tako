import type { Bot, Task } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { childThreads, threadParent, type ChildThread } from "./child-threads";
import { t } from "./i18n";

export type StartedState = "working" | "waiting" | "needs-you" | "done" | "failed";

export interface WorkNode {
  id: string;
  botId: string;
  botName: string;
  title: string;
  kind: "subagent" | "thread";
  state: StartedState;
  since: number;
  createdAt: number;
  project?: string;
  hostedOn?: string;
  runningInBranch: boolean;
  children: WorkNode[];
}

export const stillRunning = (state: StartedState): boolean => state !== "done" && state !== "failed";

function ownState(task: Task): StartedState {
  if (task.subagent) return task.subagent.status === "running" ? "working" : task.subagent.status;
  if (task.activity === "waiting-on-you") return "needs-you";
  if (task.busy || task.activity === "working") return "working";
  return task.waitingForTeammates ? "waiting" : "done";
}

export const needsYou = (node: WorkNode): boolean => node.state === "needs-you" || node.children.some(needsYou);
export const onlyNeedingYou = (nodes: readonly WorkNode[]): WorkNode[] => nodes.filter(needsYou).map((node) => ({ ...node, children: onlyNeedingYou(node.children) }));
export const needsYouFirst = (nodes: WorkNode[]): WorkNode[] => [...nodes.filter(needsYou), ...nodes.filter((node) => !needsYou(node))];

export function workNode(bots: readonly Bot[], { bot, task }: ChildThread): WorkNode {
  const children = workTree(bots, [task.threadId]);
  const below = children.some((child) => child.runningInBranch);
  const own = ownState(task);
  const state = own === "done" && below ? "waiting" : own;
  return {
    id: task.threadId, botId: bot.id, botName: bot.name, title: task.title, kind: task.subagent ? "subagent" : "thread", state,
    since: state === "working" && task.turnStartedAt ? task.turnStartedAt : task.createdAt, createdAt: task.createdAt,
    ...(task.project ? { project: task.project } : {}),
    ...(task.hostedOn ? { hostedOn: task.hostedOn } : {}),
    runningInBranch: stillRunning(state) || below, children,
  };
}

export function workTree(bots: readonly Bot[], parents: readonly string[]): WorkNode[] {
  const oldestFirst = parents.flatMap((parent) => childThreads(bots, parent)).sort((a, b) => a.task.createdAt - b.task.createdAt);
  return needsYouFirst(oldestFirst.map((child) => workNode(bots, child)));
}

export const runningCount = (nodes: readonly WorkNode[]): number =>
  nodes.reduce((count, node) => count + Number(stillRunning(node.state)) + runningCount(node.children), 0);

type Waiter = Pick<Bot, "busy" | "activity" | "waitingForTeammates" | "waitingOnStarted">;

const idle = (owner: Waiter) => !owner.busy && owner.activity !== "working" && owner.activity !== "waiting-on-you" && !owner.waitingForTeammates;

function withWaits(bots: Bot[]): Bot[] {
  const tasks = new Map(bots.flatMap((bot) => (bot.tasks ?? []).map((task) => [task.threadId, task] as const)));
  const waiting = new Set<string>();
  for (const task of tasks.values()) {
    if (task.routineRunId || task.archivedAt !== undefined || !stillRunning(ownState(task))) continue;
    for (let above = threadParent(task); above && !waiting.has(above.threadId); above = threadParent(tasks.get(above.threadId) ?? {})) waiting.add(above.threadId);
  }
  const waits = (threadId: string, owner: Waiter) => waiting.has(threadId) && idle(owner);
  const marked = { waitingForTeammates: true, waitingOnStarted: true } as const;
  let changed = false;
  const next = bots.map((bot) => {
    const own = waits(bot.threadId, bot);
    if (!own && !(bot.tasks ?? []).some((task) => waits(task.threadId, task))) return bot;
    changed = true;
    return { ...bot, ...(own ? marked : {}), ...(bot.tasks ? { tasks: bot.tasks.map((task) => waits(task.threadId, task) ? { ...task, ...marked } : task) } : {}) };
  });
  return changed ? next : bots;
}

const waited = new WeakMap<Bot[], Bot[]>();

export function withStartedWorkWaits<S extends { bots: Bot[] }>(state: S): S {
  let bots = waited.get(state.bots);
  if (!bots) waited.set(state.bots, bots = withWaits(state.bots));
  return bots === state.bots ? state : { ...state, bots };
}

export const waitLabel = (owner: Pick<Bot, "waitingOnStarted">, onTeammate: LocaleKey): string => t(owner.waitingOnStarted ? "ambient.status.waiting" : onTeammate);

export function teammatesWorkingLabel(bots: readonly Bot[], bot: Pick<Bot, "threadId" | "waitingOnStarted">): string {
  if (!bot.waitingOnStarted) return t("chat.teammatesWorking");
  const count = runningCount(workTree(bots, [bot.threadId]));
  return t(count === 1 ? "startedWork.working.one" : "startedWork.working.many", { count });
}
