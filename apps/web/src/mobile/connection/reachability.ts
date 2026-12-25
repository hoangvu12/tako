type Listener = (at: number) => void;
const listeners = new Set<Listener>();
let answeredAt: number | null = null;

export function placeAnswered(response: Pick<Response, "status">): boolean {
  return response.status > 0 && response.status < 500;
}

const STEP_MS = 1_000;

export function noteWorkspaceAnswer(at = Date.now()): void {
  if (answeredAt !== null && at >= answeredAt && at - answeredAt < STEP_MS) return;
  answeredAt = at;
  for (const listener of listeners) listener(at);
}

export function workspaceAnsweredAt(): number | null {
  return answeredAt;
}

export function onWorkspaceAnswer(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function forgetWorkspaceAnswers(): void {
  answeredAt = null;
}
