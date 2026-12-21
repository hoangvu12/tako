export function compactPrompt(focus: string): string {
  return focus.trim() ? `/compact ${focus.trim()}` : "/compact";
}

export function promptTokens(usage: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }): number {
  return (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
}

export function cacheTtlSeconds(usage: { cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number } } | undefined): number | null {
  const creation = usage?.cache_creation;
  if ((creation?.ephemeral_1h_input_tokens ?? 0) > 0) return 60 * 60;
  if ((creation?.ephemeral_5m_input_tokens ?? 0) > 0) return 5 * 60;
  return null;
}

/** Claude Code 2.1.328 opens the user message it writes after compacting with this, before the summary. */
const SUMMARY_LEAD = "This session is being continued from a previous conversation";
const CLI_CLOSING_WORDS = ["If you need specific details from before compaction", "Continue the conversation from where it left off"];

export function isCompactSummary(text: string, synthetic: boolean): boolean {
  return synthetic || text.trimStart().startsWith(SUMMARY_LEAD);
}

export function compactionSummary(text: string): string {
  const withoutReminders = text.replace(/<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g, "");
  const marked = withoutReminders.indexOf("Summary:");
  const lineEnd = withoutReminders.indexOf("\n");
  const body = marked >= 0 ? withoutReminders.slice(marked + "Summary:".length)
    : withoutReminders.startsWith(SUMMARY_LEAD) && lineEnd >= 0 ? withoutReminders.slice(lineEnd + 1)
    : withoutReminders;
  const tail = Math.min(...CLI_CLOSING_WORDS.map((words) => body.indexOf(words)).filter((at) => at >= 0));
  return (Number.isFinite(tail) ? body.slice(0, tail) : body).trim();
}
