import { activeLocale, t } from "@/lib/i18n";
import type { Source } from "../../../../../../../packages/shared/cards/card";
import { CreditLink } from "./CreditLink";

export function SourceLine({ source }: { source: Source }) {
  const time = new Date(source.readAt).toLocaleString(activeLocale(), { dateStyle: "medium", timeStyle: "short" }).replaceAll(" ", "\u00a0");
  return <CreditLink url={source.url} className="self-start text-start">{t("cards.readOn", { site: source.name, time })}</CreditLink>;
}
