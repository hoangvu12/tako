import { randomUUID } from "node:crypto";
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { COPYING_MODEL_IDS, type CopyingModelId, type Missing, type ModelForWork, type OwnVoice, type OwnVoiceWork, type Part, type WorkState } from "../../../../packages/shared/own-voices.ts";
import type { Hears } from "../../../../packages/shared/voice-presets.ts";
import { DICTATION_SERVICE_IDS } from "../../../../packages/shared/voice-services.ts";
import { readSavedStateOrEmpty, renameWithRetry, writeFileAtomic } from "../../atomic.ts";
import { LOCAL_MODELS, NEUTTS_VOICE_MAKER, VOICE_COPYING, type LocalShelf } from "../../local-voice/shelf.ts";
import { isDiskFull } from "../../sqlite-rollback.ts";
import { SpeakerAgreed } from "./agreed.ts";
import { LEAST_SPEECH_SECONDS } from "./best-parts.ts";
import type { DictationForCopying } from "./dictation.ts";
import { openRecording, partOf, RecordingRefused } from "./recording.ts";
import { partSchema } from "./part.ts";
import { canCopy, needsWords, recordingSchema, type OwnVoiceFiles, type SavedVoice } from "./voices.ts";
import { untilStopped } from "../speaking/until-stopped.ts";
import { writeDown } from "./write-down.ts";

const SAVED = "work.json", SOURCE = "source", PLAIN = "plain.wav", ID = /^work-[\w-]{1,60}$/;
const HOUR_MS = 3_600_000, KEPT_WITHOUT_A_YES_MS = 24 * HOUR_MS, TELLS_EVERY_MS = 500, LONGEST_READ_PART_SECONDS = 20, UNKNOWN_LANGUAGE = "en";
const STEPS_DONE = { "finding-the-best-part": 0.1, "writing-down": 0.2, making: 0.6, comparing: 0.9 } as const;

const hearsSchema = z.strictObject({ from: z.enum(DICTATION_SERVICE_IDS), model: z.string().optional() });
const savedSchema = z.strictObject({
  id: z.string().regex(ID),
  name: z.string(),
  model: z.enum(COPYING_MODEL_IDS),
  at: z.enum(["opening", "refused", "waiting-for-yes", "making", "asks-dictation", "ready", "failed"]),
  refused: z.strictObject({ why: z.enum(["cannot-open", "no-sound", "too-long", "too-little-speech"]), seconds: z.number() }).optional(),
  failed: z.enum(["model", "dictation", "offline", "no-space", "recording-gone"]).optional(),
  recording: recordingSchema.nullable(),
  sentence: z.string().nullable(),
  language: z.string(),
  parts: z.array(partSchema),
  part: partSchema.nullable(),
  words: z.string().nullable(),
  agreedAt: z.number().nullable(),
  callsFollow: z.boolean(),
  keepRecording: z.boolean(),
  dictation: hearsSchema.nullable(),
  voiceId: z.string().nullable(),
});
export type SavedWork = z.infer<typeof savedSchema>;
const NOTHING_YET = {
  at: "opening", recording: null, sentence: null, language: UNKNOWN_LANGUAGE, parts: [], part: null, words: null, agreedAt: null, callsFollow: false, keepRecording: true, dictation: null, voiceId: null,
} as const satisfies Partial<SavedWork>;
type Progress = Extract<WorkState, { phase: "downloading" | "working" }>;

export interface Read { sentence: string; language: string }
export interface Yes { name: string; model: CopyingModelId; keepRecording: boolean; dictation?: Hears }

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
  shelf: Pick<LocalShelf, "file" | "bytesLeft" | "download" | "cancel" | "list" | "runsHere">;
  copy(model: CopyingModelId, fields: readonly string[], signal: AbortSignal): Promise<void>;
  dictation: DictationForCopying;
  calls: { speakWithInstead(): string | undefined; canSpeakWith(voice: SavedVoice): boolean; speakWith(model: CopyingModelId): Promise<void> };
  onTheWire(voice: SavedVoice): OwnVoice;
  changed(): void;
  log(line: string): void;
}

const overlaps = (one: Part, two: Part): boolean => one.from < two.to && two.from < one.to;
const partsAfter = (parts: readonly Part[], now: Part): Part[] => {
  const at = parts.findIndex((one) => overlaps(one, now));
  return [...parts.slice(at + 1), ...parts.slice(0, at + 1)].filter((one) => !overlaps(one, now));
};
const same = (one: Part, two: Part): boolean => one.from === two.from && one.to === two.to;
const nameFrom = (file: string, read: Read | undefined): string => (read ? file : path.parse(path.basename(file)).name).slice(0, 60);
const REMOVED_WHOLE = { recursive: true, force: true, maxRetries: 5 } as const;

export function createOwnVoiceWorks({ dir, voices, shelf, copy, dictation, calls, onTheWire, changed, log }: WorksParts) {
  const waitingFor = new Map<string, number>();
  const works = new Map<string, SavedWork>(), running = new Map<string, { stop: AbortController; progress?: Progress; done: Promise<void> }>();
  const place = (id: string, file: string) => path.join(dir, id, file);
  const nameOf = (model: CopyingModelId): string => LOCAL_MODELS.find(({ id }) => id === model)!.name;

  const save = (id: string, change: Partial<SavedWork>): SavedWork => {
    const work = { ...works.get(id)!, ...change };
    works.set(id, work);
    writeFileAtomic(place(id, SAVED), JSON.stringify(work));
    changed();
    return work;
  };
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

  const wordsKnown = ({ sentence, words, part }: SavedWork): boolean => words !== null || (sentence !== null && part !== null);
  const hearsFor = (work: SavedWork): Hears | null => work.dictation ?? dictation.inUse();

  function missingFor(work: SavedWork, model: CopyingModelId): { missing: Missing; downloads: string[] } {
    const hears = needsWords(model) && !wordsKnown(work) ? hearsFor(work) : null, writes = hears && dictation.download(hears, work.language);
    const wanted = [
      { what: "model" as const, id: model }, ...(model === "neutts" ? [{ what: "voice-maker" as const, id: NEUTTS_VOICE_MAKER.id }] : []),
      { what: "voice-copying" as const, id: VOICE_COPYING.id }, ...(writes ? [{ what: "dictation" as const, id: writes }] : []),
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

  const wired = (work: SavedWork): OwnVoiceWork =>
    ({ id: work.id, recording: work.recording, name: work.name, model: work.model, models: modelsFor(work), askedBy: null, forBot: null, state: stateOf(work) });

  function whyFailed(error: unknown, downloads: readonly string[]): NonNullable<SavedWork["failed"]> {
    if (isDiskFull(error)) return "no-space";
    return shelf.list().some(({ id, state }) => downloads.includes(id) && state.phase === "failed" && state.offline) ? "offline" : "model";
  }

  function start(id: string, run: (signal: AbortSignal, tell: (progress: Progress) => void) => Promise<void>): void {
    const stop = new AbortController(), entry: { stop: AbortController; progress?: Progress; done: Promise<void> } = { stop, done: Promise.resolve() };
    running.set(id, entry);
    entry.done = run(stop.signal, (progress) => { entry.progress = progress; changed(); }).catch((error: unknown) => {
      if (stop.signal.aborted) return;
      log(`a voice could not be made: ${String(error)}`);
      save(id, { at: "failed", failed: whyFailed(error, missingFor(found(id), found(id).model).downloads) });
    }).finally(() => { if (running.get(id) === entry) running.delete(id); });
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
      await untilStopped(Promise.all(wanted.map(({ id }) => shelf.download(id))), signal);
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

  const make = (id: string) => start(id, async (signal, tell) => {
    if (!existsSync(place(id, PLAIN))) return void save(id, { at: "failed", failed: "recording-gone" });
    const work = found(id), { model, language, recording } = work, part = work.part!, agreed = SpeakerAgreed.savedFromPress({ agreedAt: work.agreedAt! });
    const working = (step: keyof typeof STEPS_DONE) => tell({ phase: "working", step, done: STEPS_DONE[step] });
    const hears = needsWords(model) && !wordsKnown(work) ? hearsFor(work) : undefined;
    if (hears === null || (hears && !dictation.knows(hears, language))) return void save(id, { at: "asks-dictation" });
    await downloaded(missingFor(work, model).downloads, signal, tell);
    let words = work.words ?? work.sentence;
    if (hears) {
      working("writing-down");
      words = await writeDown(await partOf(place(id, PLAIN), part), dictation.writesDown(hears, language), signal).catch((error: unknown) => {
        signal.throwIfAborted();
        log(`the words of a recording could not be written down: ${String(error)}`);
        return "";
      });
      if (!words) return void save(id, { at: "failed", failed: "dictation" });
    }
    working("making");
    const otherParts = partsAfter(work.parts, part), before = work.voiceId ? voices.get(work.voiceId) : undefined;
    const voice = await voices.make(agreed, { name: before?.name ?? work.name, madeWith: model, language, part, otherParts, words, recording: work.keepRecording ? recording : null }, {
      plain: place(id, PLAIN), copy: (fields) => copy(model, fields, signal), signal, ...(before ? { inPlaceOf: before.id } : {}),
    });
    save(id, { at: "ready", voiceId: voice.id, words, callsFollow: false });
    if (work.callsFollow && !calls.canSpeakWith(voice)) await calls.speakWith(model).catch((error: unknown) => log(`calls could not change to the model that made the voice: ${String(error)}`));
  });

  async function receive(sound: Readable, id: string): Promise<void> {
    const coming = place(id, `${SOURCE}.${randomUUID()}`);
    mkdirSync(path.join(dir, id), { recursive: true });
    try {
      await pipeline(sound, createWriteStream(coming));
      await stopped(id);
      rmSync(place(id, PLAIN), { force: true });
      renameWithRetry(coming, place(id, SOURCE));
    } catch (error) {
      rmSync(works.has(id) ? coming : path.join(dir, id), REMOVED_WHOLE);
      throw error;
    }
  }

  const received = ({ id, model, voiceId }: Pick<SavedWork, "id" | "model" | "voiceId">, name: string, read: Read | undefined): OwnVoiceWork => {
    works.set(id, {
      ...NOTHING_YET, parts: [], id, model, voiceId, name: nameFrom(name, read), recording: { name, seconds: 0, bars: [], read: read !== undefined, noisy: false },
      sentence: read?.sentence ?? null, language: read?.language ?? UNKNOWN_LANGUAGE,
    });
    save(id, {});
    open(id);
    return wired(found(id));
  };

  async function remove(id: string): Promise<void> {
    found(id);
    await stopped(id);
    works.delete(id);
    rmSync(path.join(dir, id), REMOVED_WHOLE);
    changed();
  }

  function forgetWithoutAYes(): void {
    const old = [...works.values()].filter(({ id, agreedAt }) => agreedAt === null && Date.now() - (statSync(place(id, SAVED), { throwIfNoEntry: false })?.mtimeMs ?? 0) > KEPT_WITHOUT_A_YES_MS);
    for (const { id } of old) void remove(id).catch((error: unknown) => log(`an old recording could not be removed: ${String(error)}`));
  }

  return {
    list: (): OwnVoiceWork[] => [...works.values()].map(wired),
    get: (id: string): OwnVoiceWork => wired(found(id)),

    async add(sound: Readable, { name, model, read }: { name: string; model: CopyingModelId; read?: Read }): Promise<OwnVoiceWork> {
      const id = `work-${randomUUID()}`;
      await receive(sound, id);
      return received({ id, model, voiceId: null }, name, read);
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
      save(id, { name, model, keepRecording, agreedAt: agreed.at, callsFollow: true, dictation: hears ?? null, at: "making" });
      make(id);
      return wired(found(id));
    },

    goOnWith(id: string, hears: Hears): OwnVoiceWork {
      const work = found(id);
      if (work.at !== "asks-dictation" && work.failed !== "dictation") throw new WorkRefused(409, "This recording isn't waiting for a dictation.");
      if (!dictation.knows(hears, work.language)) throw new WorkRefused(409, "That dictation doesn't know the language of the recording.");
      isMadeByNoOther(work);
      save(id, { dictation: hears, at: "making", failed: undefined });
      make(id);
      return wired(found(id));
    },

    again(id: string, { part, words }: { part?: Part; words?: string }): OwnVoiceWork {
      const work = found(id);
      if (work.at !== "ready" && work.at !== "failed") throw new WorkRefused(409, "This voice is still being made.");
      if (!work.agreedAt) {
        save(id, { at: "opening" });
        open(id);
        return wired(found(id));
      }
      isMadeByNoOther(work);
      const usual = work.at === "failed" || words ? work.part! : partsAfter(work.parts, work.part!)[0] ?? work.part!, next = part ?? usual;
      if (next.to > work.recording!.seconds + 0.1) throw new WorkRefused(409, "The recording is shorter than that.");
      save(id, { part: next, words: words ?? (same(next, work.part!) ? work.words : null), ...(same(next, work.part!) ? {} : { sentence: null }), at: "making", failed: undefined });
      make(id);
      return wired(found(id));
    },

    ofVoice: (voiceId: string) => [...works.values()].filter((work) => work.voiceId === voiceId).map(({ id, agreedAt }) => ({ id, isAgreed: agreedAt !== null })),

    fromVoice(voice: SavedVoice): string {
      const id = `work-${randomUUID()}`;
      mkdirSync(path.join(dir, id), { recursive: true });
      copyFileSync(voices.recordingOf(voice.id), place(id, PLAIN));
      works.set(id, {
        ...NOTHING_YET, id, name: voice.name, model: voice.madeWith, at: "ready", recording: voice.recording, language: voice.language, parts: [voice.part, ...voice.otherParts], part: voice.part,
        words: voice.words, agreedAt: voice.agreedAt, voiceId: voice.id,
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
      setInterval(forgetWithoutAYes, HOUR_MS).unref();
      if (!existsSync(dir)) return;
      for (const id of readdirSync(dir)) {
        const isWhole = existsSync(place(id, SAVED)), saved = isWhole ? readSavedStateOrEmpty<SavedWork | undefined>(place(id, SAVED), savedSchema, undefined) : undefined;
        if (saved?.agreedAt) works.set(id, saved);
        else if (saved || !isWhole) rmSync(path.join(dir, id), REMOVED_WHOLE);
      }
      void keysRead.then(() => { for (const { id, at } of works.values()) if (at === "making" && !running.has(id)) make(id); });
    },
  };
}

export type OwnVoiceWorks = ReturnType<typeof createOwnVoiceWorks>;
