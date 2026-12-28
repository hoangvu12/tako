export const PLAYBACK_LAG_MS = 300;
export const RESULT_START_GRACE_MS = 5_000;

export interface VoiceTurn {
  id: string;
  text: string;
  at: number;
  sentMs: number;
  audibleUntil: number;
  over: boolean;
  played: boolean;
}

export function textHeard({ text, sentMs }: VoiceTurn, ms: number): string {
  const share = sentMs ? Math.min(1, ms / Math.floor(sentMs)) : 1;
  return share === 1 ? text : text.slice(0, Math.round(text.length * share)).replace(/\s*\S*$/, "");
}

export function textHeardBy(turn: VoiceTurn, at: number): string {
  return turn.played ? turn.text : textHeard(turn, Math.max(0, turn.sentMs - Math.max(0, turn.audibleUntil - at)));
}
