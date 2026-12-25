interface Turn {
  id: string;
  text: string;
  /** Its first characters, heard while the voice itself was audible: maybe the voice, picked up by the microphone. */
  overVoice: number;
  taken: number;
}

const MAX_TURNS = 200;
const join = (parts: readonly string[]): string => parts.join(" ").replace(/\s+/g, " ").trim();

/** What the person said on a call that the bot has not been given yet. */
export class Heard {
  private turns: Turn[] = [];

  /** `text` is the whole turn so far. */
  add(id: string, text: string, overVoice: boolean): void {
    const turn = this.turns.find((one) => one.id === id);
    if (turn) turn.text = text;
    else this.turns.push({ id, text, overVoice: 0, taken: 0 });
    if (overVoice) (turn ?? this.turns.at(-1)!).overVoice = text.length;
    if (this.turns.length > MAX_TURNS) this.turns.shift();
  }

  /** The words since the last taken request; `withoutEcho` leaves out those that may be the voice's own. */
  take(): { text: string; withoutEcho: string } {
    const heard = { text: join(this.turns.map((turn) => turn.text.slice(turn.taken))), withoutEcho: this.pendingWithoutEcho() };
    this.consumeAll();
    return heard;
  }

  pendingWithoutEcho(): string {
    return join(this.turns.map((turn) => turn.text.slice(Math.max(turn.taken, turn.overVoice))));
  }

  consumeAll(): void {
    for (const turn of this.turns) turn.taken = turn.text.length;
  }
}
