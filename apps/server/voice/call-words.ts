import { appendFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { CallTurn } from "../../../packages/shared/voice-call.ts";

export interface CallPlace {
  threadId: string;
  callId: string;
}

const SAFE_ID = /^[\w-]{1,120}$/;

/** What both sides said on each call, on this computer only. Security: no bot and no engine reads it. */
export interface CallWords {
  /** A turn added again under its id replaces the earlier one. */
  add(place: CallPlace, turn: CallTurn): void;
  read(place: CallPlace): CallTurn[];
  forgetChat(threadId: string): void;
}

export function createCallWords({ dataDir, scrub }: { dataDir: string; scrub(text: string): string }): CallWords {
  const folderOf = (...ids: string[]): string => {
    if (!ids.every((id) => SAFE_ID.test(id))) throw new Error("not a call's place");
    return join(dataDir, "call-words", ...ids);
  };
  return {
    add({ threadId, callId }, turn) {
      mkdirSync(folderOf(threadId), { recursive: true, mode: 0o700 });
      appendFileSync(`${folderOf(threadId, callId)}.jsonl`, `${JSON.stringify({ ...turn, text: scrub(turn.text) })}\n`, { mode: 0o600 });
    },
    read({ threadId, callId }) {
      let lines: string;
      try { lines = readFileSync(`${folderOf(threadId, callId)}.jsonl`, "utf8"); }
      catch { return []; }
      const turns = new Map<string, CallTurn>();
      for (const line of lines.split("\n")) {
        if (!line) continue;
        const turn = JSON.parse(line) as CallTurn;
        turns.set(turn.id, { ...turn, at: turns.get(turn.id)?.at ?? turn.at });
      }
      return [...turns.values()].filter((turn) => turn.text).sort((a, b) => a.at - b.at);
    },
    forgetChat: (threadId) => rmSync(folderOf(threadId), { recursive: true, force: true }),
  };
}
