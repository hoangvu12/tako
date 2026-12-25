import { asleepAnswer, wakingAnswer } from "@/lib/cloud-power";

type Listener = (at: number) => void;
const listeners = new Set<Listener>();
let answeredAt: number | null = null;

/** An answer from the place itself: anything under 500, and not the edge saying a cloud sleeps or is waking. */
export function placeAnswered(response: Pick<Response, "status" | "headers">): boolean {
  return response.status > 0 && response.status < 500 && !asleepAnswer(response) && !wakingAnswer(response);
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
