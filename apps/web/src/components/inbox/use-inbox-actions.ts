import { useCallback } from "react";
import type { InboxRow } from "../../../../../packages/shared/inbox";
import { openThread, useStore } from "@/state/store";
import { reportFailedAnswer } from "@/state/failed-answers";
import { doneInboxRow, keepUnsentWords, openInbox, readInboxRow, refreshInbox, settleInboxRow } from "@/state/inbox";
import type { CardResponse } from "@/lib/card-answer";
import { closeResponse, type QuickAction } from "./inbox-view";

export function useInboxActions() {
  const { state, dispatch } = useStore();

  const answer = useCallback((row: InboxRow, response: CardResponse, note = ""): void => {
    const { threadId } = row.origin;
    if (!row.card?.requestId) return;
    readInboxRow(row);
    keepUnsentWords(row.id, "");
    const reopen = settleInboxRow(row);
    dispatch({ type: "decideRequest", threadId, requestId: row.card.requestId, behavior: response.behavior, ...(response.message ? { message: response.message } : {}),
      onError: () => {
        keepUnsentWords(row.id, note);
        reopen();
        const request = { botId: row.from.botId, name: row.from.name, threadId, messageId: row.id };
        reportFailedAnswer({ ...request, inInbox: true });
        void refreshInbox();
      } });
  }, [dispatch]);

  const openInChat = useCallback((row: InboxRow) => {
    readInboxRow(row);
    const { botId, threadId, messageId } = row.origin;
    openThread(dispatch, { botId, threadId }, state);
    dispatch({ type: "focusMessage", threadId, messageId });
  }, [state, dispatch]);

  const run = useCallback((row: InboxRow, action: QuickAction) => {
    if (action === "allow" || action === "deny") answer(row, { behavior: action });
    else if (action === "close") answer(row, closeResponse(row));
    else if (action === "done") doneInboxRow(row);
    else if (action === "open") openInChat(row);
    else { readInboxRow(row); openInbox(dispatch, { reading: row.id }); }
  }, [answer, openInChat, dispatch]);

  const askerOf = (row: InboxRow) => (row.from.botId ? state.bots.find((bot) => bot.id === row.from.botId) : undefined);

  return { run, answer, openInChat, askerOf };
}
