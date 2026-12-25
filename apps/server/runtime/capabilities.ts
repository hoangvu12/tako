// No import from apps/server/drivers: they pull in the whole provider stack.

// transcript: the engine sends the thread as SendTurnInput.transcript messages, so the turn text must not replay it inline too.
const TRANSCRIPT_ENGINES: ReadonlySet<string> = new Set([
  "openai-compat", "grok", "minimax", "mistral", "cerebras", "groq", "greenference", "meta",
]);

export function replaysTranscriptNatively(driverKind: string | undefined): boolean {
  return driverKind !== undefined && TRANSCRIPT_ENGINES.has(driverKind);
}
