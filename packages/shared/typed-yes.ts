import { liveCardKind } from "./live-approval.ts";
import type { OptionCardData, WireMessage } from "./wire.ts";

const ENGLISH = ["yes", "y", "yeah", "yep", "ok", "okay", "allow"];
const PLAIN_YES: Readonly<Record<string, readonly string[]>> = {
  de: ["ja"],
  es: ["sí", "si"],
  fr: ["oui"],
  hi: ["हाँ", "हां"],
  it: ["sì", "si"],
  ja: ["はい"],
  ko: ["네", "예"],
  pl: ["tak"],
  pt: ["sim"],
  ru: ["да"],
  tr: ["evet"],
  uk: ["так"],
  vi: ["có", "vâng"],
  zh: ["是", "好", "可以"],
};

const saysOneOf = (text: string, words: readonly string[]): boolean =>
  words.includes(text.normalize("NFC").trim().replace(/[.!。\uff01]$/u, "").toLowerCase());

export const saysYes = (text: string, locale: string): boolean =>
  saysOneOf(text, [...ENGLISH, ...PLAIN_YES[locale.split("-")[0]!.toLowerCase()] ?? []]);

export const saysYesInAnyLanguage = (text: string): boolean => saysOneOf(text, [...ENGLISH, ...Object.values(PLAIN_YES).flat()]);

/** Security: a card the person has to review is never settled by a typed word. */
export const yesSettles = (card: OptionCardData | undefined): boolean => liveCardKind(card) === "approval" && !card?.messageReview;

export const yesAllowed = (line: Pick<WireMessage, "role" | "text">, card: OptionCardData | undefined): boolean =>
  line.role === "user" && Boolean(card?.tool) && card?.answered === "allow" && saysYesInAnyLanguage(line.text ?? "");
