export const SAME_REQUEST_MIN_CHARS = 40;

/** Punctuation becomes a space, so "5-6 days" never reads as "56 days". */
const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();

export function sameRequest(a: string, b: string): boolean {
  const left = words(a);
  return left.length >= SAME_REQUEST_MIN_CHARS && left === words(b);
}
