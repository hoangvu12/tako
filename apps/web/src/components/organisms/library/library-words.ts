import { clock } from "@/lib/automations";
import { formatBytes } from "@/lib/format-bytes";
import { activeLocale, t } from "@/lib/i18n";
import { localDay } from "@/lib/transcript-derivations";
import { kindLabel } from "@/components/organisms/documents/document-data";
import { siteOf } from "../../../../../../packages/shared/cards/card";
import { sentTitle, type SentThing } from "../../../../../../packages/shared/sent-things";

export type Days = "today" | "week" | "older";

export function daysOf(at: number, now: number): Days {
  const daysAgo = localDay(now) - localDay(at);
  return daysAgo <= 0 ? "today" : daysAgo < 7 ? "week" : "older";
}

export const nameOf = (thing: SentThing) => sentTitle(thing) || (thing.kind === "link" ? siteOf(thing.url) : t("botPanel.library.photo"));

const fromWhom = ({ by, sender }: SentThing, botName: string) =>
  by === "person" && !sender ? t("botPanel.library.fromYou") : t("botPanel.library.fromName", { name: sender ?? botName });

export function secondLine(thing: SentThing, botName: string): string {
  switch (thing.kind) {
    case "page": return t("documents.kind.html");
    case "document": return kindLabel(thing.document.kind);
    case "link": return thing.title ? siteOf(thing.url) : thing.url;
    case "video": return t("botPanel.library.video");
    case "file": return thing.bytes === undefined ? fromWhom(thing, botName) : formatBytes(thing.bytes);
    default: return fromWhom(thing, botName);
  }
}

function whenSent(at: number, now: number): string {
  const daysAgo = localDay(now) - localDay(at), locale = activeLocale(), date = new Date(at);
  if (daysAgo < 2) return `${new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-daysAgo, "day")}, ${clock(at)}`;
  if (daysAgo < 7) return `${date.toLocaleDateString(locale, { weekday: "long" })}, ${clock(at)}`;
  const isThisYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(locale, { month: "long", day: "numeric", ...(isThisYear ? {} : { year: "numeric" }) });
}

export const writer = ({ by, sender }: SentThing, botName: string): string => sender ?? (by === "person" ? t("chat.you") : botName);

export function sentBy(thing: SentThing, botName: string): string {
  return t("botPanel.library.sent", { who: writer(thing, botName), when: whenSent(thing.at, Date.now()) });
}
