import { LanguageRefused, type OpenCall } from "./contract.ts";

const codes = (list: string): readonly string[] => list.split(" ");

/** ISO 639-1: what OpenAI's `gpt-live-transcribe` and Whisper take (developers.openai.com/api/docs/guides/realtime-transcription, console.groq.com/docs/speech-to-text, read 2026-12-25). */
export const ISO_639_1 = codes("aa ab ae af ak am an ar as av ay az ba be bg bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu");

/** developers.deepgram.com/docs/models-languages-overview, read 2026-12-25. */
export const NOVA_3_LANGUAGES = codes("ab ady af af-ZA ak sq am ar ar-AE ar-SA ar-QA ar-KW ar-SY ar-LB ar-PS ar-JO ar-EG ar-SD ar-TD ar-MA ar-DZ ar-TN ar-IQ ar-IR hy as as-IN az eu be bn brx bs bg ca ckb zh-HK zh zh-CN zh-Hans zh-TW zh-Hant hr cs cs-CZ da da-DK dv nl mhr en en-US en-AU en-GB en-IN en-NZ et fi nl-BE fr fr-CA gl ka ka-GE de de-DE de-AT de-CH el gu gu-IN ha he hi hu is is-IS id it ja kbd kab kln kn ks kk kk-KZ rw kok ko ko-KR ky lv lt lg luo mk ms ml mr mn ne kmr no or ps ps-AF fa pl pt pt-BR pt-PT pa pa-IN ro ru sat sr sd si sk sl nr es es-419 sw sv sv-SE tl dav ta te th th-TH tn tr tr-TR uk ur ug uz uz-UZ ve vi cy fy yo zu");

/** `flux-general-multi-v1.5` (developers.deepgram.com/docs/flux/language-prompting, read 2026-12-25). */
export const FLUX_LANGUAGES = codes("af ar be bn bs bg ca zh-CN zh-HK hr cs da nl en et fi nl-BE fr gl de el gu he hi hu id it ja kn ko lv lt mk ms mr no fa pl pt ro ru sr sk sl es sv tl ta te th tr uk vi xh zu");

/** ai.google.dev/gemini-api/docs/live-api/capabilities#supported-languages, read 2026-12-25. */
export const GEMINI_LANGUAGES = codes("af ak sq am ar hy as az eu be bn bs bg my ca ceb zh-Hans zh-Hant hr cs da nl en en-US en-GB en-AU en-IN en-NG en-SG et fo fil fi fr gl ka de el gu ha he hi hu is id ga it ja kn kk km rw ko ku ky lo lv lt mk ms ml mt mi mr mn ne no nb or om ps fa pl pt-BR pt-PT pa qu ro rm ru sr sd si sk sl so st es sw sv tg ta te th tn tr tk uk ur uz vi cy fy wo yo zu");

/** docs.grok.com/developers/model-capabilities/audio/speech-to-speech, read 2026-12-25. Other languages are heard too, but take no code. */
export const XAI_LANGUAGES = codes("en ar-EG ar-SA ar-AE bn zh fr de hi id it ja ko pt-BR pt-PT ru es-MX es-ES tr vi");

/** Eleven v4 Turbo speaks all of these and more (elevenlabs.io/docs/overview/models#supported-languages, read 2026-12-25). */
export const ELEVENLABS_LANGUAGES = codes("en ja zh de hi fr ko pt it es id nl tr fil pl sv bg ro ar cs el fi hr ms sk da ta uk ru hu no vi bn ca th");

/** Scribe v2 Realtime's languages that have an ISO 639-1 code, one of the two forms it takes (elevenlabs.io/docs/overview/capabilities/speech-to-text and /docs/eleven-api/guides/how-to/speech-to-text/realtime/language-options, read 2026-12-25). */
export const SCRIBE_LANGUAGES = codes("af am ar hy as az be bn bs bg my ca ny hr cs da nl en et fi fr ff gl lg ka de el gu ha he hi hu is ig id ga it ja jv kn kk km ko ku ky lo lv ln lt lb mk ms ml mt zh mi mr mn ne no oc or ps fa pl pt pa ro ru sr sn sd si sk sl so es sw sv ta tg te th tr uk ur uz vi cy wo xh zu");

/** assemblyai.com/docs/streaming/multilingual, read 2026-12-25. */
export const ASSEMBLYAI_LANGUAGES = codes("af ar yue ca da nl en et fi fr gl de he hi it ja ko zh mr no nn fa pt ro ru es sv tr ur vi xh zu");

/** docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/how-to/specify-language-codes, read 2026-12-25. */
export const SARVAM_LANGUAGES = codes("hi-IN bn-IN kn-IN ml-IN mr-IN od-IN pa-IN ta-IN te-IN en-IN gu-IN as-IN ur-IN ne-IN kok-IN ks-IN sd-IN sa-IN sat-IN mni-IN brx-IN mai-IN doi-IN");

/** soniox.com/docs/stt/concepts/supported-languages, read 2026-12-25. */
export const SONIOX_LANGUAGES = codes("af sq ar az eu be bn bs bg ca zh hr cs da nl en et fi fr gl de el gu he hi hu is id it ja kn kk ko lv lt mk ms ml mr no fa pl pt pa ro ru sr sk sl es su sw sv tl ta te th tr uk ur uz vi cy");

const LATIN_AMERICAN: Readonly<Record<string, string>> = { "es-mx": "es-419" };

export const baseLanguage = (language: string): string => language.toLowerCase().split("-")[0]!;

export const heardOnThisComputer = (language: string): boolean => language === "auto" || language === "en";

export function publishedCode(published: readonly string[], language: string): string | undefined {
  const wanted = language.toLowerCase(), plain = baseLanguage(language);
  const listed = (code: string | undefined) => published.find((one) => one.toLowerCase() === code);
  const anyRegion = published.find((one) => baseLanguage(one) === plain);
  return listed(wanted) ?? listed(LATIN_AMERICAN[wanted]) ?? listed(plain) ?? anyRegion;
}

export const publishedCodes = (published: readonly string[], languages: readonly string[]): string[] =>
  [...new Set(languages.flatMap((language) => publishedCode(published, language) ?? []))];

const NAMES = new Intl.DisplayNames("en", { type: "language" });

export function languageBrief({ language, likely }: Pick<OpenCall, "language" | "likely">): string[] {
  if (language !== "auto") return [`The user speaks the language with the code ${language}. Speak it too.`];
  if (!likely.length) return [];
  return [`The languages the user is likely to speak, the likeliest first: ${likely.map((one) => NAMES.of(baseLanguage(one))).join(", ")}. A word or two that seem to be in any other language were misheard: answer them in the language of the conversation so far, or in the likeliest one. Change to another language once the user says a whole sentence in it or asks for it.`];
}

export function codeForCall(spoken: readonly string[], language: string): string | undefined {
  const code = publishedCode(spoken, language);
  if (!code && language !== "auto") throw new LanguageRefused(language);
  return code;
}
