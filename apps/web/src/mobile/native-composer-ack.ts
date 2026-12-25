export const COMPOSER_ACK_MS = 400;

export type ComposerAck = { shown: boolean; reason?: string };

export function composerHandoff(now: () => number = () => performance.now()) {
  let wanted = false;
  let askedAt = 0;
  let confirmed = false;
  let refused: string | null = null;
  return {
    want(next: boolean): void {
      if (next === wanted) return;
      wanted = next;
      confirmed = false;
      refused = null;
      askedAt = now();
    },
    ack(answer: ComposerAck): void {
      if (!wanted || refused) return;
      if (answer.shown) confirmed = true;
      else { confirmed = false; refused = answer.reason ?? "not drawn"; }
    },
    recheck(): void {
      confirmed = false;
      refused = null;
      askedAt = now();
    },
    native(): boolean {
      if (!wanted || refused) return false;
      if (!confirmed && now() - askedAt > COMPOSER_ACK_MS) refused = "no answer";
      return !refused;
    },
    pageHidden(): boolean {
      return wanted && confirmed && !refused;
    },
    pending(): boolean {
      return wanted && !confirmed && !refused;
    },
    refusal(): string | null {
      return refused;
    },
  };
}
