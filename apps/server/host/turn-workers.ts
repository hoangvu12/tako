export type TurnWorker =
  | { kind: "thread"; botId: string; threadId: string; queuedId?: string }
  | { kind: "job"; botId: string; jobId: string };

export interface TurnWorkersDeps {
  generations(threadId: string): ReadonlySet<string> | undefined;
  stopThread(worker: Extract<TurnWorker, { kind: "thread" }>): Promise<void>;
  stopJob(worker: Extract<TurnWorker, { kind: "job" }>): void;
}

const KEPT_PER_CHAT = 32;

export function createTurnWorkers(deps: TurnWorkersDeps) {
  const byChat = new Map<string, Array<{ generation: string; worker: TurnWorker }>>();

  const current = (threadId: string) => {
    const generations = deps.generations(threadId);
    return (byChat.get(threadId) ?? []).filter((entry) => generations?.has(entry.generation));
  };

  return {
    started(threadId: string, generation: string, worker: TurnWorker): void {
      const kept = deps.generations(threadId) ? current(threadId) : byChat.get(threadId) ?? [];
      byChat.set(threadId, [...kept, { generation, worker }].slice(-KEPT_PER_CHAT));
    },

    threads(threadId: string): Array<Extract<TurnWorker, { kind: "thread" }>> {
      return current(threadId).flatMap(({ worker }) => (worker.kind === "thread" ? [worker] : []));
    },

    async stop(threadId: string): Promise<number> {
      const workers = current(threadId).map((entry) => entry.worker);
      byChat.delete(threadId);
      await Promise.all(workers.map(async (worker) => {
        if (worker.kind === "job") deps.stopJob(worker);
        else await deps.stopThread(worker).catch(() => undefined);
      }));
      return workers.length;
    },

    forget(threadId: string): void {
      byChat.delete(threadId);
    },
  };
}

export type TurnWorkers = ReturnType<typeof createTurnWorkers>;
