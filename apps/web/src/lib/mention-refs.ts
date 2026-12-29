import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useReferenceFiles } from "@/state/server-data/reference-files";
import { useOptionalStore, type Message } from "@/state/store";
import type { ThreadRefCandidate } from "./thread-refs";
import { refPicksFor } from "./mention-picks";
import { fileRefLabel, messageRefKey, type MessageRef, type ReferenceFile } from "../../../../packages/shared/references";

export type RefSection = "made" | "chats" | "files";

export interface RefChoice {
  value: MessageRef;
  section: RefSection;
  detail?: string;
}

const MADE_SHOWN = 4;
const CHATS_SHOWN = 3;
const FILES_SHOWN = 4;

const matches = (label: string, query: string) => !query || label.toLowerCase().includes(query);
const holdsEveryWord = (name: string, query: string) => query.split(/\s+/).every((word) => name.toLowerCase().includes(word));

export function madeInChat(messages: readonly Pick<Message, "document">[]): RefChoice[] {
  const seen = new Set<string>();
  const made: RefChoice[] = [];
  for (const message of [...messages].reverse()) {
    if (!message.document) continue;
    const value: MessageRef = { kind: "document", id: message.document.id, botId: message.document.botId, label: message.document.title };
    if (seen.has(messageRefKey(value)) || !value.label.trim()) continue;
    seen.add(messageRefKey(value));
    made.push({ value, section: "made" });
  }
  return made;
}

export function queryAfterTag(query: string, names: readonly string[]): boolean {
  const lower = query.toLowerCase();
  return names.some((name) => name && lower.startsWith(`${name.toLowerCase()} `));
}

export function refChoices({ query, made, threads, threadId, files }: {
  query: string;
  made: readonly RefChoice[];
  threads: readonly ThreadRefCandidate[];
  threadId: string;
  files: readonly ReferenceFile[];
}): RefChoice[] {
  const wanted = query.trim().toLowerCase();
  const chats = threads
    .filter((thread) => thread.threadId !== threadId && thread.title.trim() && thread.title.trim() !== "New thread" && !/^\d+$/.test(thread.title.trim()) && matches(thread.title, wanted))
    .sort((a, b) => (b.activeAt ?? 0) - (a.activeAt ?? 0))
    .slice(0, CHATS_SHOWN)
    .map((thread): RefChoice => ({ value: { kind: "thread", threadId: thread.threadId, label: thread.title.trim() }, section: "chats", detail: thread.botName }));
  return [
    ...made.filter((choice) => matches(choice.value.label, wanted)).slice(0, MADE_SHOWN),
    ...chats,
    ...files.filter((file) => holdsEveryWord(file.name, wanted)).slice(0, FILES_SHOWN).map((file): RefChoice => ({ value: { kind: "file", path: file.path, label: file.name || fileRefLabel(file.path) }, section: "files", detail: file.folder })),
  ];
}

type Request = { threadId: string; ref: MessageRef; at: number };
let request: Request | null = null;
const listeners = new Set<() => void>();

export function mentionInComposer(threadId: string, ref: MessageRef): void {
  request = { threadId, ref, at: Date.now() };
  for (const listener of listeners) listener();
}

export function useMentionRequest(threadId: string): Request | null {
  const current = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => request, () => null);
  return current?.threadId === threadId ? current : null;
}

export function useRefMentions({ draftId, threadId, folder, query, messages, names, threads }: {
  draftId: string;
  threadId: string;
  folder: string | undefined;
  query: string | null;
  messages: readonly Pick<Message, "document">[] | undefined;
  names: readonly string[];
  threads: readonly ThreadRefCandidate[];
}) {
  const offered = useRefsOffered();
  const picks = refPicksFor(draftId);
  const labels = picks.labels();
  const made = useMemo(() => madeInChat(messages ?? []), [messages]);
  const searching = offered.refs && query !== null && !queryAfterTag(query, [...names, ...labels, ...made.map((one) => one.value.label)]) ? query : null;
  const { files, failed, askAgain } = useReferenceFiles(threadId, offered.files ? searching : null, folder);
  const choices = useMemo(() => searching === null ? [] : refChoices({ query: searching, made, threads, threadId, files })
    .map((ref) => ({ id: `ref:${messageRefKey(ref.value)}`, name: ref.value.label, ref })), [searching, made, threads, threadId, files]);
  const gate = useRef<EnterGate>({ moved: false, rowsWhenTyped: false });
  const enterGate = useMemo(() => ({
    typed: (rowsShown: boolean) => { gate.current = { moved: false, rowsWhenTyped: rowsShown }; },
    moved: () => { gate.current = { ...gate.current, moved: true }; },
    takes: (choice: { ref?: RefChoice } | undefined) => enterTakesRow(choice, gate.current),
  }), []);
  return { picks, labels, choices, enterGate, filesFailed: failed, askForFiles: askAgain };
}

type EnterGate = { moved: boolean; rowsWhenTyped: boolean };

export function enterTakesRow(choice: { ref?: RefChoice } | undefined, gate: EnterGate): boolean {
  return choice?.ref?.section !== "files" || gate.moved || gate.rowsWhenTyped;
}

export function useRefsOffered(): { refs: boolean; files: boolean } {
  const references = useOptionalStore()?.state.config?.references;
  return { refs: Boolean(references), files: references?.files === true };
}

export function useCardMention(threadId: string, insert: (ref: MessageRef) => void): void {
  const request = useMentionRequest(threadId);
  const handled = useRef(request?.at);
  useEffect(() => {
    if (!request || handled.current === request.at) return;
    handled.current = request.at;
    insert(request.ref);
  }, [request?.at]);
}
