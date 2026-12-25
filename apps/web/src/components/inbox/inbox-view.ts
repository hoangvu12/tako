import type { InboxRow, InboxView } from "../../../../../packages/shared/inbox";
import { liveCardKind } from "../../../../../packages/shared/live-approval";
import { t } from "@/lib/i18n";
import { dismissResponse, type CardResponse } from "@/lib/card-answer";

/** The inbox as one list, newest first: what waits on the person and their news; a settled line is read from where it
 * came, not listed again. */
export const listedRows = (view: InboxView | null): InboxRow[] => (view?.rows ?? []).filter((row) => row.tab !== "done").sort((a, b) => b.at - a.at);

/** What the Inbox row counts: every line waiting on the person, and news they have not read. */
export const waitingCount = (view: InboxView | null): number => (view?.rows ?? []).filter((row) => row.tab === "needs-you" || (row.tab === "info" && row.unread)).length;

/** Who a line is from, and for whom when a bot was working for another. */
export function senderLabel(row: Pick<InboxRow, "from" | "workingFor">): string {
  const name = row.from.name;
  return row.workingFor ? t("inbox.workingFor", { name, other: row.workingFor.name }) : name;
}

/** The conversation a line came from, when its subject doesn't already say it. */
export const placeOf = (row: Pick<InboxRow, "kind" | "origin">): string | null => (row.kind !== "message" && row.origin.title ? t("inbox.in", { title: row.origin.title }) : null);

/** What an ask asks: an approval, a question, or something to review where it was asked; null for anything else or an
 * ask already settled. */
export const askOf = (row: InboxRow) => (row.kind === "ask" && row.tab === "needs-you" ? liveCardKind(row.card) : null);

/** The subject a row shows after its sender: what kind of line it is, or the conversation a message came from. */
export function subjectOf(row: InboxRow): string {
  if (row.kind === "ask") return row.card?.tool ? t("inbox.subject.approval") : row.card?.requestType === "question" || row.card?.questionRequest ? t("inbox.subject.question") : row.card?.title || t("inbox.subject.approval");
  if (row.kind === "result") return t("inbox.subject.result");
  if (row.kind === "notice") return t("inbox.subject.notice");
  return row.origin.title;
}

/** What closing a question without an answer sends; an approval closes as a deny. */
export const closeResponse = (row: InboxRow): CardResponse => dismissResponse(row.card ?? {});

export type QuickAction = "allow" | "deny" | "reply" | "close" | "done" | "open";

/** The actions a row offers on hover or focus, the ask's own answer first. */
export function quickActions(row: InboxRow): QuickAction[] {
  const ask = askOf(row);
  if (ask === "approval") return ["allow", "deny", "reply"];
  if (ask === "question") return ["reply", "close"];
  if (ask === "review") return ["open"];
  if (row.tab === "info") return ["done", "open"];
  return ["open"];
}
