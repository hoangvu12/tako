import { answerOf, ApiError, snapshotArrays } from "./api";
import { bootPath, chatSnapshotPath, takeBootReply } from "./boot-reads";
import { ROUTINE_RUNS_WINDOW_MS } from "./routine-runs";
import type { BootReply } from "../../../../packages/shared/boot";
import type { AppState } from "./store";

export type SyncPart = "peripherals" | "transcripts";
export type SyncState = "idle" | "syncing";

export function backgroundSyncing(state: Pick<AppState, "hydrated" | "sync" | "source">): boolean {
  return state.source === "saved" || (state.hydrated === true && Object.values(state.sync).includes("syncing"));
}

export function bootPart<T>(part: unknown): T {
  if (typeof part === "object" && part !== null && "refused" in part && typeof part.refused === "number") {
    const error = "error" in part && typeof part.error === "string" ? part.error : undefined;
    throw new ApiError(error ?? String(part.refused), part.refused, error ? { error } : undefined);
  }
  return part as T;
}

export async function readFirstChat<Chat extends { bots: unknown[] }>(selected: string, read: <T>(path: string) => Promise<T>):
  Promise<{ chat: Chat; boot?: { reply: BootReply; since: number } } | null> {
  const taken = takeBootReply(selected);
  const since = taken?.since ?? Date.now() - ROUTINE_RUNS_WINDOW_MS;
  try {
    const reply = await (taken ? taken.response.then((res) => answerOf<BootReply>(res)) : read<BootReply>(bootPath(selected, since)));
    return { chat: snapshotArrays(bootPart<Chat>(reply.chat), "bots"), boot: { reply, since } };
  } catch (error) {
    if (!(error instanceof ApiError && (error.status === 404 || error.status === 403))) return null;
    return read<Chat>(chatSnapshotPath(selected)).then((chat) => ({ chat: snapshotArrays(chat, "bots") }), () => null);
  }
}

export interface PeripheralSnapshotLoad<Key extends string = string> {
  key: Key;
  load: () => Promise<void>;
}

export function normalizeSnapshotFailure(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

export async function loadSnapshotBoundary<Key extends string>(
  loadChat: () => Promise<void>,
  peripherals: readonly PeripheralSnapshotLoad<Key>[],
  onPeripheralFailure: (part: PeripheralSnapshotLoad<Key>, error: Error) => void,
): Promise<boolean> {
  const chat = Promise.resolve().then(loadChat);
  for (const part of peripherals) {
    void Promise.resolve().then(part.load).catch((error) => onPeripheralFailure(part, normalizeSnapshotFailure(error)));
  }
  return chat.then(() => true, () => false);
}
