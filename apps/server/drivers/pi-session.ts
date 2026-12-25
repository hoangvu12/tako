import { existsSync } from "node:fs";

import type { SendTurnInput } from "../contracts.ts";
import { recoveryPromptFor } from "../resume-recovery.ts";

export class PiRpcRefusalError extends Error {}

interface PiSessionRpc {
  send: (command: Record<string, unknown>) => void;
  awaitResponse: (command: string, timeoutMs?: number) => Promise<unknown>;
  sayIfSlow: <T>(answer: Promise<T>) => Promise<T>;
}

export interface PiSession {
  opened: boolean;
  file: string | null;
  textToSend: string;
  rebuilt: boolean;
}

async function command(rpc: PiSessionRpc, message: { type: string; sessionPath?: string }): Promise<void> {
  const answer = rpc.awaitResponse(message.type, Infinity);
  rpc.send(message);
  const reply = await rpc.sayIfSlow(answer) as { cancelled?: boolean } | undefined;
  if (reply?.cancelled) throw new PiRpcRefusalError(`pi ${message.type} was cancelled`);
}

async function reopened(rpc: PiSessionRpc, sessionPath: string): Promise<boolean> {
  // pi 1.11.0 answers success for a missing session file and opens an empty session there.
  if (!existsSync(sessionPath)) return false;
  try {
    await command(rpc, { type: "switch_session", sessionPath });
    return true;
  } catch (error) {
    if (error instanceof PiRpcRefusalError) return false;
    throw error;
  }
}

export async function reopenOrRebuildPiSession(rpc: PiSessionRpc, turn: SendTurnInput): Promise<PiSession> {
  const saved = typeof turn.resumeCursor === "string" ? turn.resumeCursor : null;
  const session: PiSession = { opened: false, file: null, textToSend: turn.text, rebuilt: false };
  try {
    if (saved && await reopened(rpc, saved)) return { ...session, opened: true, file: saved };
    if (saved && turn.compact) return session;
    if (saved) {
      const recovery = recoveryPromptFor({ recoveryText: turn.recoveryText, currentText: turn.text, failure: "before-accept" });
      session.textToSend = recovery.text;
      session.rebuilt = recovery.replayed;
    }
    await command(rpc, { type: "new_session" });
    const state = rpc.awaitResponse("get_state");
    rpc.send({ type: "get_state" });
    session.file = (await state as { sessionFile?: string } | undefined)?.sessionFile ?? null;
    session.opened = true;
  } catch {}
  return session;
}
