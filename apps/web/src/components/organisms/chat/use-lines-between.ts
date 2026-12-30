import { use, useMemo } from "react";
import { statusActivity } from "@/lib/activity-runs";
import { eventOf, linesInARow, type EventLine, type LinePlace } from "@/lib/event-of";
import { threadMail } from "@/lib/peer-message";
import { stepsSaidByTheirLines } from "@/lib/steps-said-by-lines";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";
import { FoldedNoticesContext } from "./FailedReplyCard";
import { hiddenChatRow } from "./hidden-chat-row";

export interface LinesBetween {
  drawsNothing: ReadonlySet<string>;
  isLine: (message: Message) => boolean;
  runFrom: (message: Message) => { line: EventLine; rows: Message[] } | null;
}

export function useLinesBetween(rows: readonly Message[], place: LinePlace): LinesBetween {
  const { botId, showToolCalls } = useChatRows();
  const folded = use(FoldedNoticesContext);
  return useMemo(() => {
    const opened = new Set(rows.flatMap((row) => row.opened ? [row.opened.threadId] : []));
    const isSaidByItsOpenedLine = (row: Message) => {
      const mail = threadMail(row, place);
      return mail?.kind === "result" && opened.has(mail.threadId);
    };
    const saidByTheirLines = stepsSaidByTheirLines(rows);
    const isSaidByACard = (row: Message) => statusActivity(row)?.kind === "notice" && Boolean(row.tool?.setup || row.tool?.rescue || folded.has(row.id));
    const drawsNothing = new Set(rows.filter((row) => hiddenChatRow(row, botId, showToolCalls) || isSaidByItsOpenedLine(row) || saidByTheirLines.has(row.id) || isSaidByACard(row)).map((row) => row.id));
    const lineOf = new Map(rows.map((row) => [row.id, drawsNothing.has(row.id) ? null : eventOf(row, place)] as const));
    const runs = linesInARow(rows, (row) => {
      if (drawsNothing.has(row.id)) return "skip";
      const line = lineOf.get(row.id) ?? null;
      return showToolCalls && line?.group?.kind === "messages" ? null : line;
    });
    for (const [row, run] of runs) if (run === "joined") drawsNothing.add(row.id);
    return {
      drawsNothing,
      isLine: (message) => Boolean(lineOf.get(message.id)),
      runFrom: (message) => {
        const run = runs.get(message);
        return run && run !== "joined" ? run : null;
      },
    };
  }, [rows, botId, showToolCalls, place, folded]);
}
