import { api, MESSAGE_PAGE_SIZE, type Action, type AppState } from "@/state/store";
import { snapshotArrays } from "@/state/api";

type Snapshot = Omit<Extract<Action, { type: "hydrate" }>, "type">;

export async function refreshSnapshot({ bots, selectedId, transcriptGeneration }: AppState, dispatch: (action: Action) => void): Promise<void> {
  const taskIdsAtStart = new Set(bots.flatMap((owner) => owner.tasks?.map((task) => task.threadId) ?? []));
  const answer = snapshotArrays(await api<Snapshot>(`/api/bots?messages=${MESSAGE_PAGE_SIZE}&selected=${encodeURIComponent(selectedId ?? "")}`), "bots");
  dispatch({
    type: "hydrate",
    bots: answer.bots,
    sections: answer.sections ?? [],
    computerControl: answer.computerControl ?? {},
    botQueuedMessages: answer.botQueuedMessages,
    loadedThreads: answer.loadedThreads,
    preserveNavigation: true,
    navigationSince: transcriptGeneration,
    taskIdsAtStart,
  });
}
