import type { ServerResponse } from "node:http";

import type { RuntimeEvent } from "../contracts.ts";
import { SEND_MESSAGE_PATH } from "../drivers/agents-send-message-tool.ts";
import { sendCall, type SentMessage } from "../harness/status-calls.ts";
import type { json as sendJson } from "../harness/http.ts";
import { PASS } from "../routes/table.ts";

export const UNDELIVERED_NOTE = "[Takodachi: your last reply was written outside send_message, so the person never saw it. If they are owed it and your last send did not say it, send it now with send_message; otherwise send nothing.]";

export type SendOutcome = "posted" | "private" | "repeated" | "stopped" | "capped" | "refused";

export const ROOM_SENDS_PER_TURN = 3;

const RESULTS: Record<SendOutcome | "lost", { text: string; isError?: true }> = {
  posted: { text: "Sent." },
  private: { text: "Sent privately to your person." },
  capped: { text: `Not sent: a turn in a room sends at most ${ROOM_SENDS_PER_TURN} messages. End your turn.`, isError: true },
  refused: { text: "Not sent: this room can't reach your person privately. Ask them to open their own chat with you.", isError: true },
  repeated: { text: "Not sent again: the chat already shows this message." },
  stopped: { text: "Not sent: the person stopped this turn.", isError: true },
  lost: { text: "Not sent: nothing reached the chat.", isError: true },
};

interface Turn {
  turnId?: string;
  recovery: boolean;
  outcomes: { text: string; outcome: SendOutcome }[];
  privateText: string;
  endSent: boolean;
  sentAny: boolean;
  delivered: number;
  endCall?: string;
  endArmed: boolean;
  heldForBackground: boolean;
  woken: boolean;
  startedItems: Set<string>;
  interrupted: boolean;
}

export interface TurnSendsDeps {
  publishUnreported(threadId: string, sent: SentMessage): void;
  sendCap?(threadId: string): number | undefined;
  interrupt(threadId: string): void;
  backgroundRunning(threadId: string): boolean;
  log?: (line: string) => void;
}

const fresh = (turnId: string | undefined, recovery: boolean, delivered = 0): Turn =>
  ({ turnId, recovery, outcomes: [], privateText: "", endSent: false, sentAny: false, delivered, endArmed: false, heldForBackground: false, woken: false, startedItems: new Set(), interrupted: false });

const endsTurn = (title: string | undefined, input: unknown) => { const send = sendCall(title, input); return send.kind === "send" && send.endTurn; };

const replyStayedPrivate = (turn: Turn) => !turn.endArmed && !turn.endSent && turn.privateText.trim() !== "";

const subagentsOwn = (event: RuntimeEvent) => event.subagentId !== undefined && event.itemId !== event.subagentId;

const startsModelStep = (event: RuntimeEvent, startedItems: ReadonlySet<string>) => event.type === "content.delta" || event.type === "item.started" ||
  (event.type === "turn.progress" && (event.itemId === undefined || !startedItems.has(event.itemId))) ||
  (event.type === "item.completed" && (event.itemType === "assistant_text" || event.itemType === "assistant_image"));

export function createTurnSends(deps: TurnSendsDeps) {
  const turns = new Map<string, Turn>();
  const resuming = new Set<string>();
  const owed = new Set<string>();
  const log = deps.log ?? ((line: string) => console.info(line));
  const turnOf = (threadId: string) => turns.get(threadId) ?? turns.set(threadId, fresh(undefined, false)).get(threadId)!;
  const take = (threadId: string, text: string): SendOutcome | undefined => {
    const outcomes = turns.get(threadId)?.outcomes ?? [];
    const index = outcomes.findIndex((one) => one.text === text);
    return index < 0 ? undefined : outcomes.splice(index, 1)[0]!.outcome;
  };

  const deliver = (threadId: string, sent: SentMessage) => {
    let outcome = take(threadId, sent.text);
    if (!outcome) {
      deps.publishUnreported(threadId, sent);
      outcome = take(threadId, sent.text);
    }
    return RESULTS[outcome ?? "lost"];
  };

  const arm = (turn: Turn, threadId: string) => {
    turn.endArmed = true;
    turn.heldForBackground = deps.backgroundRunning(threadId);
    turn.woken = false;
  };
  const disarm = (turn: Turn) => {
    turn.endCall = undefined;
    turn.endArmed = false;
    turn.heldForBackground = false;
    turn.woken = false;
  };
  const stopsModel = (turn: Turn, threadId: string, event: RuntimeEvent) => {
    if (!turn.endArmed || turn.interrupted || !startsModelStep(event, turn.startedItems)) return false;
    if (turn.heldForBackground && (turn.woken || !deps.backgroundRunning(threadId))) {
      disarm(turn);
      return false;
    }
    return true;
  };

  return {
    mark(event: RuntimeEvent): RuntimeEvent {
      const { threadId } = event;
      if (event.type === "turn.started") {
        const prior = turns.get(threadId);
        turns.set(threadId, fresh(event.turnId, resuming.delete(threadId), prior?.turnId !== undefined && prior.turnId === event.turnId ? prior.delivered : 0));
        return event;
      }
      const turn = turns.get(threadId);
      if (!turn || (turn.turnId && event.turnId && turn.turnId !== event.turnId)) return event;
      if (event.type === "turn.completed") return turn.interrupted && !event.ok ? { ...event, ok: true, stopReason: "end_turn" } : event;
      if (event.type === "subagent.completed" || (event.type === "item.completed" && event.itemType === "tool" && event.backgroundEnded)) {
        turn.woken = true;
        return event;
      }
      if (subagentsOwn(event)) return event;
      if (stopsModel(turn, threadId, event)) {
        turn.interrupted = true;
        deps.interrupt(threadId);
        return event;
      }
      if (event.type === "item.started" && event.itemId !== undefined) turn.startedItems.add(event.itemId);
      if (event.type === "item.started" && event.itemType === "tool" && turn.endCall === undefined && endsTurn(event.title, event.input)) {
        turn.endCall = event.itemId ?? "";
        if (!event.itemId) arm(turn, threadId);
      } else if (!turn.endArmed && event.type === "item.completed" && event.itemType === "tool" && event.itemId === turn.endCall) {
        arm(turn, threadId);
      }
      return event;
    },
    isEndSendStopError(event: RuntimeEvent): boolean {
      return event.type === "runtime.error" && turns.get(event.threadId)?.interrupted === true;
    },
    steered(threadId: string): void {
      const turn = turns.get(threadId);
      if (turn) turn.woken = true;
    },
    stopsAfterPostToolUse(payload: Record<string, unknown>): boolean {
      return endsTurn(typeof payload.tool_name === "string" ? payload.tool_name : undefined, payload.tool_input);
    },
    tool(threadId: string): void {
      const turn = turnOf(threadId);
      turn.privateText = "";
      turn.endSent = false;
    },
    privateText(threadId: string, text: string): void {
      turnOf(threadId).privateText += text;
    },
    admits(threadId: string): boolean {
      const cap = deps.sendCap?.(threadId);
      return cap === undefined || turnOf(threadId).delivered < cap;
    },
    landed(threadId: string, sent: { text: string; endTurn?: boolean }, outcome: SendOutcome): void {
      const turn = turnOf(threadId);
      turn.outcomes.push({ text: sent.text, outcome });
      if (outcome === "stopped" || outcome === "capped" || outcome === "refused") return;
      if (outcome === "posted" || outcome === "private") {
        turn.sentAny = true;
        turn.delivered += 1;
      }
      if (sent.endTurn) turn.endSent = true;
    },
    endedNeedingResume(threadId: string, engine: string): boolean {
      const turn = turns.get(threadId);
      if (!turn) return false;
      if (turn.recovery) {
        log(`reply delivery: ${engine} ${turn.sentAny ? "recovered after the resume" : "sent nothing after the resume"}`);
        return false;
      }
      const missed = replyStayedPrivate(turn);
      if (missed) log(`reply delivery: ${engine} ended with its reply private; resuming once`);
      return missed;
    },
    resumeOnce(threadId: string, resume: { busy: () => boolean; start: (note: string) => Promise<unknown> }): void {
      owed.add(threadId);
      setTimeout(() => {
        if (resume.busy()) {
          owed.delete(threadId);
          return;
        }
        resuming.add(threadId);
        resume.start(UNDELIVERED_NOTE).catch((error) => {
          resuming.delete(threadId);
          console.warn(`resume turn: ${String(error)}`);
        }).finally(() => owed.delete(threadId));
      }, 400).unref?.();
    },
    owesResume: (threadId: string) => owed.has(threadId),
    deliver,
    async route(ctx: { method: string; path: string; res: ServerResponse; json: typeof sendJson; threadId: string; readBody: () => Promise<unknown> }): Promise<typeof PASS | void> {
      if (ctx.method !== "POST" || ctx.path !== SEND_MESSAGE_PATH) return PASS;
      const body = await ctx.readBody().catch(() => null) as Record<string, unknown> | null;
      if (typeof body?.text !== "string" || !body.text.trim()) return void ctx.json(ctx.res, 400, { error: "text must be the message to send." });
      return void ctx.json(ctx.res, 200, deliver(ctx.threadId, { text: body.text, endTurn: body.end_turn === true, ...(body.to === "dm" ? { privately: true as const } : {}) }));
    },
  };
}

export type TurnSends = ReturnType<typeof createTurnSends>;
