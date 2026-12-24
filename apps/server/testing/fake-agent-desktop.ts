#!/usr/bin/env node
// A stand-in for agent-desktop 1.4.1's `mcp` tool server: every command succeeds at once, except `wait`, which lasts until
// it is cancelled. What it was asked is in ~/.agent-desktop/asked.jsonl, one line per request.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

type Request = { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown>; requestId?: number } };

const folder = join(homedir(), ".agent-desktop");
const headed = process.argv.includes("--headed");
const lasting = new Map<number, string>();
mkdirSync(folder, { recursive: true });

const note = (asked: object) => appendFileSync(join(folder, "asked.jsonl"), `${JSON.stringify(asked)}\n`);
const answer = (id: number, result: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
const done = (id: number, data: object) => answer(id, { content: [{ type: "text", text: JSON.stringify({ ok: true, data }) }], isError: false });

function openSession(name: unknown): string {
  const session = randomUUID();
  mkdirSync(join(folder, "sessions", session), { recursive: true });
  writeFileSync(join(folder, "sessions", session, "session.json"), JSON.stringify({ name }));
  return session;
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params = {} } = JSON.parse(line) as Request;
  if (method === "initialize") return answer(id!, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "agent-desktop", version: "1.4.1" } });
  if (method === "notifications/cancelled") return note({ cancelled: lasting.get(params.requestId!) });
  if (method !== "tools/call") return;
  const tool = params.name!;
  note({ tool, arguments: params.arguments, ...(headed ? { headed } : {}) });
  if (tool === "desktop_wait") return void lasting.set(id!, tool);
  done(id!, tool === "desktop_session_start" ? { session_id: openSession(params.arguments!.name) } : {});
});
