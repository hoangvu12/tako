import type { VoiceTurn } from "./voice-turn.ts";

export interface CallResult {
  id: string;
  text: string;
  full: string;
  gist: string | null;
  at: number;
  isInChat: boolean;
}

const ASKED_AGAIN_AFTER_INTERRUPTIONS = 4, ASKED_AGAIN_AFTER_SILENCES = 1;

interface Kept extends CallResult {
  toldIn: string | null;
  interruptions: number;
  silences: number;
  heardWhole: boolean;
}

export class CallResults {
  private readonly all: Kept[] = [];
  pageIsStillToCome = false;

  add(result: CallResult): CallResult {
    const kept = { ...result, toldIn: null, interruptions: 0, silences: 0, heardWhole: false };
    this.all.push(kept);
    return kept;
  }

  get last(): CallResult | undefined {
    return this.all.at(-1);
  }

  told(ids: readonly string[], turnId: string): void {
    for (const result of this.all) if (ids.includes(result.id)) result.toldIn = turnId;
  }

  toAskAgain({ resultIds, isInterrupted }: { resultIds: readonly string[]; isInterrupted: boolean }): readonly CallResult[] {
    const untold = this.all.filter(({ id, toldIn }) => resultIds.includes(id) && toldIn === null);
    for (const result of untold) result[isInterrupted ? "interruptions" : "silences"] += 1;
    return untold.filter(({ interruptions, silences }) => isInterrupted ? interruptions <= ASKED_AGAIN_AFTER_INTERRUPTIONS : silences <= ASKED_AGAIN_AFTER_SILENCES);
  }

  heard({ id, text, over, played }: VoiceTurn, words: string): void {
    if (!words || words !== text || !(over || played)) return;
    for (const result of this.all) result.heardWhole ||= result.toldIn === id;
  }

  cutByPause(turns: readonly VoiceTurn[]): void {
    this.pageIsStillToCome = true;
    for (const result of this.all) if (!result.heardWhole && turns.some(({ id }) => id === result.toldIn)) result.toldIn = null;
  }

  get untold(): readonly CallResult[] {
    return this.all.filter(({ toldIn, gist }) => toldIn === null && gist !== null);
  }

  get readableNowhere(): readonly CallResult[] {
    return this.all.filter(({ heardWhole, isInChat }) => !heardWhole && !isInChat);
  }
}
