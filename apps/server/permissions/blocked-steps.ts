import { randomBytes } from "node:crypto";

import type { StoppedRule } from "./decide.ts";

export interface BlockedStep {
  step: string;
  held: string;
  rule: StoppedRule;
}

export interface BlockedSteps {
  add(botId: string, blocked: BlockedStep): string;
  askThePerson(asking: { botId: string; threadId: string }, id: string): boolean;
  takeAsked(asking: { botId: string; threadId: string }, step: string): BlockedStep | undefined;
}

const KEPT_PER_BOT = 50;

export function createBlockedSteps(): BlockedSteps {
  const byBot = new Map<string, Map<string, BlockedStep & { askedIn?: string }>>();
  const of = (botId: string) => {
    const known = byBot.get(botId) ?? new Map<string, BlockedStep & { askedIn?: string }>();
    byBot.set(botId, known);
    return known;
  };
  return {
    add(botId, blocked) {
      const known = of(botId);
      const id = randomBytes(4).toString("hex");
      known.set(id, { ...blocked });
      if (known.size > KEPT_PER_BOT) known.delete(known.keys().next().value!);
      return id;
    },
    askThePerson({ botId, threadId }, id) {
      const blocked = of(botId).get(id);
      if (!blocked) return false;
      blocked.askedIn = threadId;
      return true;
    },
    takeAsked({ botId, threadId }, step) {
      const known = of(botId);
      for (const [id, { askedIn, ...blocked }] of known) {
        if (askedIn !== threadId || blocked.step !== step) continue;
        known.delete(id);
        return blocked;
      }
      return undefined;
    },
  };
}
