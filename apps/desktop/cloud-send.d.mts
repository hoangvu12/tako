import type { SendKind } from "./cloud-send-parts.mjs";

export interface CloudSendResult {
  bots: string[];
  updatedBots: string[];
  skills: number;
  chats: { conversations: number; messages: number; left?: number } | null;
  failed: Array<{ key: string; kind: SendKind | "chats" | "memory" | "files"; label: string; error: string; final?: true }>;
  moved: number;
  memory: number;
  files: { sent: number; kept: number };
  conversationSettings: number;
  notes: Array<{ kind: "model" | "settings"; bot: string }>;
}
/** `error`: the send failed as a whole (nothing after that point went), in words for the person. */
export interface CloudSendOutcome { at: number; result: CloudSendResult; error?: string }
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

export interface CloudMoveCheck {
  ok: boolean;
  gaps: {
    items: Array<{ key: string; kind: SendKind; label: string }>;
    parts: Array<{ key: string; label: string; parts: string[] }>;
    memory: Array<{ bot: string; path: string }>;
    conversations: string[];
    files: string[];
    runs: string[];
    journal: string[];
    learned: string[];
    teams: string[];
    settings: string[];
  };
  chats: Array<{ threadId: string; missing: number; unstamped: number; path: "equal" | "inside" | "broken" }>;
  attachments: string[];
}

export function createCloudSend(deps: {
  local(route: string, init?: { method?: string }): Promise<Response>;
  cloud: {
    origin(): string | null;
    open(): Promise<CloudSendSession>;
  };
  store: { read(): unknown; write(value: unknown): void };
  now?(): number;
  bot: string;
}): {
  send(): Promise<CloudSendOutcome>;
  check(): Promise<CloudMoveCheck>;
};
