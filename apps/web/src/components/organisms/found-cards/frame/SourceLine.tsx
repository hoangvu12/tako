import { openExternalLink } from "@/lib/app-links";
import { activeLocale, t } from "@/lib/i18n";
import type { Source } from "../../../../../../../packages/shared/cards/card";

export function SourceLine({ source }: { source: Source }) {
  const time = new Date(source.readAt).toLocaleString(activeLocale(), { dateStyle: "medium", timeStyle: "short" });
  return (
    <button type="button" onClick={() => void openExternalLink(source.url)} className="cursor-pointer self-start rounded-[4px] text-start text-[12px] leading-4 text-ink-tertiary underline-offset-2 outline-none hover:underline">
      {t("cards.readOn", { site: source.name, time })}
    </button>
  );
}
