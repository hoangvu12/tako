import { use, useMemo } from "react";
import { statusActivity, type TranscriptItem } from "@/lib/activity-runs";
import { eventOf, linesInARow, type EventLine, type LinePlace } from "@/lib/event-of";
import { threadMail } from "@/lib/peer-message";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { FoldedNoticesContext } from "./FailedReplyCard";
import { hiddenChatRow } from "./hidden-chat-row";

export interface LinesBetween {
  drawsNothing: ReadonlySet<string>;
  isLine: (message: Message) => boolean;
  runFrom: (message: Message) => { line: EventLine; rows: Message[] } | null;
}

export function useLinesBetween(items: readonly TranscriptItem[], place: LinePlace): LinesBetween {
  const { botId, showToolCalls } = useChatRows();
  const folded = use(FoldedNoticesContext);
  return useMemo(() => {
    const rows = items.flatMap((item) => item.kind === "message" ? [item.message] : []);
    const opened = new Set(rows.flatMap((row) => row.opened ? [row.opened.threadId] : []));
    const isSaidByItsOpenedLine = (row: Message) => {
      const mail = threadMail(row, place);
      return mail?.kind === "result" && opened.has(mail.threadId);
    };
    const isSaidByACard = (row: Message) => statusActivity(row)?.kind === "notice" && Boolean(row.tool?.setup || row.tool?.rescue || folded.has(row.id));
    const drawsNothing = new Set(rows.filter((row) => hiddenChatRow(row, botId, showToolCalls) || isSaidByItsOpenedLine(row) || isSaidByACard(row)).map((row) => row.id));
    const lineOf = new Map(rows.map((row) => [row.id, drawsNothing.has(row.id) ? null : eventOf(row, place)] as const));
    const runs = linesInARow(rows, (row) => drawsNothing.has(row.id) ? "skip" : lineOf.get(row.id) ?? null);
    for (const [row, run] of runs) if (run === "joined") drawsNothing.add(row.id);
    return {
      drawsNothing,
      isLine: (message) => Boolean(lineOf.get(message.id)),
      runFrom: (message) => {
        const run = runs.get(message);
        return run && run !== "joined" ? run : null;
      },
    };
  }, [items, botId, showToolCalls, place, folded]);
}
