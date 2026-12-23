import { statSync } from "node:fs";

import type { SetupSource } from "../../packages/shared/setup-import.ts";
import type { McpServerSpec } from "./contracts.ts";
import { importedMcpServerName, isRemoteMcpServer, parseStoredMcpServer, type StoredMcpServer } from "./mcp-registry.ts";
import { foundTool, identity, setupPaths, thisMachine, toolEntries, type SetupMachine } from "./setup-import.ts";

export interface OwnMcpServer {
  source: SetupSource;
  spec: McpServerSpec | "value-missing";
}

export interface OwnMcpEntry {
  source: SetupSource;
  theirName: string;
  name: string;
  runsSameServer: boolean;
}

export interface OwnMcpServers {
  servers: Readonly<Record<string, OwnMcpServer>>;
  entries: readonly OwnMcpEntry[];
}

export const ENGINES_WITH_OWN_MCP_FILE: ReadonlySet<string> = new Set([
  "codex", "cursorAgent", "geminiAgent", "grokAgent", "piAgent", "antigravityAgent", "qwenAgent", "kimiAgent", "droidAgent",
  "opencodeGo", "hermesAgent", "copilotAgent", "deepseekAgent", "museCode", "customAcp",
]);
export const SOURCE_NO_TURN_CAN_SWITCH_OFF: Readonly<Record<string, SetupSource>> = { cursorAgent: "cursor", geminiAgent: "gemini" };

type Entry = Record<string, unknown>;
type Env = SetupMachine["env"];

const PLACEHOLDER = /\$\{(?:env:)?([^}]*?)(?::-([^}]*))?\}/g;
const GEMINI_BARE = /\$([A-Za-z_]\w*)/g;

class MissingValue extends Error {}

function valueOf(env: Env, name: string, fallback?: string): string {
  const value = env[name] || fallback;
  if (value === undefined) throw new MissingValue(name);
  return value;
}

function filled(value: unknown, env: Env, bare: boolean): unknown {
  if (typeof value === "string") {
    const text = bare ? value.replace(GEMINI_BARE, "${$1}") : value;
    return text.replace(PLACEHOLDER, (_all, name: string, fallback?: string) => valueOf(env, name, fallback));
  }
  if (Array.isArray(value)) return value.map((item) => filled(item, env, bare));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, env, bare)]));
  return value;
}

/** https://learn.chatgpt.com/docs/config-file/config-reference: Codex names the variables a server's keys are in. */
function withCodexVariables(raw: Entry, env: Env): Entry {
  const named = Object.entries((raw.env_http_headers ?? {}) as Record<string, string>).map(([header, name]) => [header, valueOf(env, name)]);
  const bearer = typeof raw.bearer_token_env_var === "string" ? { Authorization: `Bearer ${valueOf(env, raw.bearer_token_env_var)}` } : {};
  const passed = (Array.isArray(raw.env_vars) ? raw.env_vars : []).flatMap((name) => (typeof name === "string" && env[name] ? [[name, env[name]]] : []));
  return { ...raw, http_headers: { ...(raw.http_headers as Entry | undefined), ...Object.fromEntries(named), ...bearer }, env: { ...Object.fromEntries(passed), ...(raw.env as Entry | undefined) } };
}

const specOf = (server: StoredMcpServer): McpServerSpec => isRemoteMcpServer(server)
  ? { type: server.type, url: server.url, headers: server.headers }
  : { command: server.command, args: server.args, env: server.env };

function withValues(source: SetupSource, raw: Entry, env: Env): Entry | null {
  try {
    if (source === "codex") return withCodexVariables(raw, env);
    return source === "claudeDesktop" ? raw : filled(raw, env, source === "gemini") as Entry;
  } catch (error) {
    if (error instanceof MissingValue) return null;
    throw error;
  }
}

type Tool = ReturnType<typeof setupPaths>["tools"][number];

function stampOf({ path }: Tool): string {
  try {
    const { mtimeMs, size } = statSync(path);
    return `${mtimeMs}:${size}`;
  } catch {
    return "";
  }
}

let last: { added: unknown; env: Env; stamp: string; read: OwnMcpServers } | null = null;

export function ownMcpServers(added: Readonly<Record<string, unknown>>, machine: SetupMachine = thisMachine()): OwnMcpServers {
  const { tools } = setupPaths(machine);
  const stamp = JSON.stringify(tools.map((tool) => [tool.path, stampOf(tool)]));
  if (last?.added !== added || last.env !== machine.env || last.stamp !== stamp) {
    last = { added, env: machine.env, stamp, read: readServers(added, machine, tools) };
  }
  return last.read;
}

function readServers(added: Readonly<Record<string, unknown>>, machine: SetupMachine, tools: readonly Tool[]): OwnMcpServers {
  const names = new Set(Object.keys(added));
  const nameByIdentity = new Map(Object.entries(added).flatMap(([name, raw]) => {
    const parsed = parseStoredMcpServer(name, raw);
    return parsed.ok ? [[identity(parsed.server), name] as const] : [];
  }));
  const servers: Record<string, OwnMcpServer> = {};
  const entries: OwnMcpEntry[] = [];
  for (const tool of tools) {
    for (const [theirName, stored] of Object.entries(toolEntries(machine, tool) ?? {})) {
      const raw = stored as Entry | null;
      if (!raw || typeof raw !== "object" || raw.disabled === true || raw.enabled === false) continue;
      const entry = withValues(tool.source, raw, machine.env);
      const found = entry && foundTool(tool.source, theirName, entry);
      if (entry && !found) continue;
      const sameAs = found ? nameByIdentity.get(found.identity) : undefined;
      const name = sameAs ?? found?.name ?? importedMcpServerName(theirName);
      if (!name) continue;
      const isNew = !names.has(name);
      entries.push({ source: tool.source, theirName, name, runsSameServer: isNew || sameAs !== undefined });
      if (!isNew) continue;
      names.add(name);
      if (found) nameByIdentity.set(found.identity, name);
      servers[name] = { source: tool.source, spec: found ? specOf(found.server) : "value-missing" };
    }
  }
  return { servers, entries };
}
