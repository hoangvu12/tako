export const IDLE_COMPACT_MIN_TOKENS = 200_000;

export interface TaskCompactionFields {
  /** This chat's own "Compact when idle"; absent follows Settings → General's "Compact idle chats". */
  compactIdle?: boolean;
  /** When the prompt cache the chat's last model call left expires (epoch ms), measured from the engine's usage. */
  cacheExpiresAt?: number;
}

export interface CompactedField {
  /** The engine compacted its own context here: running until it reports the sizes, stopped when the turn ended first. */
  compacted?: { state: "running" | "done" | "stopped"; tokensBefore?: number; tokensAfter?: number; summary?: string };
}

export function parseCompactCommand(text: string): { focus: string } | null {
  const match = /^\s*\/compact(?:@[\w]+)?(?:\s+([\s\S]*))?$/i.exec(text);
  return match ? { focus: (match[1] ?? "").trim() } : null;
}
