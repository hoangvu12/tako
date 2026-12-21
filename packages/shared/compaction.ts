export const IDLE_COMPACT_MIN_TOKENS = 200_000;

export function parseCompactCommand(text: string): { focus: string } | null {
  const match = /^\s*\/compact(?:@[\w]+)?(?:\s+([\s\S]*))?$/i.exec(text);
  return match ? { focus: (match[1] ?? "").trim() } : null;
}
