import { isOnlyStop, isOnlyYesOrNo } from "../../../packages/shared/call-consent.ts";
import { isMostlyIn } from "./words.ts";

interface Turn {
  id: string;
  text: string;
  maybeEchoChars: number;
  isOwnTalk: boolean;
  taken: number;
  isAnswered: boolean;
}

const MAX_TURNS = 200;
const join = (parts: readonly string[]): string => parts.join(" ").replace(/\s+/g, " ").trim();

export class Heard {
  private turns: Turn[] = [];
  private readonly dismissed = new Set<string>();

  add(id: string, wholeTurn: string, overVoice: boolean, voiceSaid: string): void {
    let turn = this.turns.find((one) => one.id === id);
    if (!turn) this.turns.push(turn = { id, text: wholeTurn, maybeEchoChars: 0, isOwnTalk: false, taken: 0, isAnswered: false });
    turn.text = wholeTurn;
    turn.isOwnTalk = !isOnlyYesOrNo(wholeTurn) && !isMostlyIn(voiceSaid, wholeTurn);
    if (overVoice) turn.maybeEchoChars = wholeTurn.length;
    if (this.dismissed.has(id)) turn.taken = wholeTurn.length;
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
    return join(turns.map((turn) => turn.text.slice(turn.isOwnTalk && turn.isAnswered ? turn.taken : Math.max(turn.taken, turn.maybeEchoChars))));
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
