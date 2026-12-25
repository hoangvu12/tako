import { useEffect, useRef, useState } from "react";
import { isBusy } from "./mood";
import type { AmbientBot, AmbientBridge } from "./types";

export const LOOK_MS = 700;
/** The panel's Recent list. */
export const RECENT_MAX = 4;

export const eventKey = (bot: Pick<AmbientBot, "id" | "status" | "at">): string => `${bot.id}:${bot.status}:${bot.at}`;
const isEvent = (bot: AmbientBot) => bot.status === "done" || bot.status === "error";

export function isFresh(bot: AmbientBot, seen: ReadonlySet<string>): boolean {
  return isEvent(bot) && bot.unread && !seen.has(eventKey(bot));
}

export const isSeenEvent = (bot: AmbientBot, seen: ReadonlySet<string>): boolean => isEvent(bot) && !isFresh(bot, seen);

export function attention(bots: readonly AmbientBot[], seen: ReadonlySet<string>): AmbientBot[] {
  return bots.map((bot) => (isSeenEvent(bot, seen) || bot.quiet ? { ...bot, status: "idle", unread: false, detail: "", waits: null, asks: 0 } : bot));
}

/** Seen replies and failures, newest first, for the Recent list. */
export function recentOf(bots: readonly AmbientBot[], seen: ReadonlySet<string>, max = RECENT_MAX): AmbientBot[] {
  return bots.filter((bot) => isSeenEvent(bot, seen) && bot.line).sort((a, b) => b.at - a.at).slice(0, max);
}

/**
 * The seen keys main keeps, and how a surface adds to them. While `looking` (its panel open), every fresh reply or
 * failure it shows is noted; once the panel closes after a real look they count as seen, so nothing changes under the
 * person's eyes.
 */
export function useSeen(bridge: AmbientBridge, bots: readonly AmbientBot[], looking: boolean) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => bridge.onSeen?.((keys) => setSeen(new Set(keys))), [bridge]);
  const mark = (keys: string[]) => {
    const fresh = keys.filter((key) => !seen.has(key));
    if (!fresh.length) return;
    setSeen((was) => new Set([...was, ...fresh]));
    bridge.seen?.(fresh);
  };
  const look = useRef<{ since: number; keys: Set<string> } | null>(null);
  const markNow = useRef(mark);
  markNow.current = mark;
  useEffect(() => {
    if (looking) { look.current = { since: Date.now(), keys: new Set() }; return; }
    const was = look.current;
    look.current = null;
    if (was && Date.now() - was.since >= LOOK_MS) markNow.current([...was.keys]);
  }, [looking]);
  useEffect(() => {
    if (!look.current) return;
    for (const bot of bots) if (isFresh(bot, seen)) look.current.keys.add(eventKey(bot));
  }, [bots, seen, looking]);
  return { seen, mark };
}

export type News = "ask" | "reply" | "error" | null;

export function newsOf(bot: AmbientBot, seen: ReadonlySet<string>): News {
  if (bot.quiet) return null;
  if (bot.status === "needs-you") return "ask";
  if (!isFresh(bot, seen)) return null;
  return bot.status === "error" ? "error" : "reply";
}

export function dotOf(bot: AmbientBot, news: News): "working" | "done" | null {
  if (isBusy(bot.status)) return "working";
  return news === "reply" ? "done" : null;
}
