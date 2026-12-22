import { useCallback } from "react";
import type { InboxRow, InboxView } from "../../../../../packages/shared/inbox";
import { openThread, useStore } from "@/state/store";
import { reportFailedAnswer } from "@/state/failed-answers";
import { doneInboxRow, keepUnsentWords, openInbox, readInboxRow, refreshInbox, settleInboxRow } from "@/state/inbox";
import type { CardResponse } from "@/lib/card-answer";
import { useAnswerFailed } from "@/lib/use-answer-failed";
import { answerThread, closeResponse, type QuickAction } from "./inbox-view";

/** What a row's buttons do. An ask is answered through its copy's card here, which answers the card where it was asked,
 * as its buttons in the chat do; a line of news is done, or opened where it came from. */
export function useInboxActions(view: InboxView | null) {
  const { state, dispatch } = useStore();
  const answerFailed = useAnswerFailed();

  /** False when the line has no card to answer through, so nothing was sent. */
  const answer = useCallback((row: InboxRow, response: CardResponse, { note = "", showInCard }: { note?: string; showInCard?: () => void } = {}): boolean => {
    const threadId = answerThread(view, row);
    if (!threadId || !row.card?.requestId) return false;
    readInboxRow(row);
    keepUnsentWords(row.id, "");
    dispatch({ type: "decideRequest", threadId, requestId: row.card.requestId, behavior: response.behavior, ...(response.message ? { message: response.message } : {}),
      onError: () => {
        keepUnsentWords(row.id, note);
        const request = { botId: row.from.botId, name: row.from.name, threadId, messageId: row.id };
        if (showInCard) answerFailed(request, showInCard);
        else reportFailedAnswer({ ...request, inInbox: true });
        void refreshInbox();
      } });
    return true;
  }, [view, dispatch, answerFailed]);

  const openInChat = useCallback((row: InboxRow) => {
    readInboxRow(row);
    const target = row.origin ? { botId: row.origin.botId, threadId: row.origin.threadId, messageId: row.origin.messageId }
      : view?.threadId && view.botId ? { botId: view.botId, threadId: view.threadId, messageId: row.id } : null;
    if (!target) return;
    openThread(dispatch, { botId: target.botId, threadId: target.threadId }, state);
    if (target.messageId) dispatch({ type: "focusMessage", threadId: target.threadId, messageId: target.messageId });
  }, [view, state, dispatch]);

  const run = useCallback((row: InboxRow, action: QuickAction) => {
    if (action === "allow" || action === "deny") { if (answer(row, { behavior: action })) settleInboxRow(row); }
    else if (action === "close") { if (answer(row, closeResponse(row))) settleInboxRow(row); }
    else if (action === "done") doneInboxRow(row);
    else if (action === "open") openInChat(row);
    else { readInboxRow(row); openInbox({ reading: row.id }); }
  }, [answer, openInChat]);

  /** The bot a line is from: its face leads the line's card and its colour is on the card's answer. None for a teammate's line. */
  const askerOf = (row: InboxRow) => (row.from.botId ? state.bots.find((bot) => bot.id === row.from.botId) : undefined);
  const colorOf = (row: InboxRow) => askerOf(row)?.color;

  return { run, answer, openInChat, colorOf, askerOf };
}
