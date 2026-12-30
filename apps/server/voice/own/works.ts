import { randomUUID } from "node:crypto";
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { COPYING_MODEL_IDS, type CopyingModelId, type Missing, type ModelForWork, type OwnVoice, type OwnVoiceWork, type Part, type WorkState } from "../../../../packages/shared/own-voices.ts";
import type { Hears } from "../../../../packages/shared/voice-presets.ts";
import { DICTATION_SERVICE_IDS } from "../../../../packages/shared/voice-services.ts";
import { readSavedStateOrEmpty, renameWithRetry, writeFileAtomic } from "../../atomic.ts";
import { BEST_COPY_FINDER, LOCAL_MODELS, NEUTTS_VOICE_MAKER, VOICE_COPYING, type LocalShelf } from "../../local-voice/shelf.ts";
import { isDiskFull } from "../../sqlite-rollback.ts";
import { SpeakerAgreed } from "./agreed.ts";
import type { AskedByBots, BotInChat } from "./asked-by-bots.ts";
import type { MadeCopy } from "./best-copy.ts";
import { LEAST_SPEECH_SECONDS } from "./best-parts.ts";
import type { DictationForCopying } from "./dictation.ts";
import { openRecording, partOf, RecordingRefused } from "./recording.ts";
import { partSchema } from "./part.ts";
import { canCopy, needsWords, recordingSchema, type OwnVoiceFiles, type SavedVoice, type TakeToCopy } from "./voices.ts";
import { untilStopped } from "../speaking/until-stopped.ts";
import { writeDown, type WritesDown } from "./write-down.ts";

const SAVED = "work.json", SOURCE = "source", PLAIN = "plain.wav", ID = /^work-[\w-]{1,60}$/;
const HOUR_MS = 3_600_000, KEPT_UNUSED_MS = 24 * HOUR_MS, TELLS_EVERY_MS = 500, LONGEST_READ_PART_SECONDS = 20, UNKNOWN_LANGUAGE = "en";
const STEPS_DONE = { "writing-down": [0.1, 0.2], making: [0.2, 0.6], comparing: [0.6, 0.9] } as const;

const hearsSchema = z.strictObject({ from: z.enum(DICTATION_SERVICE_IDS), model: z.string().optional() });
const savedSchema = z.strictObject({
  id: z.string().regex(ID),
  name: z.string(),
  model: z.enum(COPYING_MODEL_IDS),
  at: z.enum(["waiting-for-recording", "opening", "refused", "waiting-for-yes", "making", "asks-dictation", "ready", "failed"]),
  refused: z.strictObject({ why: z.enum(["cannot-open", "no-sound", "too-long", "too-little-speech"]), seconds: z.number() }).optional(),
  failed: z.enum(["model", "dictation", "offline", "no-space", "recording-gone"]).optional(),
  recording: recordingSchema.nullable(),
  sentence: z.string().nullable(),
  language: z.string(),
  parts: z.array(partSchema),
  part: partSchema.nullable(),
  isPartPicked: z.boolean(),
  words: z.string().nullable(),
  agreedAt: z.number().nullable(),
  callsFollow: z.boolean(),
  keepRecording: z.boolean(),
  dictation: hearsSchema.nullable(),
  voiceId: z.string().nullable(),
  askedBy: z.strictObject({ botId: z.string(), threadId: z.string(), messageId: z.string().optional() }).nullable(),
  forBot: z.strictObject({ botId: z.string(), name: z.string() }).nullable(),
  newsOwedSince: z.number().nullable(),
  openedAgain: z.literal(true).optional(),
});
export type SavedWork = z.infer<typeof savedSchema>;
const NOTHING_YET = {
  at: "opening", recording: null, sentence: null, language: UNKNOWN_LANGUAGE, parts: [], part: null, isPartPicked: false, words: null, agreedAt: null, callsFollow: false, keepRecording: true, dictation: null, voiceId: null,
  askedBy: null, forBot: null, newsOwedSince: null,
} as const satisfies Partial<SavedWork>;
type Progress = Extract<WorkState, { phase: "downloading" | "working" }>;

export interface Read { sentence: string; language: string }
export interface Yes { name: string; model: CopyingModelId; keepRecording: boolean; dictation?: Hears }

export interface AskedFor {
  by: BotInChat;
  forBot: { botId: string; name: string };
  name?: string;
  sound?: { path: string; name: string };
  inPlaceOf?: string;
  read: Read;
  modelFor(language: string): CopyingModelId;
}

export class WorkRefused extends Error {
  readonly status: 404 | 409;
  constructor(status: 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export interface WorksParts {
  dir: string;
  voices: OwnVoiceFiles;
  shelf: Pick<LocalShelf, "file" | "bytesLeft" | "download" | "cancel" | "list" | "runsHere" | "isReady">;
  copy(model: CopyingModelId, fields: readonly string[], signal: AbortSignal): Promise<void>;
  bestFirst(model: CopyingModelId, copies: readonly MadeCopy[], hears: (copy: number) => void, signal: AbortSignal): Promise<readonly number[]>;
  dictation: DictationForCopying;
  calls: { speakWithInstead(): string | undefined; canSpeakWith(voice: SavedVoice): boolean; hearingToDownload(): string | undefined; speakWith(model: CopyingModelId): Promise<void> };
  onTheWire(voice: SavedVoice): OwnVoice;
  bots: AskedByBots;
  changed(): void;
  log(line: string): void;
}

const overlaps = (one: Part, two: Part): boolean => one.from < two.to && two.from < one.to;
const partsAfter = (parts: readonly Part[], now: Part): Part[] => {
  const at = parts.findIndex((one) => overlaps(one, now));
  return [...parts.slice(at + 1), ...parts.slice(0, at + 1)].filter((one) => !overlaps(one, now));
};
const same = (one: Part, two: Part): boolean => one.from === two.from && one.to === two.to;
const nameFrom = (file: string, isRead: boolean): string => (isRead ? file : path.parse(path.basename(file)).name).slice(0, 60);
const NOT_USABLE = {
  "cannot-open": "There is no sound in that file that Tako can open.",
  "no-sound": "That file has no sound in it.",
  "too-long": "That recording is longer than 20 minutes: ask for a shorter one.",
} as const;
function whyNotUsable({ refused, failed }: SavedWork): string {
  if (refused?.why === "too-little-speech") return `Only ${refused.seconds} seconds of speech are in that recording, and a voice needs ${LEAST_SPEECH_SECONDS}. Ask for a longer one, or leave the file out so that the person can record one on the card.`;
  if (refused) return NOT_USABLE[refused.why];
  return failed === "offline" ? "The part of Tako that opens recordings could not be downloaded: this computer is offline." : "Tako could not open that recording.";
}
const REMOVED_WHOLE = { recursive: true, force: true, maxRetries: 5 } as const;

export function createOwnVoiceWorks({ dir, voices, shelf, copy, bestFirst, dictation, calls, onTheWire, bots, changed, log }: WorksParts) {
  const waitingFor = new Map<string, number>(), telling = new Set<string>();
  const works = new Map<string, SavedWork>(), running = new Map<string, { stop: AbortController; progress?: Progress; done: Promise<void> }>();
  const place = (id: string, file: string) => path.join(dir, id, file);
  const nameOf = (model: CopyingModelId): string => LOCAL_MODELS.find(({ id }) => id === model)!.name;

  const save = (id: string, change: Partial<SavedWork>): SavedWork => {
    const work = { ...works.get(id)!, ...change };
    works.set(id, work);
    writeFileAtomic(place(id, SAVED), JSON.stringify(work));
    bots.follow(work);
    changed();
    return work;
  };
  const owesNews = (work: SavedWork | undefined): work is SavedWork => work !== undefined && work.newsOwedSince !== null && (work.at === "ready" || work.at === "failed");
  async function tell(id: string): Promise<void> {
    const work = works.get(id), chat = work?.askedBy, waiting = `${id} ${chat?.threadId}`;
    if (!owesNews(work) || !chat || telling.has(waiting)) return;
    telling.add(waiting);
    let told: number | null = null;
    try {
      await bots.wake(chat, () => {
        const now = works.get(id);
        if (!owesNews(now) || now.askedBy?.threadId !== chat.threadId) return undefined;
        told = now.newsOwedSince;
        return bots.newsOf(now);
      });
    } catch (error) {
      log(`a bot could not be told about a voice yet: ${String(error)}`);
      return;
    } finally {
      telling.delete(waiting);
    }
    if (told === null) return;
    if (works.get(id)?.newsOwedSince === told) save(id, { newsOwedSince: null });
    else void tell(id);
  }
  const nowMaking = ({ askedBy }: Pick<SavedWork, "askedBy">) => ({ at: "making", failed: undefined, newsOwedSince: askedBy && Date.now() }) as const;
  const found = (id: string): SavedWork => {
    const work = works.get(id);
    if (!work) throw new WorkRefused(404, "There is no such recording.");
    return work;
  };

  const isMadeByNoOther = ({ id, voiceId }: SavedWork): void => {
    if (voiceId && [...works.values()].some((other) => other.id !== id && other.voiceId === voiceId && other.at === "making")) throw new WorkRefused(409, "This voice is still being made.");
  };

  const isOpen = ({ id, at }: SavedWork): void => {
    if (at === "opening" || !existsSync(place(id, PLAIN))) throw new WorkRefused(409, "The recording isn't open yet.");
  };

  const wordsKnown = ({ at, sentence, words, part }: SavedWork): boolean => words !== null || (sentence !== null && (part !== null || at === "waiting-for-recording"));
  const comparesParts = ({ parts, isPartPicked }: SavedWork): boolean => !isPartPicked && parts.length > 1 && shelf.runsHere(BEST_COPY_FINDER.id);
  const hearsFor = (work: SavedWork): Hears | null => work.dictation ?? dictation.inUse();

  function missingFor(work: SavedWork, model: CopyingModelId): { missing: Missing; downloads: string[] } {
    const hears = needsWords(model) && !wordsKnown(work) ? hearsFor(work) : null, writes = hears && dictation.download(hears, work.language);
    const hearsCalls = work.callsFollow || work.agreedAt === null ? calls.hearingToDownload() : undefined;
    const wanted = [
      { what: "model" as const, id: model }, ...(model === "neutts" ? [{ what: "voice-maker" as const, id: NEUTTS_VOICE_MAKER.id }] : []),
      { what: "voice-copying" as const, id: VOICE_COPYING.id }, ...(comparesParts(work) ? [{ what: "best-copy-finder" as const, id: BEST_COPY_FINDER.id }] : []), ...(writes ? [{ what: "dictation" as const, id: writes }] : []),
      ...(hearsCalls && hearsCalls !== writes ? [{ what: "hearing-on-calls" as const, id: hearsCalls }] : []),
    ];
    const parts = wanted.map(({ what, id }) => ({ what, name: LOCAL_MODELS.find((one) => one.id === id)!.name, bytes: shelf.bytesLeft([id]) })).filter(({ bytes }) => bytes > 0);
    const downloads = wanted.map(({ id }) => id);
    return { missing: { bytes: shelf.bytesLeft(downloads), parts }, downloads };
  }

  function modelsFor(work: SavedWork): ModelForWork[] {
    const insteadOf = calls.speakWithInstead();
    return COPYING_MODEL_IDS.filter((id) => shelf.runsHere(id)).map((id) => ({
      id, name: nameOf(id), missing: missingFor(work, id).missing,
      dictation: needsWords(id) && !wordsKnown(work) ? dictation.describe(hearsFor(work), work.language) : { state: "not-needed" },
      ...(insteadOf ? { insteadOf } : {}), ...(canCopy(id, work.language) ? {} : { cannotCopyTheLanguage: work.language }),
    }));
  }

  function stateOf(work: SavedWork): WorkState {
    if (work.at === "waiting-for-recording") return { phase: work.at, sentence: work.sentence!, language: work.language };
    if (work.at === "opening" || work.at === "waiting-for-yes") return { phase: work.at };
    if (work.at === "refused") {
      const { why, seconds } = work.refused!;
      return why === "too-little-speech" ? { phase: "refused", why, seconds, needs: LEAST_SPEECH_SECONDS } : { phase: "refused", why };
    }
    if (work.at === "failed") return work.failed === "dictation" ? { phase: "failed", why: "dictation", offers: dictation.offers(work.language) } : { phase: "failed", why: work.failed! };
    if (work.at === "making") return running.get(work.id)?.progress ?? { phase: "working", step: "finding-the-best-part", done: 0 };
    if (work.at === "asks-dictation") {
      const hears = hearsFor(work);
      return { phase: "asks-dictation", language: work.language, now: hears ? dictation.name(hears) : "", offers: dictation.offers(work.language) };
    }
    const voice = voices.get(work.voiceId!);
    if (!voice) return { phase: "failed", why: "recording-gone" };
    return { phase: "ready", voice: onTheWire(voice), part: voice.part, words: needsWords(work.model) ? voice.words : null, otherParts: voice.otherParts };
  }

  const wired = (work: SavedWork): OwnVoiceWork => ({
    id: work.id, recording: work.recording, name: work.name, model: work.model, models: modelsFor(work),
    askedBy: work.askedBy && { botId: work.askedBy.botId, threadId: work.askedBy.threadId }, forBot: work.forBot, ...(work.openedAgain ? { openedAgain: true } : {}), state: stateOf(work),
  });

  function whyFailed(error: unknown, downloads: readonly string[]): NonNullable<SavedWork["failed"]> {
    if (isDiskFull(error)) return "no-space";
    return shelf.list().some(({ id, state }) => downloads.includes(id) && id !== BEST_COPY_FINDER.id && state.phase === "failed" && state.offline) ? "offline" : "model";
  }

  function start(id: string, run: (signal: AbortSignal, tell: (progress: Progress) => void) => Promise<void>): void {
    const stop = new AbortController(), entry: { stop: AbortController; progress?: Progress; done: Promise<void> } = { stop, done: Promise.resolve() };
    running.set(id, entry);
    entry.done = run(stop.signal, (progress) => { entry.progress = progress; changed(); }).catch((error: unknown) => {
      if (stop.signal.aborted) return;
      log(`a voice could not be made: ${String(error)}`);
      save(id, { at: "failed", failed: whyFailed(error, missingFor(found(id), found(id).model).downloads) });
    }).finally(() => {
      if (running.get(id) === entry) running.delete(id);
      if (!stop.signal.aborted) void tell(id);
    });
  }

  async function stopped(id: string): Promise<void> {
    const entry = running.get(id);
    entry?.stop.abort();
    await entry?.done;
  }

  async function downloaded(downloads: readonly string[], signal: AbortSignal, tell?: (progress: Progress) => void): Promise<void> {
    const wanted = shelf.list().filter(({ id, state }) => downloads.includes(id) && state.phase !== "ready");
    if (!wanted.length) return;
    const bytes = shelf.bytesLeft(downloads);
    const begunByWorks = wanted.filter(({ id, state }) => waitingFor.has(id) || state.phase !== "downloading").map(({ id }) => id);
    for (const id of begunByWorks) waitingFor.set(id, (waitingFor.get(id) ?? 0) + 1);
    const report = () => tell?.({ phase: "downloading", received: bytes - shelf.bytesLeft(downloads), bytes });
    const every = setInterval(report, TELLS_EVERY_MS);
    report();
    try {
      const ends = await untilStopped(Promise.allSettled(wanted.map(({ id }) => shelf.download(id))), signal), failed = ends.find((end, at) => end.status === "rejected" && wanted[at]!.id !== BEST_COPY_FINDER.id);
      if (failed?.status === "rejected") throw failed.reason;
    } finally {
      clearInterval(every);
      for (const id of begunByWorks) waitingFor.set(id, waitingFor.get(id)! - 1);
      const waitedForByNobody = begunByWorks.filter((id) => waitingFor.get(id) === 0);
      for (const id of waitedForByNobody) waitingFor.delete(id);
      if (signal.aborted) await Promise.all(waitedForByNobody.map((id) => shelf.cancel(id)));
    }
  }

  const open = (id: string) => start(id, async (signal) => {
    const work = found(id), file = place(id, SOURCE), plain = place(id, PLAIN);
    if (!existsSync(file)) return void save(id, { at: "failed", failed: "recording-gone" });
    await downloaded([VOICE_COPYING.id], signal);
    try {
      const { parts, mostSpeech, language, ...heard } = await openRecording(shelf, { file, plain }, signal), recording = { ...work.recording!, ...heard, bars: [...heard.bars] };
      signal.throwIfAborted();
      rmSync(file, { force: true });
      if (!parts.length) return void save(id, { at: "refused", refused: { why: "too-little-speech", seconds: Math.round(mostSpeech * 10) / 10 }, recording });
      const whole = { from: 0, to: heard.seconds }, isReadWhole = work.sentence !== null && heard.seconds <= LONGEST_READ_PART_SECONDS;
      save(id, {
        at: "waiting-for-yes", recording, parts: isReadWhole ? [whole] : [...parts], part: isReadWhole ? whole : parts[0]!,
        sentence: isReadWhole ? work.sentence : null, language: work.sentence === null ? language ?? UNKNOWN_LANGUAGE : work.language,
      });
    } catch (error) {
      if (!(error instanceof RecordingRefused)) throw error;
      rmSync(file, { force: true });
      save(id, { at: "refused", refused: { why: error.why, seconds: 0 } });
    }
  });

  const wordsHeard = async (id: string, part: Part, writesDown: WritesDown, signal: AbortSignal): Promise<string | undefined> =>
    writeDown(await partOf(place(id, PLAIN), part), writesDown, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      log(`the words of a recording could not be written down: ${String(error)}`);
      return undefined;
    });

  const make = (id: string) => start(id, async (signal, tell) => {
    if (!existsSync(place(id, PLAIN))) return void save(id, { at: "failed", failed: "recording-gone" });
    const work = found(id), { model, language, recording } = work, part = work.part!, agreed = SpeakerAgreed.savedFromPress({ agreedAt: work.agreedAt! });
    const working = (step: keyof typeof STEPS_DONE, at: number, of: number) => {
      const [before, after] = STEPS_DONE[step];
      tell({ phase: "working", step, done: before + (after - before) * (at + 1) / of });
    };
    const hears = needsWords(model) && !wordsKnown(work) ? hearsFor(work) : undefined;
    if (hears === null || (hears && !dictation.knows(hears, language))) return void save(id, { at: "asks-dictation" });
    await downloaded(missingFor(work, model).downloads, signal, tell);
    const tried = comparesParts(work) && shelf.isReady(BEST_COPY_FINDER.id) ? work.parts : [part], takes: TakeToCopy[] = [];
    for (const [at, one] of tried.entries()) {
      if (hears) working("writing-down", at, tried.length);
      const words = hears ? await wordsHeard(id, one, dictation.writesDown(hears, language), signal) : work.words ?? work.sentence;
      if (words === undefined) break;
      if (words !== "") takes.push({ part: one, words });
    }
    if (!takes.length) return void save(id, { at: "failed", failed: "dictation" });
    working("making", 0, takes.length);
    const otherParts = partsAfter(work.parts, part).filter((one) => !takes.some((take) => same(take.part, one))), before = work.voiceId ? voices.get(work.voiceId) : undefined;
    const voice = await voices.make(agreed, { name: before?.name ?? work.name, madeWith: model, language, otherParts, recording: work.keepRecording ? recording : null }, takes, {
      plain: place(id, PLAIN), signal,
      copy(fields, at) {
        working("making", at, takes.length);
        return copy(model, fields, signal);
      },
      bestFirst: (copies) => bestFirst(model, copies, (at) => working("comparing", at, copies.length), signal),
      ...(before ? { inPlaceOf: before.id } : {}),
    });
    save(id, { at: "ready", voiceId: voice.id, part: voice.part, parts: takes.length > 1 ? [voice.part, ...voice.otherParts] : work.parts, words: voice.words, callsFollow: false });
    if (work.callsFollow && !calls.canSpeakWith(voice)) await calls.speakWith(model).catch((error: unknown) => log(`calls could not change to the model that made the voice: ${String(error)}`));
  });

  async function receive(sound: Readable, id: string): Promise<void> {
    const coming = place(id, `${SOURCE}.${randomUUID()}`);
    mkdirSync(path.join(dir, id), { recursive: true });
    try {
      await pipeline(sound, createWriteStream(coming));
      if (works.get(id)?.at === "making") throw new WorkRefused(409, "This voice is still being made.");
      await stopped(id);
      rmSync(place(id, PLAIN), { force: true });
      renameWithRetry(coming, place(id, SOURCE));
    } catch (error) {
      rmSync(works.has(id) ? coming : path.join(dir, id), REMOVED_WHOLE);
      throw error;
    }
  }

  const received = ({ id, model, voiceId, ...asked }: Pick<SavedWork, "id" | "model" | "voiceId"> & Partial<Pick<SavedWork, "askedBy" | "forBot" | "name" | "recording">>, name: string, read: Read | undefined): OwnVoiceWork => {
    const isRead = read !== undefined, before = asked.recording, isNamedByBot = asked.askedBy && !(before && asked.name === nameFrom(before.name, before.read));
    works.set(id, {
      ...NOTHING_YET, parts: [], id, model, voiceId, askedBy: asked.askedBy ?? null, forBot: asked.forBot ?? null, name: (voiceId && voices.get(voiceId)?.name) || (isNamedByBot && asked.name) || nameFrom(name, isRead), recording: { name, seconds: 0, bars: [], read: isRead, noisy: false },
      sentence: read?.sentence ?? null, language: read?.language ?? UNKNOWN_LANGUAGE,
    });
    save(id, {});
    open(id);
    return wired(found(id));
  };

  async function remove(id: string): Promise<void> {
    found(id);
    await stopped(id);
    bots.cancelled(found(id));
    works.delete(id);
    rmSync(path.join(dir, id), REMOVED_WHOLE);
    changed();
  }

  const waitsForNobody = ({ id, at, agreedAt, askedBy }: SavedWork): boolean => {
    if (askedBy && !bots.hasChat(askedBy.threadId)) return true;
    return (at === "ready" || (agreedAt === null && !askedBy)) && Date.now() - (statSync(place(id, SAVED), { throwIfNoEntry: false })?.mtimeMs ?? 0) > KEPT_UNUSED_MS;
  };
  function lookAfterOldOnes(): void {
    for (const id of works.keys()) void tell(id);
    for (const { id } of [...works.values()].filter(waitsForNobody)) void remove(id).catch((error: unknown) => log(`an old recording could not be removed: ${String(error)}`));
  }

  return {
    list: (): OwnVoiceWork[] => [...works.values()].map(wired),
    get: (id: string): OwnVoiceWork => wired(found(id)),

    async add(sound: Readable, { name, model, read }: { name: string; model: CopyingModelId; read?: Read }): Promise<OwnVoiceWork> {
      const id = `work-${randomUUID()}`;
      await receive(sound, id);
      return received({ id, model, voiceId: null }, name, read);
    },

    async ask({ by, forBot, name, sound, inPlaceOf, read, modelFor }: AskedFor): Promise<OwnVoiceWork> {
      const id = `work-${randomUUID()}`;
      if (sound) {
        await receive(createReadStream(sound.path), id);
        received({ id, model: "pokka-mini", voiceId: null }, sound.name, undefined);
        await running.get(id)?.done;
        if (found(id).at !== "waiting-for-yes") {
          const why = whyNotUsable(found(id));
          await remove(id);
          throw new WorkRefused(409, why);
        }
      } else {
        const model = modelFor(read.language);
        mkdirSync(path.join(dir, id), { recursive: true });
        works.set(id, { ...NOTHING_YET, parts: [], at: "waiting-for-recording", id, name: "", model, voiceId: inPlaceOf ?? null, sentence: read.sentence, language: read.language });
      }
      try {
        const model = modelFor(found(id).language);
        save(id, { model, forBot, ...(name ? { name } : {}) });
        return wired(save(id, { askedBy: { ...by, messageId: bots.ask(by, id) } }));
      } catch (error) {
        await remove(id);
        throw error;
      }
    },

    async recordAgain(id: string, sound: Readable, { name, read }: { name: string; read?: Read }): Promise<OwnVoiceWork> {
      found(id);
      await receive(sound, id);
      return received(found(id), name, read);
    },

    make(id: string, agreed: SpeakerAgreed, { name, model, keepRecording, dictation: hears }: Yes): OwnVoiceWork {
      if (found(id).at !== "waiting-for-yes") throw new WorkRefused(409, "This recording isn't waiting for a yes.");
      if (!shelf.runsHere(model)) throw new WorkRefused(409, "That model can't run on this computer.");
      if (!canCopy(model, found(id).language)) throw new WorkRefused(409, "That model can't copy a voice in the language of the recording.");
      isMadeByNoOther(found(id));
      const { voiceId } = found(id);
      if (voiceId) voices.rename(voiceId, name);
      save(id, { name, model, keepRecording, agreedAt: agreed.at, callsFollow: true, dictation: hears ?? null, ...nowMaking(found(id)) });
      make(id);
      return wired(found(id));
    },

    goOnWith(id: string, hears: Hears): OwnVoiceWork {
      const work = found(id);
      if (work.at !== "asks-dictation" && work.failed !== "dictation") throw new WorkRefused(409, "This recording isn't waiting for a dictation.");
      if (!dictation.knows(hears, work.language)) throw new WorkRefused(409, "That dictation doesn't know the language of the recording.");
      isMadeByNoOther(work);
      save(id, { dictation: hears, ...nowMaking(work), ...(work.at === "asks-dictation" ? { newsOwedSince: work.newsOwedSince } : {}) });
      make(id);
      return wired(found(id));
    },

    again(id: string, { part, words }: { part?: Part; words?: string }, by?: BotInChat): OwnVoiceWork {
      const work = found(id), askedBy = by && by.threadId !== work.askedBy?.threadId ? by : work.askedBy;
      if (work.at !== "ready" && work.at !== "failed") throw new WorkRefused(409, "This voice is still being made.");
      if (!work.agreedAt) {
        save(id, { at: "opening" });
        open(id);
        return wired(found(id));
      }
      isMadeByNoOther(work);
      const usual = work.at === "failed" || words ? work.part! : partsAfter(work.parts, work.part!)[0] ?? work.part!, next = part ?? usual;
      if (next.to > work.recording!.seconds + 0.1) throw new WorkRefused(409, "The recording is shorter than that.");
      save(id, { part: next, isPartPicked: work.isPartPicked || work.at === "ready" || part !== undefined || words !== undefined, words: words ?? (same(next, work.part!) ? work.words : null), ...(same(next, work.part!) ? {} : { sentence: null }), askedBy, ...nowMaking({ askedBy: by || work.at === "failed" ? askedBy : null }) });
      make(id);
      return wired(found(id));
    },

    ofVoice: (voiceId: string) => [...works.values()].filter((work) => work.voiceId === voiceId).map(({ id }) => id),

    openFor({ id: voiceId, agreedAt }: SavedVoice): string | undefined {
      const ofVoice = [...works.values()].filter((work) => work.voiceId === voiceId);
      return (ofVoice.find(({ at }) => at === "making") ?? ofVoice.find((work) => work.at === "ready" && work.agreedAt === agreedAt))?.id;
    },

    fromVoice(voice: SavedVoice): string {
      const id = `work-${randomUUID()}`;
      mkdirSync(path.join(dir, id), { recursive: true });
      copyFileSync(voices.recordingOf(voice.id), place(id, PLAIN));
      works.set(id, {
        ...NOTHING_YET, id, name: voice.name, model: voice.madeWith, at: "ready", recording: voice.recording, language: voice.language, parts: [voice.part, ...voice.otherParts], part: voice.part, isPartPicked: true,
        words: voice.words, agreedAt: voice.agreedAt, voiceId: voice.id, openedAgain: true,
      });
      save(id, {});
      return id;
    },

    async wordsIn(id: string, part: Part, signal: AbortSignal): Promise<string> {
      const work = found(id), hears = hearsFor(work);
      if (work.part && work.words !== null && same(part, work.part)) return work.words;
      isOpen(work);
      if (!hears || !dictation.knows(hears, work.language)) throw new WorkRefused(409, "No dictation that knows this language is picked.");
      const file = dictation.download(hears, work.language);
      await downloaded(file ? [file] : [], signal);
      return writeDown(await partOf(place(id, PLAIN), part), dictation.writesDown(hears, work.language), signal);
    },

    sound(id: string): string {
      isOpen(found(id));
      return place(id, PLAIN);
    },

    remove,

    start(keysRead: Promise<void>): void {
      setInterval(lookAfterOldOnes, HOUR_MS).unref();
      if (!existsSync(dir)) return;
      for (const id of readdirSync(dir)) try {
        const isWhole = existsSync(place(id, SAVED)), saved = isWhole ? readSavedStateOrEmpty<SavedWork | undefined>(place(id, SAVED), savedSchema, undefined) : undefined;
        if (saved?.agreedAt || saved?.askedBy) works.set(id, saved);
        else if (saved || !isWhole) rmSync(path.join(dir, id), REMOVED_WHOLE);
      } catch (error) {
        log(`a recording could not be read or removed: ${String(error)}`);
      }
      void keysRead.then(() => {
        for (const { id, at } of [...works.values()].filter((work) => !running.has(work.id))) {
          if (at === "making") make(id);
          else if (at === "opening") open(id);
          else void tell(id);
        }
      });
    },
  };
}

export type OwnVoiceWorks = ReturnType<typeof createOwnVoiceWorks>;
