import { activeLocale, t } from "@/lib/i18n";
import type { Source } from "../../../../../../packages/shared/cards/card";

/** Where a card's facts were read, and when. */
export function ReadLine({ source }: { source: Source }) {
  const time = new Date(source.readAt).toLocaleString(activeLocale(), { dateStyle: "medium", timeStyle: "short" });
  return <p className="text-[12px] leading-4 text-ink-tertiary">{t("cards.readOn", { site: source.name, time })}</p>;
}
