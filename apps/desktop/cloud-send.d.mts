import type { SendKind } from "./cloud-send-parts.mjs";

export interface CloudSendResult {
  /** Bots added to the other computer, by name. */
  bots: string[];
  /** Bots the other computer had, updated with what changed here. */
  updatedBots: string[];
  skills: number;
  logins: number;
  onePassword: boolean;
  /** "profile" and/or "language". */
  settings: string[];
  /** Apps and keys a move carried (MCP servers, AI keys, connected apps); 0 or absent for any other send. */
  connections?: number;
  /** The chats the other computer lacked, added by row or by Bring newer chats; null when this send did not bring chats. `left`:
   * conversations that did not all go this time (a bot answering in one, or the other computer not taking a page yet). */
  chats: { conversations: number; messages: number; left?: number } | null;
  failed: Array<{ key: string; kind: SendKind | "chats" | "connection" | "memory" | "files" | "vault"; label: string; error: string; final?: true }>;
  /** A move's own: automations and skill extras it carried, memory files and learned facts merged, bot files sent (`kept`:
   * beside a different file of the other computer's), and conversations whose own settings it set. */
  moved?: number;
  memory?: number;
  files?: { sent: number; kept: number };
  conversationSettings?: number;
  /** model: kept the other computer's engine; settings: a setting the other computer refused; narrowed: a login kept to bots the other computer lacks; memory: notes not copied. */
  notes: Array<{ kind: "model" | "settings" | "narrowed" | "memory"; bot?: string; login?: string; connection?: string }>;
}
/** `error`: the send failed as a whole (nothing after that point went), in words for the person. */
export interface CloudSendOutcome { at: number; reason: string; result: CloudSendResult; error?: string }
export interface CloudSendSnapshot {
  running: null | { reason: string; progress?: { done: number; total: number }; phase?: "chats" };
  last: CloudSendOutcome | null;
  /** The latest send of everything, which a later send of one login or item never replaces. */
  whole: CloudSendOutcome | null;
}

export interface CloudSendSession {
  call(method: string, route: string, body?: unknown): Promise<{ status: number; ok: boolean; body: any }>;
  upload(route: string, bytes: Uint8Array, type: string): Promise<{ status: number; ok: boolean; body: any }>;
  close(): Promise<void>;
}

export class CloudSendError extends Error {
  code: string;
  constructor(code: string, message: string, options?: { cause?: unknown });
}
export function unanswered(error: unknown): boolean;

export function botPatch(bot: Record<string, unknown>, parts: string[], cloudBots: ReadonlySet<string>): Record<string, unknown>;
export function parseSendState(value: unknown): { v: 1; clouds: Record<string, any> };

/** What a move's check found missing on the other computer (cloud-send-check.mjs); `ok` when nothing is. */
export interface CloudMoveCheck {
  ok: boolean;
  gaps: {
    items: Array<{ key: string; kind: SendKind; label: string }>;
    parts: Array<{ key: string; label: string; parts: string[] }>;
    memory: Array<{ bot: string; path: string }>;
    rooms: Array<{ id: string; name: string }>;
    connections: string[];
    conversations: string[];
    /** Bot files by path, finished routine runs by id, bots whose journal rows, learned facts and teams whose pieces, and
     * conversations whose own settings the other computer lacks. */
    files: string[];
    runs: string[];
    journal: string[];
    learned: string[];
    teams: string[];
    settings: string[];
  };
  /** Per conversation: rows the other computer lacks, lines of its owner's it holds that do not carry the owner yet, and whether
   * this computer's visible path is the other computer's ("equal"), appears in order inside a longer one ("inside", both sides added
   * to it) or does not hold ("broken"). */
  chats: Array<{ threadId: string; missing: number; unstamped: number; path: "equal" | "inside" | "broken" }>;
  attachments: string[];
  /** Credentials by id, compared by fingerprint only. */
  secrets: { equal: string[]; differs: string[]; missing: string[] };
}

export function createCloudSend(deps: {
  local(route: string, init?: { method?: string }): Promise<Response>;
  cloud: {
    origin(): string | null;
    /** `move`: the move's session, which counts as someone using the other computer. */
    open(options?: { move?: boolean }): Promise<CloudSendSession>;
  };
  handoff(what: { kind: string; [key: string]: unknown }): Promise<any>;
  store: { read(): unknown; write(value: unknown): void };
  onChange?(): void;
  now?(): number;
  /** How long a move waits for the other computer to run the engines whose keys it just took. */
  engineWaitMs?: number;
  /** A move of this one bot into a team: its own things only, under the name the team gave it (read when it is added);
   * `label` names the person beside a file or bot of the same name. */
  team?: { bot: string; name: string; label: string } | null;
  /** A move of this one bot to another of the person's own servers: the bot with its memory, under its own name and main
   * chat; never apps, keys or the Vault. */
  bot?: string | null;
}): {
  snapshot(): CloudSendSnapshot;
  /** `reason: "move"`: everything this computer has, apps and keys first; `final`: the pass after this computer stopped,
   * which carries the sign-ins that refresh themselves and lets go of this computer's copies. */
  send(options?: { keys?: string[] | null; force?: string[]; reason?: string; final?: boolean }): Promise<CloudSendOutcome>;
  check(): Promise<CloudMoveCheck>;
  /** Each automation a move carried ("routine:<id>", "call:<id>", "webhook:<id>", "app-event:<id>") and whether it was
   * on here when it went. */
  switches(): Record<string, boolean>;
  /** Forgets what was sent to this address: a move there starts from nothing, as to a new install. */
  forget(origin: string): void;
};

/** A Vault secret's and a card file's key in a move's check of the credentials (apps/server/vault-move.ts names them the same). */
export function vaultSecretKey(label: string): string;
export function cardFileKey(file: { bot: string; thread: string; card: string }): string;
export function secretsSkipped(skipped: ReadonlySet<string>): { has(id: string): boolean };
