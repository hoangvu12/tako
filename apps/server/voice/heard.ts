interface Turn {
  id: string;
  text: string;
  maybeEchoChars: number;
  taken: number;
}

const MAX_TURNS = 200;
const join = (parts: readonly string[]): string => parts.join(" ").replace(/\s+/g, " ").trim();

export class Heard {
  private turns: Turn[] = [];

  add(id: string, wholeTurn: string, overVoice: boolean): void {
    const turn = this.turns.find((one) => one.id === id);
    if (turn) turn.text = wholeTurn;
    else this.turns.push({ id, text: wholeTurn, maybeEchoChars: 0, taken: 0 });
    if (overVoice) (turn ?? this.turns.at(-1)!).maybeEchoChars = wholeTurn.length;
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  take(): { text: string; withoutEcho: string } {
    const heard = { text: join(this.turns.map((turn) => turn.text.slice(turn.taken))), withoutEcho: this.pendingWithoutEcho() };
    this.consumeAll();
    return heard;
  }

  get hasPending(): boolean {
    return this.turns.some((turn) => turn.text.slice(turn.taken).trim());
  }

  pendingWithoutEcho(): string {
    return join(this.turns.map((turn) => turn.text.slice(Math.max(turn.taken, turn.maybeEchoChars))));
  }

  consumeAll(): void {
    for (const turn of this.turns) turn.taken = turn.text.length;
  }
}
