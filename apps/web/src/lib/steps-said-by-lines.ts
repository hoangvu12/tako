import { bareToolName } from "@/lib/tool-call-view";
import type { Message } from "@/state/store";

const LINES_OF_STEPS = {
  message_bot: (row: Message) => row.toBot !== undefined,
  start_thread: (row: Message) => row.opened !== undefined || row.threadRef !== undefined,
};

const LINES = Object.entries(LINES_OF_STEPS);

export function stepsSaidByTheirLines(rows: readonly Message[]): Set<string> {
  const said = new Set<string>();
  const withoutLine = new Map<string, Message[]>(LINES.map(([name]) => [name, []]));
  for (const row of rows) {
    const steps = row.tool && withoutLine.get(bareToolName(row.tool.name));
    if (steps) {
      if (row.tool!.ok === undefined) said.add(row.id);
      if (row.tool!.ok !== false) steps.push(row);
      continue;
    }
    for (const [name, isItsLine] of LINES) {
      if (!isItsLine(row)) continue;
      const waiting = withoutLine.get(name)!, at = waiting.findLastIndex(({ turnId }) => row.turnId === undefined || turnId === row.turnId);
      if (at >= 0) said.add(waiting.splice(at, 1)[0]!.id);
    }
  }
  return said;
}
