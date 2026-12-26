// The receipt is written in the same SQLite transaction as the command's own rows, so only synchronous writes to this
// database belong in `apply`. Files, provider calls, caches and broadcasts are not transactional: prepare replay-safe files
// before and publish after. A receipt does not make external side effects exactly-once.
import { withCommandReceipt } from "./message-db.ts";

export interface Command {
  /** Stable, dotted name of the mutation: "digest.append", "hook.ingest". */
  kind: string;
  /** Idempotency key within the kind, a turn id, a tool_use_id, a ticket. */
  key: string;
}

/** A repeat returns the stored result without calling `apply`; results must be JSON (`undefined` is stored as `null`). */
export function runCommand<T>(command: Command, apply: () => T, now: () => number = Date.now): T {
  const { result } = withCommandReceipt(
    command.kind,
    command.key,
    () => JSON.stringify(apply() ?? null),
    now(),
  );
  return JSON.parse(result) as T;
}
