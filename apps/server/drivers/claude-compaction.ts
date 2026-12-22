export function compactPrompt(focus: string): string {
  return focus.trim() ? `/compact ${focus.trim()}` : "/compact";
}

function promptTokens(usage: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }): number {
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

function isCompactSummary(text: string, synthetic: boolean): boolean {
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

type Usage = Parameters<typeof promptTokens>[0] & Parameters<typeof cacheTtlSeconds>[0];

export class ClaudeCompaction {
  private requestStartedAt = Date.now();
  private lastContextTokens: number | null = null;
  private summaryDue = false;

  requestSent(): void {
    this.requestStartedAt = Date.now();
  }

  started() {
    this.requestSent();
    return { type: "context.compaction" as const, phase: "started" as const, ...(this.lastContextTokens !== null ? { tokensBefore: this.lastContextTokens } : {}) };
  }

  boundary(metadata: { pre_tokens?: unknown; post_tokens?: unknown } | undefined) {
    this.summaryDue = true;
    const before = metadata?.pre_tokens, after = metadata?.post_tokens;
    const ended = { type: "context.compaction" as const, phase: "ended" as const, ...(typeof before === "number" ? { tokensBefore: before } : {}), ...(typeof after === "number" ? { tokensAfter: after } : {}) };
    if (typeof after !== "number") return [ended];
    this.lastContextTokens = after;
    return [ended, { type: "thread.token-usage.updated" as const, input: 0, output: 0, contextTokens: after }];
  }

  usage(usage: Usage): { contextTokens: number; requestStartedAt: number; cacheTtlSeconds?: number } {
    const contextTokens = promptTokens(usage), ttl = cacheTtlSeconds(usage);
    this.lastContextTokens = contextTokens;
    return { contextTokens, requestStartedAt: this.requestStartedAt, ...(ttl !== null ? { cacheTtlSeconds: ttl } : {}) };
  }

  summary(text: string, synthetic: boolean): string | null {
    if (!this.summaryDue || !text || !isCompactSummary(text, synthetic)) return null;
    this.summaryDue = false;
    return compactionSummary(text);
  }
}
