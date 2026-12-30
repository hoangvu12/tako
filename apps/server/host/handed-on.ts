import { z } from "zod";

import { TURN_MODES } from "../../../packages/shared/permissions.ts";
import type { Message } from "../store.ts";

export const handedSchema = z.object({ level: z.enum(TURN_MODES).optional(), request: z.string().optional() });
export type Handed = z.output<typeof handedSchema>;

const startsATurn = (row: Message): boolean => row.role === "user" && row.kind === "text" && !row.steered;

export function turnOf(rows: readonly Message[], row: Message): { start: Message; rows: readonly Message[] } | undefined {
  const at = rows.indexOf(row);
  let last = startsATurn(row) ? at : rows.findLastIndex((one, index) => index <= at && startsATurn(one));
  if (last < 0) return undefined;
  while (rows[last + 1] && startsATurn(rows[last + 1]!)) last += 1;
  let first = last;
  while (first > 0 && startsATurn(rows[first - 1]!)) first -= 1;
  const next = rows.findIndex((one, index) => index > last && startsATurn(one));
  return { start: rows[last]!, rows: rows.slice(first, next < 0 ? undefined : next) };
}

export function handedAt(rows: readonly Message[], row: Message | undefined = rows.at(-1)): Handed {
  const turn = row && turnOf(rows, row);
  if (!turn) return {};
  const { level, request } = turn.start.peerAsk ?? {};
  return { ...(level ? { level } : {}), request: request ?? turn.start.id };
}
