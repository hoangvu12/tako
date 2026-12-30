import { newId, type RequestOutcome } from "../contracts.ts";
import type { OwnTool } from "../../../packages/shared/mcp-name.ts";
import type { AskQuestion } from "../../../packages/shared/ask-question.ts";

interface Ask { id: string; tool: string; summary: string; grant?: string; sendKey?: string; input?: unknown; ownTool?: OwnTool }
type Source = "user" | "timeout" | "system";

interface Card {
  kind: "permission" | "question";
  ask: Ask;
  finish(source: Source, decision?: { allowed?: boolean; always?: boolean; message?: string }): void;
}

export interface ChatToolAnswer {
  allowed: boolean;
  why?: string;
}

export function createChatToolApproval(options: {
  signal: AbortSignal;
  open(ask: Ask): void;
  resolved(ask: Ask, allowed: boolean, source: Source): void;
  openQuestion(ask: Ask, questions: AskQuestion[]): void;
  resolvedQuestion(ask: Ask, answered: boolean, source: Source): void;
  granted?: Set<string>;
  timeoutMs?: number;
}) {
  const pending = new Map<string, Card>();
  let closed = false;
  const covered = (grant?: string): boolean => grant !== undefined && options.granted?.has(grant) === true;
  return {
    covered,
    ask(tool: string, summary: string, { grant, ...more }: Omit<Ask, "id" | "tool" | "summary"> = {}): Promise<ChatToolAnswer> {
      if (closed || options.signal.aborted) return Promise.resolve({ allowed: false });
      if (covered(grant)) return Promise.resolve({ allowed: true });
      const ask: Ask = { id: newId(), tool, summary, ...more, ...(grant !== undefined && options.granted ? { grant } : {}) };
      return new Promise((resolve) => {
        let timer: ReturnType<typeof setTimeout>;
        const card: Card = {
          kind: "permission",
          ask,
          finish(source, decision) {
            if (!pending.delete(ask.id)) return;
            clearTimeout(timer);
            options.signal.removeEventListener("abort", abort);
            const allowed = decision?.allowed === true;
            if (allowed && decision?.always && ask.grant !== undefined) options.granted?.add(ask.grant);
            options.resolved(ask, allowed, source);
            resolve({ allowed, ...(!allowed && decision?.message ? { why: decision.message } : {}) });
          },
        };
        const abort = () => card.finish("system");
        timer = setTimeout(() => card.finish("timeout"), options.timeoutMs ?? 15 * 60_000);
        timer.unref?.();
        pending.set(ask.id, card);
        options.signal.addEventListener("abort", abort, { once: true });
        options.open(ask);
      });
    },
    question(tool: string, summary: string, questions: AskQuestion[]): Promise<string | null> {
      if (closed || options.signal.aborted) return Promise.resolve(null);
      const ask = { id: newId(), tool, summary };
      return new Promise((resolve) => {
        const card: Card = {
          kind: "question",
          ask,
          finish(source, decision) {
            if (!pending.delete(ask.id)) return;
            options.signal.removeEventListener("abort", abort);
            // A timeout or abort resolves null: no system note may occupy the slot the model reads as the person's words.
            const reply = decision?.message || null;
            options.resolvedQuestion(ask, reply !== null, source);
            resolve(reply);
          },
        };
        const abort = () => card.finish("system");
        pending.set(ask.id, card);
        options.signal.addEventListener("abort", abort, { once: true });
        options.openQuestion(ask, questions);
      });
    },
    answer(id: string, behavior: "allow" | "deny" | "answer", message?: string, always?: boolean): RequestOutcome {
      const card = pending.get(id);
      if (!card || options.signal.aborted) return "unavailable";
      if (behavior === "deny") {
        card.finish("user", card.kind === "permission" ? { message } : undefined);
        return "rejected";
      }
      if (card.kind === "permission") {
        // An answer is not a permission: only allow or deny settles it.
        if (behavior !== "allow") return "unavailable";
        card.finish("user", { allowed: true, always: always === true });
        return "allowed-once";
      }
      if (behavior === "answer" && typeof message === "string" && message.trim()) {
        card.finish("user", { message });
        return "answered";
      }
      return "unavailable";
    },
    close() {
      closed = true;
      for (const card of pending.values()) card.finish("system");
    },
  };
}
