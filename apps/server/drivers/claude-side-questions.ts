// Claude Code's side questions (/btw, 2.1.353): {type:"control_request", request:{subtype:"side_question", question,
// history:[{question, response}]}} on stdin is answered beside the running turn, from its whole conversation, as a
// control_response whose response.response is the answer; the turn carries on. The CLI first sends
// system/control_request_progress, and refuses with subtype "error" where it cannot answer.
import { randomUUID } from "node:crypto";
import type { SideExchange } from "../contracts.ts";

type Settle = (error: Error | null, answer?: string) => void;

export function claudeSideQuestions(write: (frame: unknown) => Promise<boolean>) {
  const pending = new Map<string, Settle>();
  return {
    ask(question: string, history: readonly SideExchange[], signal: AbortSignal): Promise<string> {
      const id = randomUUID();
      return new Promise<string>((resolve, reject) => {
        const settle: Settle = (error, answer) => {
          if (!pending.delete(id)) return;
          signal.removeEventListener("abort", onAbort);
          if (error) reject(error);
          else resolve(answer!);
        };
        const onAbort = () => settle(new Error("side question aborted"));
        pending.set(id, settle);
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, { once: true });
        void write({ type: "control_request", request_id: id, request: { subtype: "side_question", question, history } })
          .then((sent) => { if (!sent) settle(new Error("side question not delivered")); });
      });
    },
    /** Consumes a side question's progress or answer; false for every other frame. */
    frame(o: any): boolean {
      const id = o?.type === "control_response" ? o.response?.request_id : o?.type === "system" && o.subtype === "control_request_progress" ? o.request_id : undefined;
      const settle = typeof id === "string" ? pending.get(id) : undefined;
      if (!settle) return false;
      if (o.type === "system") return true;
      const answer = o.response.response?.response;
      if (o.response.subtype === "success" && typeof answer === "string" && answer.trim()) settle(null, answer);
      else settle(new Error(typeof o.response.error === "string" ? o.response.error.slice(0, 160) : "no answer"));
      return true;
    },
    close(): void {
      for (const settle of [...pending.values()]) settle(new Error("session closed"));
    },
  };
}
