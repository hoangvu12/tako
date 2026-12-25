export const PREVIEW_MAX_CHARS = 72;
const ELLIPSIS = "…";

export function previewText(transcript: string, max = PREVIEW_MAX_CHARS): string {
  const clean = transcript.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const tail = clean.slice(clean.length - (max - 1));
  // a cut through a word starts at the next whole word; unspaced scripts (Japanese, Chinese, Thai) keep the cut
  const space = tail.indexOf(" ");
  const cutMidWord = clean[clean.length - (max - 1) - 1] !== " ";
  const whole = cutMidWord && space !== -1 && space < tail.length - 1 ? tail.slice(space + 1) : tail.trimStart();
  return `${ELLIPSIS}${whole}`;
}

export function joinDictation(draft: string, words: string): string {
  const said = words.trim();
  if (!said) return draft;
  if (!draft) return said;
  return /\s$/.test(draft) ? `${draft}${said}` : `${draft} ${said}`;
}
