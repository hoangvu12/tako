import { SENTENCES_TO_READ, type LanguageToReadIn } from "../../../../packages/shared/own-voice-sentences.ts";
import { baseLanguage } from "../languages.ts";

const canReadIn = (language: string): language is LanguageToReadIn => language in SENTENCES_TO_READ;

export function toReadIn(asked: string): { sentence: string; language: LanguageToReadIn } {
  const base = baseLanguage(asked), language = canReadIn(base) ? base : "en";
  return { sentence: SENTENCES_TO_READ[language][0], language };
}
