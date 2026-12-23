// The stale clock for skills comes from Hermes Agent's curator (MIT, Copyright (c) 2025 Nous Research);
// the code here is dusk bot's own.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";

const DAY_MS = 24 * 60 * 60_000;
export const STALE_AFTER_MS = 14 * DAY_MS;

export interface Clock {
  /** When the skill was first used, or a bot last wrote it. */
  seenAt: number;
  usedAt?: number;
  /** Turns that read the skill. */
  uses?: number;
  /** The skill was switched off for going unused; switching it on clears this. */
  archivedAt?: number;
}

export interface SkillUsage {
  uses: number;
  usedAt?: number;
  archivedAt?: number;
}

/** What a skill listing says about its use. */
export interface ListedUsage {
  /** Turns that read the skill, and the last one. */
  uses?: number;
  lastUsedAt?: number;
  /** Switched off for going unused. */
  archived?: true;
}

export function withUsage<T extends { enabled: boolean }>(listing: T, used: SkillUsage | undefined): T & ListedUsage {
  if (!used) return listing;
  return {
    ...listing,
    ...(used.uses ? { uses: used.uses } : {}),
    ...(used.usedAt ? { lastUsedAt: used.usedAt } : {}),
    ...(used.archivedAt && !listing.enabled ? { archived: true as const } : {}),
  };
}

export interface SkillCurator {
  written(botId: string, name: string): void;
  used(botId: string, names: readonly string[]): void;
  /** Skills idle long enough to sit at the end of the index. */
  stale(botId: string): Set<string>;
  usage(botId: string): Map<string, SkillUsage>;
  /** An archived skill was switched back on. */
  restore(botId: string, name: string): void;
  /** The skill was removed: one of the same name later starts from nothing. */
  forget(botId: string, name: string): void;
  clocksOf(botId: string): Record<string, Clock>;
  keepClocks(botId: string, clocks: Record<string, Clock>): void;
  dropBot(botId: string): void;
}

const usesOf = (clock: Clock) => clock.uses ?? (clock.usedAt ? 1 : 0);

export function createSkillCurator(options: { statePath: string; now?: () => number }): SkillCurator {
  const now = () => options.now?.() ?? Date.now();
  let bots: Record<string, Record<string, Clock>> | null = null;

  const state = () => {
    if (bots) return bots;
    try {
      const parsed = JSON.parse(readFileSync(options.statePath, "utf8")) as { bots?: unknown };
      bots = parsed.bots && typeof parsed.bots === "object" ? (parsed.bots as Record<string, Record<string, Clock>>) : {};
    } catch {
      bots = {};
    }
    return bots;
  };
  const save = () => {
    try {
      mkdirSync(dirname(options.statePath), { recursive: true, mode: 0o700 });
      writeFileAtomic(options.statePath, `${JSON.stringify({ version: 2, bots: state() })}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`skill curator: could not save its clocks: ${(error as Error).message}`);
    }
  };
  const clocks = (botId: string) => (state()[botId] ??= {});
  const idleSince = (clock: Clock) => Math.max(clock.seenAt, clock.usedAt ?? 0);
  const fresh = (before: Clock | undefined): Clock => ({
    seenAt: now(),
    ...(before?.usedAt ? { usedAt: before.usedAt } : {}),
    ...(before && usesOf(before) ? { uses: usesOf(before) } : {}),
  });

  return {
    written(botId, name) {
      const own = clocks(botId);
      own[name] = fresh(own[name]);
      save();
    },
    used(botId, names) {
      if (!names.length) return;
      const own = clocks(botId);
      for (const name of names) {
        const clock = (own[name] ??= { seenAt: now() });
        clock.uses = usesOf(clock) + 1;
        clock.usedAt = now();
      }
      save();
    },
    stale(botId) {
      const own = state()[botId] ?? {};
      return new Set(Object.entries(own)
        .filter(([, clock]) => now() - idleSince(clock) >= STALE_AFTER_MS)
        .map(([name]) => name));
    },
    usage(botId) {
      return new Map(Object.entries(state()[botId] ?? {}).map(([name, clock]) => [name, {
        uses: usesOf(clock),
        ...(clock.usedAt ? { usedAt: clock.usedAt } : {}),
        ...(clock.archivedAt ? { archivedAt: clock.archivedAt } : {}),
      }]));
    },
    restore(botId, name) {
      const own = state()[botId];
      if (!own?.[name]?.archivedAt) return;
      own[name] = fresh(own[name]);
      save();
    },
    forget(botId, name) {
      const own = state()[botId];
      if (!own?.[name]) return;
      delete own[name];
      save();
    },
    clocksOf: (botId) => state()[botId] ?? {},
    keepClocks(botId, carried) {
      if (!Object.keys(carried).length) return;
      state()[botId] = carried;
      save();
    },
    dropBot(botId) {
      if (!state()[botId]) return;
      delete state()[botId];
      save();
    },
  };
}

export const skillCurator = createSkillCurator({ statePath: join(DATA_DIR, "skill-curator.json") });

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Skills a turn read: a tool call that opened `<name>/SKILL.md`, read_skill, or a `/name` the person typed. */
export function skillsReadInTurn(
  messages: ReadonlyArray<{ role?: string; kind?: string; turnId?: string; text?: string; tool?: { name?: string; input?: string; summary?: string } }>,
  turnId: string,
  names: readonly string[],
): string[] {
  if (!names.length) return [];
  const tools = messages.filter((message) => message.kind === "activity" && message.turnId === turnId && message.tool)
    .map((message) => `${message.tool!.input ?? ""}\n${message.tool!.summary ?? ""}`).join("\n");
  const firstReply = messages.findIndex((message) => message.turnId === turnId && message.role !== "user");
  const asked = (firstReply >= 0 ? messages.slice(0, firstReply) : messages)
    .findLast((message) => message.role === "user" && message.kind === "text")?.text ?? "";
  const loaded = messages.filter((message) => message.kind === "activity" && message.turnId === turnId && message.tool?.name?.endsWith("read_skill"))
    .map((message) => message.tool!.input ?? "").join("\n");
  return names.filter((name) => tools.includes(`${name}/SKILL.md`) || loaded.includes(JSON.stringify(name)) || new RegExp(`(^|\\s)/${escape(name)}(?![\\w-])`).test(asked));
}
