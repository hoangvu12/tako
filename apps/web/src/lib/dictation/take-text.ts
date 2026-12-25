export interface DraftAroundWords {
  before: string;
  after: string;
}

export interface TakeDraft {
  text: string;
  loose: { start: number; end: number } | null;
  caret: number;
}

const joined = (first: string, second: string): string => (first && second && !/\s$/.test(first) && !/^\s/.test(second) ? `${first} ${second}` : `${first}${second}`);

export function placeAt(text: string, start: number, end: number): DraftAroundWords {
  return { before: text.slice(0, start), after: text.slice(end) };
}

export function wordsAfter(skippedCharacters: number, settled: string, loose: string): { settled: string; loose: string; length: number } {
  const whole = joined(settled, loose);
  const fixed = whole.length - loose.length;
  return { settled: whole.slice(Math.min(skippedCharacters, fixed), fixed), loose: whole.slice(Math.max(skippedCharacters, fixed)), length: whole.length };
}

export function draftWith(place: DraftAroundWords, settled: string, loose: string): TakeDraft {
  const said = `${settled}${loose}`.trim();
  if (!said) return { text: `${place.before}${place.after}`, loose: null, caret: place.before.length };
  const front = joined(place.before, said);
  const faint = loose.trim();
  return {
    text: place.after && !/^[\s.,;:!?)\]}]/.test(place.after) ? `${front} ${place.after}` : `${front}${place.after}`,
    loose: faint ? { start: front.length - faint.length, end: front.length } : null,
    caret: front.length,
  };
}
