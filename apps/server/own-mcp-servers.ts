import { statSync } from "node:fs";

import type { SetupSource } from "../../packages/shared/setup-import.ts";
import type { McpServerSpec } from "./contracts.ts";
import { importedMcpServerName, isRemoteMcpServer, parseStoredMcpServer, type StoredMcpServer } from "./mcp-registry.ts";
import { foundTool, identity, setupPaths, thisMachine, toolEntries, type SetupMachine } from "./setup-import.ts";

export interface OwnMcpServer {
  source: SetupSource;
  theirName: string;
  spec: McpServerSpec | "value-missing";
}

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

const reads = new Map<string, { stamp: string; entries: Record<string, unknown> }>();

function entriesOf(machine: SetupMachine, tool: Parameters<typeof toolEntries>[1]): Record<string, unknown> {
  let stamp: string;
  try {
    const { mtimeMs, size } = statSync(tool.path);
    stamp = `${mtimeMs}:${size}`;
  } catch {
    return {};
  }
  const last = reads.get(tool.path);
  if (last?.stamp === stamp) return last.entries;
  const entries = toolEntries(machine, tool) ?? {};
  reads.set(tool.path, { stamp, entries });
  return entries;
}

export function ownMcpServers(added: Readonly<Record<string, unknown>>, machine: SetupMachine = thisMachine()): Record<string, OwnMcpServer> {
  const names = new Set(Object.keys(added));
  const identities = new Set(Object.entries(added).flatMap(([name, raw]) => {
    const parsed = parseStoredMcpServer(name, raw);
    return parsed.ok ? [identity(parsed.server)] : [];
  }));
  const servers: Record<string, OwnMcpServer> = {};
  for (const tool of setupPaths(machine).tools) {
    for (const [theirName, stored] of Object.entries(entriesOf(machine, tool))) {
      const raw = stored as Entry | null;
      if (!raw || typeof raw !== "object" || raw.disabled === true || raw.enabled === false) continue;
      const entry = withValues(tool.source, raw, machine.env);
      const found = entry && foundTool(tool.source, theirName, entry);
      if (entry && !found) continue;
      const name = found?.name ?? importedMcpServerName(theirName);
      if (!name || names.has(name) || (found && identities.has(found.identity))) continue;
      names.add(name);
      if (found) identities.add(found.identity);
      servers[name] = { source: tool.source, theirName, spec: found ? specOf(found.server) : "value-missing" };
    }
  }
  return servers;
}
