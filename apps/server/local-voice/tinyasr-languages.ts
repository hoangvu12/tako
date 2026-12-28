import { publishedCode } from "../voice/languages.ts";
import { TINYASR, type ShelvedModel } from "./shelf.ts";

const WRITTEN_FOR: Readonly<Record<string, string>> = { "zh-tw": "zh-Hant", "zh-hk": "yue", no: "nb", ku: "kmr" };
const HEARS = [...new Set(TINYASR.flatMap(({ languages }) => languages))];
const NEAREST_TO_USE: ReadonlyArray<ShelvedModel["state"]["phase"]> = ["ready", "downloading", "unfinished", "failed", "missing"];

export const codeOf = (language: string): string | undefined => publishedCode(HEARS, WRITTEN_FOR[language.toLowerCase()] ?? language);

export interface SpokenLanguages { ofCalls: string; ofTheApp?: string }
type FileHere = Pick<ShelvedModel, "id" | "languages" | "state">;

export function fileToHearWith<File extends FileHere>({ ofCalls, ofTheApp = "en" }: SpokenLanguages, files: readonly File[]): File | undefined {
  const code = codeOf(ofCalls === "auto" ? ofTheApp : ofCalls) ?? "en";
  const itsFile = files.filter(({ languages }) => languages.includes(code)).toSorted((one, two) => NEAREST_TO_USE.indexOf(one.state.phase) - NEAREST_TO_USE.indexOf(two.state.phase))[0];
  if (ofCalls !== "auto" || itsFile?.state.phase === "ready") return itsFile;
  const anyIn = (phase: "ready" | "downloading") => files.find(({ state }) => state.phase === phase);
  return anyIn("ready") ?? (itsFile?.state.phase === "downloading" ? itsFile : anyIn("downloading")) ?? itsFile;
}
