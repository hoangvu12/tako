import type { Voice } from "./contract.ts";

/** GPT-Live's voices (developers.openai.com/api/docs/guides/live-conversations#voice-options, read 2026-12-25), and the ones only its SDK's BuiltInVoice names. */
const NAMED: Readonly<Record<string, string>> = {
  "": "Marin;Cedar;Alloy;Ash;Ballad;Coral;Echo;Sage;Shimmer;Verse",
  en: "Gleam|North American, feminine;Meridian|North American, masculine;Quartz|Australian, feminine;Pearl|Australian, feminine;Ripple|Australian, masculine;Halo|British, feminine;Vesper|British, masculine;Willow|Irish, feminine;Stone|Irish, masculine;Aabha|Indian, feminine;Beacon|Filipino, masculine;Delta|Southern U.S., feminine;Cinder|Southern U.S., masculine",
  ar: "Yomna|Egyptian, feminine;Nader|Egyptian, masculine",
  de: "Nuri|Feminine;Juni|Feminine;Flitz|Masculine",
  es: "Calandria|Argentine, feminine;Compás|Argentine, masculine;Hornero|Argentine, masculine;Luciérnaga|Mexican, feminine;Destello|Mexican, masculine;Senda|Spain, feminine;Lino|Spain, masculine",
  fr: "Brise|Feminine;Sillage|Masculine",
  hi: "Nira|Feminine",
  ja: "Harema|Feminine;Shida|Masculine",
  ko: "Noeul|Feminine;Sandeul|Masculine",
  pt: "Bossa|Brazilian, feminine;Tempo|Brazilian, masculine",
  tr: "Yaz|Feminine;Orkun|Masculine",
  zh: "Bailin|Feminine;Tanyang|Masculine",
};

const apiName = (name: string): string => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export const OPENAI_VOICES: readonly Voice[] = Object.entries(NAMED).flatMap(([language, list]) => list.split(";").map((entry) => {
  const [name, line] = entry.split("|") as [string, string?];
  return { id: apiName(name), name, ...(line ? { line } : {}), ...(language ? { languages: [language] } : {}) };
}));
