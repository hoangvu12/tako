// Claude Code 2.1.353 (/btw) answers a side_question control_request beside the running turn, from its whole
// conversation, while the turn carries on. A `control_cancel_request` with the same request_id withdraws a question
// still open.
import { randomUUID } from "node:crypto";
import type { SideExchange } from "../contracts.ts";

type Settle = (error: Error | null, answer?: string) => void;

const isStockAnswer = (response: { synthetic?: unknown } | undefined) => response?.synthetic === true;

export function claudeSideQuestions(write: (frame: unknown) => Promise<boolean>) {
  const pending = new Map<string, Settle>();
  const withdrawn = new Set<string>();
  return {
    ask(question: string, history: readonly SideExchange[], signal: AbortSignal, messageUuid?: string): Promise<string> {
      const id = randomUUID();
      return new Promise<string>((resolve, reject) => {
        const settle: Settle = (error, answer) => {
          if (!pending.delete(id)) return;
          signal.removeEventListener("abort", onAbort);
          if (error) reject(error);
          else resolve(answer!);
        };
        const onAbort = () => {
          if (!pending.has(id)) return;
          withdrawn.add(id);
          void write({ type: "control_cancel_request", request_id: id });
          settle(new Error("side question aborted"));
        };
        pending.set(id, settle);
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
        void write({ type: "control_request", request_id: id, request: { subtype: "side_question", question, history, ...(messageUuid ? { message_uuid: messageUuid } : {}) } })
          .then((sent) => { if (!sent) settle(new Error("side question not delivered")); });
      });
    },
    consumes(o: any): boolean {
      const id = o?.type === "control_response" ? o.response?.request_id : o?.type === "system" && o.subtype === "control_request_progress" ? o.request_id : undefined;
      if (typeof id !== "string") return false;
      if (withdrawn.has(id)) {
        if (o.type === "control_response") withdrawn.delete(id);
        return true;
      }
      const settle = pending.get(id);
      if (!settle) return false;
      if (o.type === "system") return true;
      const answer = o.response.response?.response;
      if (o.response.subtype === "success" && isStockAnswer(o.response.response)) settle(new Error("the engine gave a stock answer"));
      else if (o.response.subtype === "success" && typeof answer === "string" && answer.trim()) settle(null, answer);
      else settle(new Error(typeof o.response.error === "string" ? o.response.error.slice(0, 160) : "no answer"));
      return true;
    },
    close(): void {
      for (const settle of pending.values()) settle(new Error("session closed"));
    },
  };
}
