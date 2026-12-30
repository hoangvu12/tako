import { baseLanguage } from "../languages.ts";
import { isToldApart, languageWritten } from "../likely-languages.ts";
import type { Spoken } from "./contract.ts";

const SURE_FROM_WORDS = 2;
const NAMES = /(?<=\S\s+)\p{Lu}\S*/gu;

function surelyWritten(text: string): string | undefined {
  const written = languageWritten(text.replace(NAMES, " "));
  return written && written.words >= SURE_FROM_WORDS ? written.language : undefined;
}

export function languageToSpeak({ language, text, before, likely = [] }: Spoken, known: readonly string[], ofTheVoice: string | undefined): string {
  if (language !== "auto") return language;
  const expected = [ofTheVoice, ...likely].filter((one) => one !== undefined && known.includes(baseLanguage(one)));
  const [first] = expected, written = surelyWritten(text), cannotBeTold = first !== undefined && !isToldApart(first);
  const heard = cannotBeTold ? [written].filter((one) => one === "en") : [written ?? surelyWritten(`${before} ${text}`)];
  return [...heard, ...expected].find((one) => one !== undefined && known.includes(baseLanguage(one))) ?? "en";
}
