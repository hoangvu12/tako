type NewTask = { botId: string; projectId?: string; cwd?: string; onCreated?: () => void; onError?: (message: string) => void };

export function createNewTaskOnce() {
  const conversationsBeingMade = new Map<string, { projectId?: string; cwd?: string; outcome: Promise<string | null> }>();
  return (action: NewTask, again: () => void): ((failure: string | null) => void) | null => {
    const making = conversationsBeingMade.get(action.botId);
    if (making && making.projectId === action.projectId && making.cwd === action.cwd) {
      void making.outcome.then((failure) => failure === null ? action.onCreated?.() : action.onError?.(failure));
      return null;
    }
    if (making) {
      void making.outcome.then(() => again());
      return null;
    }
    let settle: (failure: string | null) => void = () => {};
    const outcome = new Promise<string | null>((resolve) => {
      settle = (failure) => { conversationsBeingMade.delete(action.botId); resolve(failure); };
    });
    conversationsBeingMade.set(action.botId, { projectId: action.projectId, cwd: action.cwd, outcome });
    return settle;
  };
}
