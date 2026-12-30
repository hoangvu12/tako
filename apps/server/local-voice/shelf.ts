import { statSync } from "node:fs";
import type { ModelLine } from "../../../packages/shared/voice-presets.ts";
import type { LocalModelState } from "../../../packages/shared/voice-services.ts";
import { HEARING_FILES, ModelStore, RUNTIME_FILES, SPEAKING_FILES, type ModelFile, type ModelGroup } from "./models.ts";
import { fourVoices } from "../voice/four-voices.ts";
import { COPYING_PROGRAM_FILES } from "./copying-files.ts";
import { LIKENESS_FILES } from "./likeness-files.ts";
import { NEUTTS_FILES, NEUTTS_PROGRAM_FILES, NEUTTS_VOICE_MAKER_FILES } from "./neutts-files.ts";
import { PEEL_FILES, PEEL_PROGRAM_FILES } from "./peel-files.ts";
import { PHONON_FILES, SPEAKING_PROGRAM_FILES } from "./phonon-files.ts";
import { POKKA_FILES, POKKA_MINI_FILES, POKKA_PROGRAM_FILES } from "./pokka-files.ts";
import { LLAMA_SERVER_FILES, REVERB_FILES } from "./reverb-files.ts";
import { HEARING_PROGRAM_FILES, LANGUAGE_DETECTOR, LANGUAGE_FILES, SPEECH_DETECTOR } from "./tinyasr-files.ts";

type Files = readonly ModelFile[];

export interface LocalModel {
  id: string;
  pickedAs: string;
  name: string;
  part: ModelGroup | "copy";
  languages: readonly string[];
  line?: ModelLine;
  copiesVoices?: true;
  notForCommercialUse?: true;
  files: Files;
  needs: readonly Files[];
}

export interface ShelvedModel extends Pick<LocalModel, "id" | "pickedAs" | "name" | "part" | "languages" | "line" | "copiesVoices" | "notForCommercialUse"> {
  bytes: number;
  bytesLeft: number;
  runsHere: boolean;
  state: LocalModelState;
}

export const MOONSHINE: LocalModel = { id: "moonshine", pickedAs: "moonshine", name: "Moonshine", part: "hear", languages: ["en"], line: "englishOnly", files: HEARING_FILES, needs: [RUNTIME_FILES] };
export const PEEL: LocalModel = { id: "peel", pickedAs: "peel", name: "Peel", part: "hear", languages: ["en"], line: "englishOnly", files: PEEL_FILES, needs: [PEEL_PROGRAM_FILES] };
export const KOKORO: LocalModel = { id: "kokoro", pickedAs: "kokoro", name: "Kokoro", part: "speak", languages: ["en"], line: "englishOnly", files: SPEAKING_FILES, needs: [RUNTIME_FILES] };
export const PHONON: LocalModel = { id: "phonon", pickedAs: "phonon", name: "Phonon", part: "speak", languages: ["en"], line: "quickEnglishOnly", files: PHONON_FILES, needs: [SPEAKING_PROGRAM_FILES] };
const POKKA_MINI_LANGUAGES = ["en", "ar", "cs", "de", "es", "fa", "fr", "hi", "it", "ko", "pt", "ru", "uk", "zh"];
export const NEUTTS: LocalModel = { id: "neutts", pickedAs: "neutts", name: "NeuTTS Mini 1", part: "speak", languages: ["en", "de", "es", "fr", "it", "ko", "pt", "zh"], copiesVoices: true, files: NEUTTS_FILES, needs: [NEUTTS_PROGRAM_FILES] };
export const POKKA_MINI: LocalModel = { id: "pokka-mini", pickedAs: "pokka-mini", name: "Pokka Mini", part: "speak", languages: POKKA_MINI_LANGUAGES, copiesVoices: true, files: POKKA_MINI_FILES, needs: [POKKA_PROGRAM_FILES] };
export const POKKA: LocalModel = { id: "pokka", pickedAs: "pokka", name: "Pokka", part: "speak", languages: [...POKKA_MINI_LANGUAGES, "bn", "id", "nl", "pl", "sv", "th", "tr", "ur", "vi", "yue"], copiesVoices: true, files: POKKA_FILES, needs: [POKKA_PROGRAM_FILES] };
export const REVERB: LocalModel = { id: "reverb", pickedAs: "reverb", name: "Reverb-TTS", part: "speak", languages: ["en", "de", "es", "fr", "it", "pl", "pt"], copiesVoices: true, notForCommercialUse: true, files: REVERB_FILES, needs: [LLAMA_SERVER_FILES] };
const copying = (id: string, name: string, files: Files, needs: readonly Files[]): LocalModel => ({ id, pickedAs: id, name, part: "copy", languages: [], files, needs });
export const VOICE_COPYING = copying("voice-copying", "Voice copying", COPYING_PROGRAM_FILES, [SPEECH_DETECTOR, LANGUAGE_DETECTOR]);
export const NEUTTS_VOICE_MAKER = copying("neutts-voice-maker", "NeuTTS Mini 1, voice maker", NEUTTS_VOICE_MAKER_FILES, []);
export const BEST_COPY_FINDER = copying("best-copy-finder", "Best copy finder", LIKENESS_FILES, [PEEL_PROGRAM_FILES]);
const FOUR_VOICES: readonly LocalModel[] = [NEUTTS, POKKA_MINI, POKKA, REVERB, VOICE_COPYING, NEUTTS_VOICE_MAKER, BEST_COPY_FINDER];

export const TINYASR_ID = "tinyasr";
export const TINYASR: readonly LocalModel[] = LANGUAGE_FILES.map(({ languages, file }) => ({
  id: `${TINYASR_ID}-${languages.join("-").toLowerCase()}`, pickedAs: TINYASR_ID, name: "TinyASR", part: "hear", languages, line: "smallManyLanguages",
  files: [file], needs: [HEARING_PROGRAM_FILES, SPEECH_DETECTOR, LANGUAGE_DETECTOR],
}));

export const LOCAL_MODELS: readonly LocalModel[] = [MOONSHINE, ...TINYASR, PEEL, KOKORO, PHONON, ...(fourVoices() ? FOUR_VOICES : [])];

const hasBuildForThisComputer = (files: Files) => files.length > 0;
const canRunHere = ({ files, needs }: LocalModel) => [files, ...needs].every(hasBuildForThisComputer);
const allFilesOf = ({ files, needs }: LocalModel) => [...files, ...needs.flat()];

export interface StartedOnce {
  warm(): Promise<void>;
  stop(whileStopped: () => Promise<void>): Promise<void>;
}

interface Row {
  model: LocalModel;
  store: ModelStore;
}

export class LocalShelf {
  private readonly rows: readonly Row[];
  private readonly changed: () => void;
  private readonly startedOnce: (id: string) => StartedOnce | undefined;
  private readonly starting = new Map<string, Promise<void>>();
  private clearing: Promise<void> = Promise.resolve();

  constructor({ dir, models = LOCAL_MODELS, changed = () => {}, startedOnce = () => undefined }: { dir?: string; models?: readonly LocalModel[]; changed?: () => void; startedOnce?(id: string): StartedOnce | undefined } = {}) {
    this.changed = changed;
    this.startedOnce = startedOnce;
    this.rows = models.map((model) => ({ model, store: new ModelStore({ dir, files: model.files, shared: model.needs.flat(), ownsWholeFolders: false }) }));
  }

  list(): ShelvedModel[] {
    return this.rows.map((row) => {
      const { id, pickedAs, name, part, languages, line, copiesVoices, notForCommercialUse } = row.model;
      const bytes = allFilesOf(row.model).reduce((sum, file) => sum + file.bytes, 0);
      return { id, pickedAs, name, part, languages, line, copiesVoices, notForCommercialUse, bytes, bytesLeft: this.bytesLeft([id]), runsHere: canRunHere(row.model), state: this.stateOf(row) };
    });
  }

  isReady(id: string): boolean {
    return this.stateOf(this.row(id)).phase === "ready";
  }

  runsHere(id: string): boolean {
    return canRunHere(this.row(id).model);
  }

  file(relative: string): string {
    return this.rows[0]!.store.file(relative);
  }

  write(relative: string, text: string): void {
    this.rows[0]!.store.write(relative, text);
  }

  bytesLeft(ids: readonly string[]): number {
    const left = new Map(ids.map((id) => this.row(id)).flatMap(({ model, store }) => allFilesOf(model).map((file) => [file.path, file.bytes - store.receivedOf(file)] as const)));
    return [...left.values()].reduce((sum, bytes) => sum + bytes, 0);
  }

  bytesOnDisk(ids: readonly string[]): number {
    const places = new Set(ids.flatMap((id) => this.row(id).store.places()));
    return [...places].reduce((sum, place) => sum + (statSync(place, { throwIfNoEntry: false })?.size ?? 0), 0);
  }

  async download(id: string): Promise<void> {
    const row = this.row(id);
    if (!canRunHere(row.model)) throw new Error(`${row.model.name} can't run on this computer`);
    const wasReady = this.isReady(id);
    try {
      await row.store.ensure(this.clearing);
    } catch (error) {
      if (!row.store.isDownloading() && row.store.isEmpty()) row.store.delete(this.onlyUsedBy(row));
      throw error;
    }
    row.store.keepFromTheWholeVoice(id);
    if (!wasReady) await this.startOnce(id);
    this.changed();
  }

  async cancel(id: string): Promise<void> {
    const row = this.row(id);
    if (this.stateOf(row).phase === "ready") return;
    if (this.starting.has(id)) await this.startedOnce(id)!.stop(() => this.clear(row));
    else await this.clear(row);
  }

  async remove(id: string): Promise<void> {
    const row = this.row(id);
    if (row.store.isDownloading() || row.store.isWantedByOtherDownloads()) throw new Error(`${row.model.name} is still downloading`);
    await this.clear(row);
  }

  private startOnce(id: string): Promise<void> {
    const before = this.starting.get(id), program = this.startedOnce(id);
    if (before || !program) return before ?? Promise.resolve();
    const started = program.warm().finally(() => this.starting.delete(id));
    this.starting.set(id, started);
    return started;
  }

  private row(id: string): Row {
    const row = this.rows.find(({ model }) => model.id === id);
    if (!row) throw new Error(`no model on this computer is called ${id}`);
    return row;
  }

  private stateOf({ model, store }: Row): LocalModelState {
    const status = store.status();
    if (this.starting.has(model.id)) return { phase: "downloading", received: store.received() };
    if (status.phase === "ready") return canRunHere(model) ? { phase: "ready" } : { phase: "unfinished", received: store.received() };
    if (status.phase === "missing") return { phase: "missing" };
    if (status.phase === "failed") return { phase: "failed", received: status.received, offline: status.offline };
    return { phase: status.phase, received: status.received };
  }

  private clear(row: Row): Promise<void> {
    const stopped = row.store.stopDownload();
    const cleared = this.clearing.then(async () => {
      await stopped;
      row.store.delete(this.onlyUsedBy(row));
      this.changed();
    });
    this.clearing = cleared.catch(() => undefined);
    return cleared;
  }

  private onlyUsedBy(row: Row): string[] {
    const usedByOthers = new Set(this.rows.filter((other) => other !== row && !other.store.isEmpty()).flatMap(({ store }) => store.places()));
    const sharedBeforeOwn = row.store.places().toReversed();
    return [...sharedBeforeOwn.filter((place) => !usedByOthers.has(place)), row.store.recordOf(row.model.id)];
  }
}
