import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

import { COPYING_MODEL_IDS, type CopyingModelId } from "../../../../packages/shared/own-voices.ts";
import { readSavedStateOrEmpty, renameWithRetry, writeFileAtomic } from "../../atomic.ts";
import { NEUTTS } from "../../local-voice/shelf.ts";
import { encodeWav } from "../../local-voice/wav.ts";
import { baseLanguage } from "../languages.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import type { SpeakerAgreed } from "./agreed.ts";
import type { MadeCopy } from "./best-copy.ts";
import { partSchema } from "./part.ts";
import { partOf } from "./recording.ts";

const REMOVED_WHOLE = { recursive: true, force: true, maxRetries: 5 } as const;
const COMING = ".coming-", BEFORE = ".before-", SAVED = "voice.json", RECORDING = "recording.wav", OWN = /^own-[\w-]{1,60}$/;
const fileOf = (model: CopyingModelId, { madeAt }: Pick<SavedVoice, "madeAt">): string => `${model}-${madeAt}.voice`;

export const isOwnVoice = (id: string): boolean => OWN.test(id);

export const recordingSchema = z.strictObject({ name: z.string(), seconds: z.number(), bars: z.array(z.number()), read: z.boolean(), noisy: z.boolean() });

export const savedVoiceSchema = z.strictObject({
  id: z.string().regex(OWN),
  name: z.string(),
  madeWith: z.enum(COPYING_MODEL_IDS),
  madeAt: z.number(),
  agreedAt: z.number(),
  language: z.string(),
  part: partSchema,
  otherParts: z.array(partSchema),
  words: z.string().nullable(),
  recording: recordingSchema.nullable(),
});
export type SavedVoice = z.infer<typeof savedVoiceSchema>;

export type Copy = (fields: readonly string[]) => Promise<void>;
export type NewVoice = Omit<SavedVoice, "id" | "agreedAt" | "madeAt" | "part" | "words">;
export type TakeToCopy = Pick<SavedVoice, "part" | "words">;

interface CopyAsked { model: CopyingModelId; samples: Float32Array; words: string | null; language: string; to: string }

export interface OwnVoiceFilesParts {
  dir: string;
  neuttsVoiceMaker(): string;
  writeDown(samples: Float32Array, language: string, signal: AbortSignal): Promise<string>;
  log(line: string): void;
}

interface HowToMake {
  copy(fields: readonly string[], take: number): Promise<void>;
  bestFirst(copies: readonly MadeCopy[]): Promise<readonly number[]>;
  plain: string;
  inPlaceOf?: string;
  signal: AbortSignal;
}

export interface VoiceForModel { file: string; words: string; language: string }

export type OwnVoiceFiles = ReturnType<typeof createOwnVoiceFiles>;

export function createOwnVoiceFiles({ dir, neuttsVoiceMaker, writeDown, log }: OwnVoiceFilesParts) {
  const place = (id: string, file: string) => path.join(dir, id, file);
  const making = new Map<string, Promise<void>>();

  const read = (id: string): SavedVoice | undefined => isOwnVoice(id) ? readSavedStateOrEmpty<SavedVoice | undefined>(place(id, SAVED), savedVoiceSchema, undefined) : undefined;
  const save = (voice: SavedVoice): SavedVoice => {
    writeFileAtomic(place(voice.id, SAVED), JSON.stringify(voice));
    return voice;
  };

  function takeThePlaceOf(id: string, fresh: string): void {
    const now = path.join(dir, id), before = path.join(dir, `${BEFORE}${id}`), isThere = existsSync(now);
    rmSync(before, REMOVED_WHOLE);
    if (isThere) renameWithRetry(now, before);
    try {
      renameWithRetry(fresh, now);
    } catch (error) {
      if (isThere) renameWithRetry(before, now);
      throw error;
    }
    try {
      rmSync(before, REMOVED_WHOLE);
    } catch (error) {
      log(`the older copy of a voice could not be removed: ${String(error)}`);
    }
  }

  async function copyWith({ model, samples, words, language, to }: CopyAsked, copy: Copy): Promise<void> {
    if (model === "reverb") return writeFile(to, encodeWav(samples, SPOKEN_RATE));
    const sound = `${to}.sound`;
    try {
      await writeFile(sound, new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
      await copy(model === "neutts" ? [neuttsVoiceMaker(), sound, words ?? "", language, to] : [sound, to]);
    } finally {
      rmSync(sound, { force: true });
    }
  }

  async function makeForAnother(voice: SavedVoice, model: CopyingModelId, copy: Copy, signal: AbortSignal): Promise<void> {
    const samples = await partOf(place(voice.id, RECORDING), voice.part);
    const words = voice.words ?? (needsWords(model) ? await writeDown(samples, voice.language, signal) : null);
    const file = place(voice.id, fileOf(model, voice));
    await copyWith({ model, samples, words, language: voice.language, to: `${file}.made` }, copy);
    const now = read(voice.id);
    if (now?.madeAt !== voice.madeAt) return rmSync(`${file}.made`, { force: true });
    renameWithRetry(`${file}.made`, file);
    save({ ...now, words });
  }

  return {
    get: read,
    afterARestart(): void {
      if (!existsSync(dir)) return;
      for (const folder of readdirSync(dir)) try {
        const id = folder.slice(BEFORE.length);
        if (folder.startsWith(BEFORE) && !existsSync(place(id, SAVED))) {
          rmSync(path.join(dir, id), REMOVED_WHOLE);
          renameWithRetry(path.join(dir, folder), path.join(dir, id));
        }
        else if (!isOwnVoice(folder) || !existsSync(place(folder, SAVED))) rmSync(path.join(dir, folder), REMOVED_WHOLE);
      } catch (error) {
        log(`what was left of a voice could not be put right: ${String(error)}`);
      }
    },
    saidIn: (id: string): string | undefined => {
      const voice = read(id);
      return voice && place(id, `said-${voice.madeAt}`);
    },
    list(): SavedVoice[] {
      if (!existsSync(dir)) return [];
      return readdirSync(dir).flatMap((id) => read(id) ?? []).toSorted((one, two) => one.agreedAt - two.agreedAt);
    },
    async toTakeAlong(voice: SavedVoice): Promise<{ voice: SavedVoice; sound: Buffer }> {
      const { recording, part, madeWith } = voice;
      if (!recording) return { voice, sound: await readFile(place(voice.id, fileOf(madeWith, voice))) };
      const seconds = part.to - part.from, sound = encodeWav(await partOf(place(voice.id, RECORDING), part), SPOKEN_RATE);
      return { voice: { ...voice, part: { from: 0, to: seconds }, otherParts: [], recording: { ...recording, seconds, bars: [] } }, sound: Buffer.from(sound) };
    },
    async takeIn(voice: SavedVoice, sound: Uint8Array): Promise<void> {
      const fresh = path.join(dir, `${COMING}${voice.id}`);
      await mkdir(fresh, { recursive: true });
      await writeFile(path.join(fresh, voice.recording ? RECORDING : fileOf(voice.madeWith, voice)), sound);
      writeFileAtomic(path.join(fresh, SAVED), JSON.stringify(voice));
      takeThePlaceOf(voice.id, fresh);
    },
    recordingOf: (id: string): string => place(id, RECORDING),
    /** Security: a voice is written only with the `SpeakerAgreed` that a person's press made. */
    async make(agreed: SpeakerAgreed, voice: NewVoice, takes: readonly TakeToCopy[], { copy, bestFirst, plain, inPlaceOf, signal }: HowToMake): Promise<SavedVoice> {
      const id = inPlaceOf ?? `own-${randomUUID()}`, fresh = path.join(dir, `${COMING}${id}`), model = voice.madeWith;
      rmSync(fresh, { recursive: true, force: true });
      await mkdir(fresh, { recursive: true });
      try {
        const copies: MadeCopy[] = [];
        for (const [at, { part, words }] of takes.entries()) {
          const recorded = await partOf(plain, part), file = path.join(fresh, `take-${at}`);
          try {
            await copyWith({ model, samples: recorded, words, language: voice.language, to: file }, (fields) => copy(fields, at));
            copies.push({ take: { part, words }, recorded, voice: { file, words: words ?? "", language: voice.language } });
          } catch (error) {
            signal.throwIfAborted();
            log(`one part of a recording could not be copied: ${String(error)}`);
            rmSync(file, { force: true });
            if (at === takes.length - 1 && !copies.length) throw error;
          }
        }
        const [best = 0, ...others] = copies.length > 1 ? await bestFirst(copies) : [];
        const made: SavedVoice = { ...voice, ...copies[best]!.take, otherParts: [...others.map((at) => copies[at]!.take.part), ...voice.otherParts], id, agreedAt: agreed.at, madeAt: Date.now() };
        renameWithRetry(copies[best]!.voice.file, path.join(fresh, fileOf(model, made)));
        for (const at of others) rmSync(copies[at]!.voice.file);
        if (voice.recording) await copyFile(plain, path.join(fresh, RECORDING));
        const saved = { ...made, name: read(id)?.name ?? made.name };
        writeFileAtomic(path.join(fresh, SAVED), JSON.stringify(saved));
        signal.throwIfAborted();
        takeThePlaceOf(id, fresh);
        return saved;
      } finally {
        rmSync(fresh, { recursive: true, force: true });
      }
    },
    rename: (id: string, name: string): SavedVoice | undefined => {
      const voice = read(id);
      return voice && save({ ...voice, name });
    },
    remove(id: string): boolean {
      if (!read(id)) return false;
      rmSync(path.join(dir, id), REMOVED_WHOLE);
      return true;
    },
    worksWith: ({ madeWith, recording, language }: SavedVoice): readonly CopyingModelId[] => recording ? COPYING_MODEL_IDS.filter((model) => canCopy(model, language)) : [madeWith],
    async forModel(id: string, model: CopyingModelId, copy: Copy, signal: AbortSignal): Promise<VoiceForModel | undefined> {
      const voice = read(id);
      if (!voice || (voice.madeWith !== model && !voice.recording)) return undefined;
      const file = place(id, fileOf(model, voice));
      if (!existsSync(file) || (needsWords(model) && voice.words === null)) {
        const key = `${id}/${model}`, asked = making.get(key);
        if (asked) {
          await asked.catch(() => {});
          signal.throwIfAborted();
          return this.forModel(id, model, copy, signal);
        }
        const mine = makeForAnother(voice, model, copy, signal).finally(() => making.delete(key));
        making.set(key, mine);
        await mine;
      }
      const { words, language } = read(id) ?? voice;
      return { file, words: words ?? "", language };
    },
  };
}

export const canCopy = (model: CopyingModelId, language: string): boolean => model !== NEUTTS.id || NEUTTS.languages.includes(baseLanguage(language));

export const needsWords = (model: CopyingModelId): boolean => model === "neutts" || model === "reverb";
