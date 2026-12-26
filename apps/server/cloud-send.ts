import { createHash } from "node:crypto";

import { BOT_PARTS, EMPTY, PICTURE_PART, itemKey } from "../desktop/cloud-send-parts.mjs";
import type { SendKind } from "../desktop/cloud-send-parts.mjs";
import { canonicalJson } from "../../packages/shared/package-format.ts";
import type { BotRecord } from "./store.ts";

export interface CloudSendItem {
  key: string;
  kind: SendKind;
  label: string;
  detail?: string;
  id?: string;
  bot?: string;
  parts: Record<string, string>;
  /** A move's bot the person has talked with (a message of theirs in one of its chats): the move asks before it goes. */
  talked?: true;
}

export interface CloudSendSummary { v: 1; appVersion: string; items: CloudSendItem[] }

export interface CloudSendSources {
  appVersion: string;
  bots(): readonly BotRecord[];
  /** The person has written in one of the bot's chats. */
  talked?(bot: BotRecord): boolean;
  picture(avatarUrl: string): Uint8Array | null;
  move?: { items(bot: BotRecord): CloudSendItem[]; botParts(bot: BotRecord): Record<string, string> };
}

/** What a bot's move into a team never carries: being someone's Chief of Staff (the team has its own). */
const TEAM_HELD_PARTS = ["chief", "helper"];

function empty(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "object" && Object.keys(value as object).length === 0;
}

export function partHash(value: unknown): string {
  if (empty(value)) return EMPTY;
  const kept = typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, field]) => !empty(field)))
    : value;
  if (empty(kept)) return EMPTY;
  return createHash("sha256").update(canonicalJson(kept)).digest("hex").slice(0, 24);
}

const pictureHashes = new Map<string, string>();

function pictureHash(avatarUrl: string, picture: (avatarUrl: string) => Uint8Array | null): string {
  const known = pictureHashes.get(avatarUrl);
  if (known) return known;
  const bytes = picture(avatarUrl);
  if (!bytes) return EMPTY;
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  if (pictureHashes.size > 1000) pictureHashes.clear();
  pictureHashes.set(avatarUrl, hash);
  return hash;
}

export function botParts(bot: BotRecord, picture: (avatarUrl: string) => Uint8Array | null): Record<string, string> {
  const fields = bot as unknown as Record<string, unknown>;
  const parts: Record<string, string> = {};
  for (const [part, names] of Object.entries(BOT_PARTS)) {
    parts[part] = partHash(names.length === 1 ? fields[names[0]!] : Object.fromEntries(names.map((name) => [name, fields[name]])));
  }
  parts[PICTURE_PART] = bot.avatarUrl ? pictureHash(bot.avatarUrl, picture) : EMPTY;
  return parts;
}

export function cloudSendSummary(sources: CloudSendSources, id: string): CloudSendSummary {
  const bot = sources.bots().find((candidate) => candidate.id === id);
  if (!bot) return { v: 1, appVersion: sources.appVersion, items: [] };
  const parts: Record<string, string> = { ...botParts(bot, sources.picture), ...sources.move?.botParts(bot) };
  for (const part of TEAM_HELD_PARTS) delete parts[part];
  return { v: 1, appVersion: sources.appVersion, items: [
    { key: itemKey.bot(id), kind: "bot", label: bot.name, id, parts, ...(sources.talked?.(bot) ? { talked: true as const } : {}) },
    ...sources.move?.items(bot) ?? [],
  ] };
}
