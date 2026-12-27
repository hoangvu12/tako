import { z } from "zod";

import type { LiveCallRecord, WireTask } from "../../../../packages/shared/wire.ts";
import { conversationsDb, recallTerms, type RecallRange } from "../../message-db.ts";
import { searchOwnMessages } from "../../own-message-search.ts";
import { localDay } from "../../local-time.ts";
import { parseSince, parseUntil } from "../../recent-work.ts";
import type { Message } from "../../store.ts";
import { readArguments, shortText } from "./arguments.ts";
import { HISTORY, type CallInProgress, type LookUp, type LookUpReaders, type PastLine, type PastLines } from "./contract.ts";
import { pathOf } from "./steps.ts";
import { clipAround, clipEnd, countWords, dateSaid, firstWordAt, spokenText } from "./text.ts";

const FOUND_AT_MOST = 6;
const PASSAGES_AT_MOST = 4;
const WORDS_CHARS = 240;
const PASSAGE_CHARS = 2_000;
const NEIGHBOUR_CHARS = 160;
const CANDIDATES = 60;
const LONGEST_ID = 400;

const NOTHING_FOUND = "Nothing that was found holds this. Say in one short sentence that you have no record of it, and do not delegate it now. When the user then asks you to find it out, that is a job.";

const given = z.object({
  words: shortText,
  within: z.enum(["chat", "past", "all"]).default("all"),
  open: z.string().max(LONGEST_ID).optional(),
  firstDay: shortText.optional(),
  lastDay: shortText.optional(),
}).strict();

interface Line {
  id: string;
  at: number;
  speaker: string;
  raw: string;
}

const wordsOf = ({ raw }: Line): string => spokenText(raw);

interface Talk {
  place: string;
  lines: Line[];
}

type RecordedCall = Pick<LiveCallRecord, "callId" | "startedAt" | "endedAt"> & { threadId: string };

function recordedCalls(threads: readonly WireTask[], { botId, callId }: CallInProgress, readers: LookUpReaders): RecordedCall[] {
  const rows = conversationsDb().prepare(`SELECT DISTINCT thread_id FROM messages WHERE kind = 'call' AND thread_id IN (${threads.map(() => "?").join(", ")})`)
    .all(...threads.map(({ threadId }) => threadId)) as Array<{ thread_id: string }>;
  const withCalls = new Set(rows.map((row) => row.thread_id));
  return threads.filter(({ threadId }) => withCalls.has(threadId)).flatMap((thread) =>
    pathOf(thread, readers).flatMap(({ call }) => call && call.botId === botId && call.callId !== callId ? [{ threadId: thread.threadId, callId: call.callId, startedAt: call.startedAt, endedAt: call.endedAt }] : []));
}

function speakerOf(message: Message): string {
  if (message.role === "bot") return message.from?.name ?? "you";
  return message.peerAsk?.name ?? "the user";
}

function talkOfChat(thread: WireTask, call: CallInProgress, readers: LookUpReaders): Talk {
  const lines = pathOf(thread, readers).flatMap((message): Line[] => {
    if (message.kind !== "text" || !message.text || message.forModel || message.routineStart || message.via === "call") return [];
    return [{ id: `${thread.threadId}/${message.id}`, at: message.at, speaker: speakerOf(message), raw: message.text }];
  });
  return { place: thread.threadId === call.threadId ? "this chat" : `the chat "${clipEnd(spokenText(thread.title), 80)}"`, lines };
}

function talkOfCall(recorded: RecordedCall, readers: LookUpReaders): Talk {
  const lines = readers.callWords.read(recorded).map((turn): Line => ({
    id: `${recorded.threadId}/${recorded.callId}/${turn.id}`, at: turn.at, speaker: turn.who === "bot" ? "you" : "the user", raw: turn.text,
  }));
  return { place: "an earlier call", lines };
}

function lineBeside({ lines }: Talk, index: number, step: 1 | -1): string | undefined {
  for (let at = index + step; lines[at]; at += step) {
    const words = wordsOf(lines[at]);
    if (words) return clipEnd(`${lines[at].speaker}: ${words}`, NEIGHBOUR_CHARS);
  }
  return undefined;
}

function pastLine(talk: Talk, index: number, terms: readonly string[], now: number, hasPassage: boolean): PastLine {
  const line = talk.lines[index]!, { id, at, speaker } = line, text = wordsOf(line);
  const previous = lineBeside(talk, index, -1), next = lineBeside(talk, index, 1);
  const matchAt = firstWordAt(text, terms);
  return {
    id, place: talk.place, date: dateSaid(at, now), speaker,
    words: clipAround(text, matchAt, WORDS_CHARS),
    ...(hasPassage && text.length > WORDS_CHARS ? { passage: clipAround(text, matchAt, PASSAGE_CHARS) } : {}),
    ...(previous ? { previous } : {}),
    ...(next ? { next } : {}),
  };
}

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;
const NAMED_DAY = /^(?:today|yesterday|\d{1,4}\s*[dwh])$/i;

const isDay = (text: string): boolean => NAMED_DAY.test(text) || (CALENDAR_DAY.test(text) && localDay(new Date(`${text}T00:00`).getTime()) === text);

function readDays(firstDay: string | undefined, lastDay: string | undefined, now: number): RecallRange | null {
  if (![firstDay, lastDay].every((day) => day === undefined || isDay(day))) return null;
  const since = firstDay === undefined ? undefined : parseSince(firstDay, now);
  const until = lastDay === undefined ? undefined : parseUntil(lastDay, now);
  if (since === null || until === null || (since !== undefined && until !== undefined && since > until)) return null;
  return { ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }) };
}

export const lookInHistory: LookUp<PastLines> = {
  ...HISTORY,
  async answer(args, call, readers) {
    const read = readArguments(given, args);
    if ("refused" in read) return read;
    const { words, within, open, firstDay, lastDay } = read.given;
    const now = readers.now(), terms = recallTerms(words);
    const threads = readers.visibleThreads(call);
    const range = readDays(firstDay, lastDay, now);
    if (!range) return { refused: "Nothing was looked up: the days could not be read, or the first is after the last. Write a day as YYYY-MM-DD, today, yesterday, or a span such as 3d." };
    const isInRange = ({ at }: Line) => at >= (range.since ?? -Infinity) && at <= (range.until ?? Infinity);
    const searched = threads.filter(({ threadId }) => within === "all" || (threadId === call.threadId) === (within === "chat"));
    const calls = within === "chat" ? [] : recordedCalls(threads, call, readers);

    if (open !== undefined) {
      const [threadId, callId] = open.split("/");
      const thread = searched.find((one) => one.threadId === threadId), recorded = calls.find((one) => one.threadId === threadId && one.callId === callId);
      const talk = recorded ? talkOfCall(recorded, readers) : thread && talkOfChat(thread, call, readers);
      const index = talk?.lines.findIndex((line) => line.id === open && isInRange(line)) ?? -1;
      if (!talk || index < 0) return { refused: "Nothing was opened: no line has that id in the place and days you asked for. Use an id exactly as you were given it, or search again without one." };
      return { found: [pastLine(talk, index, terms, now, true)], hasMore: false };
    }

    if (!terms.length) return { refused: "Nothing was looked up: the words say too little. Call it again with a name, a topic or another telling word." };
    const hits = new Set(searchOwnMessages(words, searched.map(({ threadId }) => threadId), CANDIDATES, range).map((hit) => `${hit.threadId}/${hit.messageId}`));
    const chatsHit = searched.filter(({ threadId }) => [...hits].some((id) => id.startsWith(`${threadId}/`)));
    const candidates = [
      ...chatsHit.map((thread) => talkOfChat(thread, call, readers)).flatMap((talk) => talk.lines.flatMap((line, index) => hits.has(line.id) ? [{ talk, index, line, matched: countWords(wordsOf(line), terms) }] : [])),
      ...calls.filter(({ startedAt, endedAt }) => endedAt >= (range.since ?? -Infinity) && startedAt <= (range.until ?? Infinity)).map((recorded) => talkOfCall(recorded, readers)).flatMap((talk) => talk.lines.flatMap((line, index) => isInRange(line) ? [{ talk, index, line, matched: countWords(line.raw, terms) }] : [])),
    ].filter(({ matched }) => matched >= Math.ceil(terms.length / 2))
      .sort((a, b) => b.matched - a.matched || b.line.at - a.line.at);

    if (!candidates.length) return { found: [], hasMore: false, advice: NOTHING_FOUND };
    return {
      found: candidates.slice(0, FOUND_AT_MOST).map(({ talk, index }, rank) => pastLine(talk, index, terms, now, rank < PASSAGES_AT_MOST)),
      hasMore: candidates.length > FOUND_AT_MOST,
    };
  },
};
