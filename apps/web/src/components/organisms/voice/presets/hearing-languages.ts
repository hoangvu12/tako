import type { OfferedModel } from "../../../../../../../packages/shared/voice-presets";
import { t } from "@/lib/i18n";
import type { ModelOnThisComputer } from "@/components/organisms/voice/choose/services";

type LanguageFile = Pick<ModelOnThisComputer, "id" | "languages" | "bytes" | "state">;
export interface LanguageToAdd<File extends LanguageFile = LanguageFile> { code: string; name: string; file: File }

export const languageNamerIn = (locale: string) => {
  const names = new Intl.DisplayNames(locale, { type: "language", fallback: "none" });
  return (code: string): string => names.of(code) ?? (code === "ba" ? t("voice.local.bashkir") : code);
};

export const languageInASentence = (locale: string) => (code: string): string => languageNamerIn(locale)(code).replace(/^Tiếng /, "tiếng ");

export const isHereOrComing = ({ state }: Pick<LanguageFile, "state">): boolean => state.phase !== "missing";

export const languagesIn = ({ languages }: Pick<LanguageFile, "languages">, locale: string): string =>
  new Intl.ListFormat(locale, { type: "unit", style: "short" }).format(languages.map(languageNamerIn(locale)));

export function languagesToAdd<File extends LanguageFile>(files: readonly File[], locale: string): LanguageToAdd<File>[] {
  const nameOf = languageNamerIn(locale), here = new Set(files.filter(isHereOrComing).flatMap(({ languages }) => languages));
  const first = new Map(files.toReversed().flatMap((file) => file.languages.map((code) => [code, file] as const)));
  return [...first].filter(([code]) => !here.has(code)).map(([code, file]) => ({ code, name: nameOf(code), file })).toSorted((one, two) => one.name.localeCompare(two.name, locale));
}

export function whatACopyingModelSpeaks({ languages = [] }: OfferedModel, listed: readonly OfferedModel[], language: string, locale: string): string {
  const spoken = (language === "auto" ? locale : language).split("-")[0]!, count = String(languages.length);
  const isSpokenByAll = listed.every((model) => !model.onComputer?.copiesVoices || model.languages?.includes(spoken));
  if (isSpokenByAll) return t("voice.models.copies", { count });
  return t(languages.includes(spoken) ? "voice.models.copiesWith" : "voice.models.copiesWithout", { count, language: languageInASentence(locale)(spoken) });
}
