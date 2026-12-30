import type { Message } from "../store.ts";
import { baseLanguage } from "./languages.ts";
import { wordsIn } from "./words.ts";

const MESSAGES = 40;
const FEWEST_WORDS = 2;

const WRITTEN_IN: ReadonlyArray<[language: string, letters: RegExp]> = [
  ["ko", /\p{Script=Hangul}/u], ["hi", /\p{Script=Devanagari}/u], ["bn", /\p{Script=Bengali}/u], ["gu", /\p{Script=Gujarati}/u], ["ta", /\p{Script=Tamil}/u],
  ["te", /\p{Script=Telugu}/u], ["kn", /\p{Script=Kannada}/u], ["th", /\p{Script=Thai}/u], ["el", /\p{Script=Greek}/u], ["he", /\p{Script=Hebrew}/u],
  ["vi", /[ơư\u1ea0-\u1ef9]/u],
];
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u, HAN = /\p{Script=Han}/u;

const COMMON_WORDS: Readonly<Record<string, string>> = {
  en: "the and you what this that with please how your can could would should when which from they there",
  vi: "không và của là có đi đó đang tôi mình bạn cho nhé",
  es: "el los las cómo qué pero muy y puedes hola gracias esto",
  ca: "els amb això què aquest aquesta gràcies",
  pt: "não você uma isso obrigado obrigada são é fazer muito",
  fr: "est une pour avec vous je dans pas merci bonjour cette",
  de: "und ist nicht ich das mit bitte kannst für eine",
  nl: "het een niet ik van voor kun alsjeblieft deze",
  it: "è sono questo questa grazie ciao puoi della perché gli nella",
  id: "yang dan untuk dengan ini itu tidak bisa saya apa",
  tr: "ve bir için değil nasıl çok lütfen şu bana",
  pl: "jest się czy jak proszę dla że jestem",
  sv: "och är inte jag för vad",
  da: "og ikke jeg hvad af",
  fi: "että minä mitä kiitos mutta olen voitko",
  hu: "és hogy nem egy az kérlek köszönöm mert",
  ru: "и не что это как или если можно нужно",
  uk: "і що це як або якщо можна треба",
  ar: "في على هل هذا هذه إلى من",
  fa: "این است که را برای",
};
const LANGUAGES_OF = new Map<string, string[]>();
for (const [language, words] of Object.entries(COMMON_WORDS)) for (const word of words.split(" ")) LANGUAGES_OF.set(word, [...LANGUAGES_OF.get(word) ?? [], language]);

const TOLD_APART: ReadonlySet<string> = new Set([...Object.keys(COMMON_WORDS), ...WRITTEN_IN.map(([language]) => language), "ja", "zh"]);

export const isToldApart = (language: string): boolean => TOLD_APART.has(baseLanguage(language));

export function languageWritten(text: string): { language: string; words: number } | undefined {
  const counts = new Map<string, number>(), han = KANA.test(text) ? "ja" : "zh-CN";
  for (const word of wordsIn(text.normalize("NFC").toLowerCase())) {
    const languages = new Set([...LANGUAGES_OF.get(word) ?? [], ...WRITTEN_IN.flatMap(([language, letters]) => letters.test(word) ? [language] : []), ...(KANA.test(word) || HAN.test(word) ? [han] : [])]);
    for (const language of languages) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  const [most, next] = [...counts].sort(([, a], [, b]) => b - a);
  return most && most[1] !== next?.[1] ? { language: most[0], words: most[1] } : undefined;
}

type ChatMessage = Pick<Message, "role" | "kind" | "text" | "via">;

const typedByThePerson = ({ role, kind, via }: ChatMessage): boolean => role === "user" && kind === "text" && via !== "call";

function writtenLanguages(messages: readonly ChatMessage[]): string[] {
  const typed = messages.filter(typedByThePerson).slice(-MESSAGES);
  const found = new Map<string, { messages: number; words: number }>();
  for (const { text } of typed) {
    const written = languageWritten(text ?? "");
    if (!written) continue;
    const { messages: before, words } = found.get(written.language) ?? { messages: 0, words: 0 };
    found.set(written.language, { messages: before + 1, words: words + written.words });
  }
  return [...found].filter(([, { words }]) => words >= FEWEST_WORDS).sort(([, a], [, b]) => b.messages - a.messages).map(([language]) => language);
}

export function likelyLanguages(messages: readonly ChatMessage[], fallbacks: ReadonlyArray<string | undefined>): string[] {
  const all = [...writtenLanguages(messages), ...fallbacks.filter((one): one is string => Boolean(one))];
  return all.filter((language, at) => all.findIndex((one) => baseLanguage(one) === baseLanguage(language)) === at);
}
