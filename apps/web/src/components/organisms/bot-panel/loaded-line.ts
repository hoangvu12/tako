import { t } from "@/lib/i18n";
import type { Shown } from "@/state/server-data/use-read";

export function loadedLine<Answer>({ value, failed }: Shown<Answer>, words: (value: Answer) => string): string | undefined {
  const notLoaded = failed ? t("botPanel.skills.notLoaded") : undefined;
  if (value === null) return notLoaded;
  return notLoaded ? `${words(value)} · ${notLoaded}` : words(value);
}
