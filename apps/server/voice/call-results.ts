import type { VoiceTurn } from "./voice-turn.ts";

export interface CallResult {
  id: string;
  text: string;
  full: string;
  gist: string | null;
  at: number;
  isInChat: boolean;
}

interface Kept extends CallResult {
  toldIn: string | null;
  askedAgain: boolean;
  heardWhole: boolean;
}

export class CallResults {
  private readonly all: Kept[] = [];
  pageIsStillToCome = false;

  add(result: CallResult): CallResult {
    const kept = { ...result, toldIn: null, askedAgain: false, heardWhole: false };
    this.all.push(kept);
    return kept;
  }

  get last(): CallResult | undefined {
    return this.all.at(-1);
  }

  told(ids: readonly string[], turnId: string): void {
    for (const result of this.all) if (ids.includes(result.id)) result.toldIn = turnId;
  }

  toAskAgain(ids: readonly string[]): readonly CallResult[] {
    const results = this.all.filter(({ id, toldIn, askedAgain }) => ids.includes(id) && toldIn === null && !askedAgain);
    for (const result of results) result.askedAgain = true;
    return results;
  }

  heard({ id, text, over, played }: VoiceTurn, words: string): void {
    if (!words || words !== text || !(over || played)) return;
    for (const result of this.all) result.heardWhole ||= result.toldIn === id;
  }

  cutByPause(turns: readonly VoiceTurn[]): void {
    for (const result of this.all) if (!result.heardWhole && turns.some(({ id }) => id === result.toldIn)) result.toldIn = null;
  }

  get untold(): readonly CallResult[] {
    return this.all.filter(({ toldIn, gist }) => toldIn === null && gist !== null);
  }

  get readableNowhere(): readonly CallResult[] {
    return this.all.filter(({ heardWhole, isInChat }) => !heardWhole && !isInChat);
  }
}
