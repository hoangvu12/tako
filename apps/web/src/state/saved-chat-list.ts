import { storableMessage, type SavedStart } from "./transcript-cache";
import { inGroupChat } from "@/lib/bot-row";
import type { Action, AppState, Bot, Message } from "./store";

export type DataSource = "none" | "saved" | "fresh";

/** Every move `AppState.source` may make: saved data only before anything is shown, the server's snapshot from anywhere. */
export const SOURCE_MOVES = { none: ["saved", "fresh"], saved: ["fresh"], fresh: ["fresh"] } as const satisfies Record<DataSource, readonly DataSource[]>;

export function canMove(from: DataSource, to: DataSource): boolean {
  const allowed: readonly DataSource[] = SOURCE_MOVES[from];
  return allowed.includes(to);
}

export interface SavedChatList {
  bots: Bot[];
  sections: string[];
  savedAt: number;
}

const SAVED_PREVIEW_MESSAGES = 4;

function previewLines(owner: Pick<Bot, "threadId" | "tasks" | "messages" | "previewMessages">): Message[] {
  const rows = new Map((owner.previewMessages ?? []).map((message) => [message.id, message]));
  for (const message of inGroupChat(owner) ? [] : owner.messages.slice(-SAVED_PREVIEW_MESSAGES)) {
    if (!message.id.startsWith("optimistic-")) rows.set(message.id, message);
  }
  return [...rows.values()].sort((a, b) => a.at - b.at).slice(-SAVED_PREVIEW_MESSAGES).map(storableMessage);
}

export function rowPreviewFor(bot: Bot, threadId: string): Pick<Bot, "previewMessages"> {
  return { previewMessages: inGroupChat({ ...bot, threadId }) ? previewLines(bot) : bot.previewMessages };
}

export function savedChatListOf(state: Pick<AppState, "bots" | "sections">, savedAt: number): SavedChatList {
  const row = (owner: Bot) =>
    ({ ...owner, messages: [], transcriptLoaded: false, transcriptStale: undefined, previewMessages: previewLines(owner) });
  return {
    bots: state.bots.map((bot) => ({ ...row(bot), switchingTo: undefined, awaitingThreadSnapshot: undefined })),
    sections: state.sections ?? [],
    savedAt,
  };
}

export function isSavedChatList(value: unknown): value is SavedChatList {
  if (typeof value !== "object" || value === null) return false;
  const { bots, sections } = value as Partial<Record<keyof SavedChatList, unknown>>;
  return Array.isArray(bots) && Array.isArray(sections);
}

export function savedSelection(list: SavedChatList, lastOpen: string | null): string {
  const listed = lastOpen && list.bots.some((bot) => bot.id === lastOpen && !bot.hidden);
  return listed ? lastOpen : list.bots.find((bot) => !bot.hidden)?.id ?? "";
}

export function showSaved(state: AppState, { list, selectedId }: SavedStart): AppState {
  if (!canMove(state.source, "saved")) return state;
  return {
    ...state,
    bots: list.bots,
    sections: list.sections,
    selectedId: state.selectedId || selectedId,
    source: "saved",
  };
}

export function dataShown(state: Pick<AppState, "hydrated" | "source">): boolean {
  return state.hydrated === true || state.source === "saved";
}

export function withSavedStart(state: AppState, start: SavedStart | null | undefined, reduce: (state: AppState, action: Action) => AppState): AppState {
  if (!start) return state;
  const listed = reduce(state, { type: "savedChatList", start });
  return start.transcript ? reduce(listed, { type: "transcriptsCached", transcripts: [start.transcript] }) : listed;
}
