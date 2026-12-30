import type { SteerOutcome } from "../contracts.ts";

interface Steered { text: string; unread?: () => void; accepted: boolean; read: boolean; lost: boolean }

export const answeredButNotHandedBack = () => {};

export const userMessageText = (content: unknown): string => {
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map((part: { text?: unknown }) => (typeof part?.text === "string" ? part.text : "")).join("") : "";
};

export function createSteeredMessages() {
  const held = new Set<Steered>();
  return {
    async deliver(text: string, unread: (() => void) | undefined, send: () => Promise<SteerOutcome>): Promise<SteerOutcome> {
      const message: Steered = { text, unread, accepted: false, read: false, lost: false };
      held.add(message);
      const outcome = await send();
      if (message.lost) return "refused";
      if (outcome === "refused") held.delete(message);
      message.accepted = true;
      return outcome;
    },
    read(text: string): { owedAnswer: boolean } {
      const message = [...held].find((waiting) => !waiting.read && waiting.text === text);
      if (message) message.read = true;
      return { owedAnswer: !message || message.unread !== undefined };
    },
    answered(): void {
      for (const message of held) if (message.read) held.delete(message);
    },
    turnOver(): { handedBack: boolean } {
      const handedBack = held.size > 0;
      for (const message of held) {
        if (message.accepted) message.unread?.();
        else message.lost = true;
      }
      held.clear();
      return { handedBack };
    },
  };
}
