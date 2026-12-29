import { isOnlyStop } from "../../../packages/shared/call-consent.ts";

interface Turn {
  id: string;
  text: string;
  maybeEchoChars: number;
  taken: number;
  isAnswered: boolean;
}

const MAX_TURNS = 200;
const join = (parts: readonly string[]): string => parts.join(" ").replace(/\s+/g, " ").trim();

export class Heard {
  private turns: Turn[] = [];
  private readonly dismissed = new Set<string>();

  add(id: string, wholeTurn: string, overVoice: boolean): void {
    const turn = this.turns.find((one) => one.id === id);
    if (turn) turn.text = wholeTurn;
    else this.turns.push({ id, text: wholeTurn, maybeEchoChars: 0, taken: 0, isAnswered: false });
    if (overVoice) (turn ?? this.turns.at(-1)!).maybeEchoChars = wholeTurn.length;
    if (this.dismissed.has(id)) (turn ?? this.turns.at(-1)!).taken = wholeTurn.length;
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  take(): { text: string; withoutEcho: string; sinceVoiceAnswered: string } {
    const heard = { text: this.pending, withoutEcho: this.pendingWithoutEcho(), sinceVoiceAnswered: this.pendingWithoutEcho(this.turns.filter(({ isAnswered }) => !isAnswered)) };
    this.consumeAll();
    return heard;
  }

  get pending(): string {
    const sinceAnswer = this.untaken(this.turns.filter(({ isAnswered }) => !isAnswered));
    return isOnlyStop(sinceAnswer) ? sinceAnswer : this.untaken(this.turns);
  }

  pendingWithoutEcho(turns: readonly Turn[] = this.turns): string {
    return join(turns.map((turn) => turn.text.slice(Math.max(turn.taken, turn.maybeEchoChars))));
  }

  voiceAnswered(): void {
    for (const turn of this.turns) turn.isAnswered = true;
  }

  dismiss(turnId?: string): void {
    for (const { id, text, taken } of this.turns) if (text.slice(taken).trim()) this.dismissed.add(id);
    if (turnId) this.dismissed.add(turnId);
    this.consumeAll();
  }

  consumeAll(): void {
    for (const turn of this.turns) turn.taken = turn.text.length;
  }

  private untaken(turns: readonly Turn[]): string {
    return join(turns.map(({ text, taken }) => text.slice(taken)));
  }
}
