import { apartThread, type TaskOpenedBy } from "../../packages/shared/wire.ts";

interface MainThreadCandidate {
  threadId: string;
  createdAt: number;
  askedAt?: number;
  archivedAt?: number;
  routineRunId?: string;
  background?: true;
  chatApp?: boolean;
  openedBy?: Partial<TaskOpenedBy>;
  parent?: unknown;
  side?: boolean;
}

export function oldestThread(tasks: readonly MainThreadCandidate[]): string | undefined {
  const visible = tasks.filter((task) => !apartThread(task));
  const open = visible.filter((task) => task.archivedAt === undefined);
  return (open.length ? open : visible).reduce<MainThreadCandidate | undefined>(
    (oldest, task) => (!oldest || task.createdAt < oldest.createdAt ? task : oldest), undefined,
  )?.threadId;
}

export function wasOldestThread(tasks: readonly MainThreadCandidate[], threadId: string): boolean {
  const saved = tasks.find((task) => task.threadId === threadId && !apartThread(task));
  return saved !== undefined && !tasks.some((task) => !apartThread(task) && task.archivedAt === undefined && task.createdAt < saved.createdAt);
}

export function staysLastAsked<T extends Pick<MainThreadCandidate, "askedAt">>(tasks: readonly T[], task: T): boolean {
  return tasks.every((other) => other === task || (other.askedAt ?? -1) < (task.askedAt ?? -1));
}

export function mainThread(tasks: readonly MainThreadCandidate[], selectedId?: string, chosenId?: string): string | undefined {
  const open = tasks.filter((task) => !apartThread(task) && task.archivedAt === undefined);
  if (chosenId && open.some((task) => task.threadId === chosenId)) return chosenId;
  const own = open.filter((task) => !task.chatApp && !task.openedBy && !task.parent && !task.side);
  const notChatApp = open.filter((task) => !task.chatApp);
  const pool = own.length ? own : notChatApp.length ? notChatApp : open;
  const asked = pool.reduce<MainThreadCandidate | undefined>(
    (latest, task) => ((task.askedAt ?? -1) > (latest?.askedAt ?? -1) ? task : latest), undefined,
  );
  return asked?.threadId ?? pool.find((task) => task.threadId === selectedId)?.threadId ?? oldestThread(own.length ? own : tasks);
}
