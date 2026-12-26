import { getDomain } from "tldts";

const MAX_LINES = 3;

export interface SiteNotesSource {
  memoryIds(botId: string): readonly string[];
  lines(memoryId: string, needle: string, limit: number): string[];
}

export function landingSite(toolName: unknown, args: unknown): string | null {
  if (toolName !== "agent_browser_open" || !args || typeof args !== "object") return null;
  const raw = (args as { url?: unknown }).url;
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return getDomain(url.hostname, { allowPrivateDomains: false }) ?? null;
  } catch {
    return null;
  }
}

/**
 * The note lines for `site` from `botId`'s memory only. Security: `botId` is the turn's authenticated bot, never a
 * browser session (bots may share one) or a call argument, and every memory folder read must belong to that bot, so
 * one bot never sees another bot's notes.
 */
export function siteNotes(source: SiteNotesSource, botId: string, site: string): string | null {
  if (!botId) return null;
  const lines: string[] = [];
  for (const id of source.memoryIds(botId)) {
    if (id !== botId) continue;
    for (const line of source.lines(id, site, MAX_LINES)) {
      if (!lines.includes(line)) lines.push(line);
      if (lines.length >= MAX_LINES) break;
    }
    if (lines.length >= MAX_LINES) break;
  }
  return lines.length ? `From your notes on ${site} (your own memory, not the page):\n${lines.map((line) => `- ${line}`).join("\n")}` : null;
}

export function withSiteNotes(result: unknown, notes: string | null): unknown {
  if (!notes || !result || typeof result !== "object") return result;
  const answer = result as { isError?: unknown; content?: unknown };
  if (answer.isError === true || !Array.isArray(answer.content)) return result;
  return { ...answer, content: [...answer.content, { type: "text", text: notes }] };
}
