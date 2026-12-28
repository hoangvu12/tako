import { randomUUID } from "node:crypto";
import type { Writable } from "node:stream";

const CONFIRM_MS = 3_000;

interface RunningTurn {
  stopRequested?: boolean | "reply-sent";
  awaitingInit?: boolean;
}

interface RunningSession {
  turn: RunningTurn | null;
  sawInit: boolean;
  child: { stdin: Writable };
}

/** The interrupted turn's own result follows, and the session takes the next prompt:
 * https://code.claude.com/docs/en/agent-sdk/python
 * Claude Code 2.1.358 drops an interrupt sent before the turn's `init`. */
export async function interruptClaudeTurn(session: RunningSession, promptWritten: () => Promise<unknown> | undefined, kill: () => void): Promise<void> {
  const { turn, child: { stdin } } = session;
  if (!turn || turn.stopRequested) return;
  turn.stopRequested = "reply-sent";
  setTimeout(() => { if (session.turn === turn) kill(); }, CONFIRM_MS).unref();
  await Promise.resolve().then(promptWritten);
  while (session.turn === turn && (!session.sawInit || turn.awaitingInit)) await new Promise((wake) => setTimeout(wake, 5));
  if (session.turn === turn && stdin.writable) stdin.write(`${JSON.stringify({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } })}\n`);
}
