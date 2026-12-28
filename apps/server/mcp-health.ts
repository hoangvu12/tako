import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import type { McpServerSpec } from "./contracts.ts";

export const RECHECK_FAILED_MS = 30 * 60_000;
export const RECHECK_STARTED_MS = 6 * 60 * 60_000;
const CHECKS_AT_ONCE = 2;
const EVERY_BOT = "*";

export interface McpStartCheck { ok: boolean; at: number; error?: string }
interface ServerHealth { key: string; checks: Record<string, McpStartCheck>; told?: string }
type Bot = { id: string; name: string };
type CommandServer = McpServerSpec & { bot?: string; ownApp?: true };

export interface McpHealthDeps {
  file: string;
  servers(): Record<string, CommandServer>;
  users(name: string): Bot[];
  start(name: string, server: McpServerSpec, botId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  tell(text: string, about: Bot): void;
  offChanged?(): void;
  now?(): number;
}

export function startKey(server: McpServerSpec): string {
  if ("url" in server) {
    return createHash("sha256").update(JSON.stringify([server.type, server.url, Object.entries(server.headers).sort()])).digest("hex").slice(0, 32);
  }
  const files = [server.command, ...server.args].filter((value) => isAbsolute(value)).map((path) => {
    try { const stat = statSync(path); return [path, stat.size, stat.mtimeMs]; } catch { return [path, null]; }
  });
  return createHash("sha256").update(JSON.stringify([server.command, server.args, Object.entries(server.env).sort(), files])).digest("hex").slice(0, 32);
}

const toolLabel = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
export const nameList = (names: readonly string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export function offNotice(name: string, owner: Bot | null): string {
  return `${owner ? `${owner.name}'s ${toolLabel(name)} tool` : `The ${toolLabel(name)} tool`} doesn't start, so it's off for now. It comes back on its own once it starts.`;
}

function checkQueue() {
  const waiting: Array<() => void> = [];
  let active = 0;
  return async <T,>(work: () => Promise<T>): Promise<T> => {
    if (active >= CHECKS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    active += 1;
    try { return await work(); } finally { active -= 1; waiting.shift()?.(); }
  };
}

export function createMcpHealth(deps: McpHealthDeps) {
  const now = deps.now ?? Date.now;
  let state: Record<string, ServerHealth> = {};
  try { state = JSON.parse(readFileSync(deps.file, "utf8")) as Record<string, ServerHealth>; } catch {}
  const save = () => { try { writeFileAtomic(deps.file, JSON.stringify(state), { mode: 0o600 }); } catch (error) { console.warn("[mcp] could not save server checks:", error); } };
  const running = new Map<string, Promise<void>>();
  const slot = checkQueue(), backgroundSlot = checkQueue();

  const standsFor = (server: CommandServer, botId: string) => (server.bot ? botId : EVERY_BOT);
  const checkOf = (name: string, server: CommandServer, botId: string): McpStartCheck | undefined => {
    const health = state[name];
    return health && health.key === startKey(server) ? health.checks?.[standsFor(server, botId)] : undefined;
  };
  const due = (check: McpStartCheck | undefined) => !check || now() - check.at >= (check.ok ? RECHECK_STARTED_MS : RECHECK_FAILED_MS);

  const record = (name: string, server: CommandServer, botId: string, key: string, result: { ok: true } | { ok: false; error: string }) => {
    const current = deps.servers()[name];
    if (!current || startKey(current) !== key) return;
    const wasOff = checkOf(name, server, botId)?.ok === false;
    const health = state[name]?.key === key && state[name]!.checks ? state[name]! : (state[name] = { key, checks: {} });
    health.checks[standsFor(server, botId)] = result.ok ? { ok: true, at: now() } : { ok: false, at: now(), error: result.error };
    const tell = !result.ok && !server.ownApp && health.told !== key;
    if (tell) health.told = key;
    save();
    if (wasOff === result.ok) deps.offChanged?.();
    if (!tell) return;
    const about = deps.users(name).find((bot) => bot.id === botId) ?? deps.users(name)[0];
    if (about) deps.tell(offNotice(name, server.bot ? about : null), about);
  };

  const check = (name: string, server: CommandServer, botId: string): Promise<void> => {
    const key = startKey(server), id = `${name}\u0000${standsFor(server, botId)}\u0000${key}`;
    const pending = running.get(id);
    if (pending) return pending;
    const work = (server.ownApp ? backgroundSlot : slot)(() => deps.start(name, server, botId))
      .catch((error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) }))
      .then((result) => record(name, server, botId, key, result))
      .finally(() => running.delete(id));
    running.set(id, work);
    return work;
  };

  const checkUsers = (name: string, force: boolean) => {
    const server = deps.servers()[name];
    if (!server) return;
    for (const bot of deps.users(name)) {
      if (force || due(checkOf(name, server, bot.id))) void check(name, server, bot.id);
      if (!server.bot) return;
    }
  };

  return {
    async prepare(botId: string, names: readonly string[]): Promise<void> {
      const servers = deps.servers(), first: Promise<void>[] = [];
      for (const name of names) {
        const server = servers[name];
        if (!server) continue;
        const last = checkOf(name, server, botId);
        if (!last && !server.ownApp) first.push(check(name, server, botId));
        else if (due(last)) void check(name, server, botId);
      }
      await Promise.all(first);
    },
    usable<T extends McpServerSpec>(botId: string, mounted: Record<string, T>): Record<string, T> {
      const servers = deps.servers();
      return Object.fromEntries(Object.entries(mounted).filter(([name]) => {
        const server = servers[name];
        return !server || (checkOf(name, server, botId)?.ok ?? !server.ownApp);
      }));
    },
    off(botId: string, names: readonly string[]): Array<{ name: string; error: string }> {
      const servers = deps.servers();
      return names.flatMap((name) => {
        const last = servers[name] ? checkOf(name, servers[name], botId) : undefined;
        return last && !last.ok ? [{ name, error: last.error ?? "It did not start." }] : [];
      });
    },
    offFor(name: string): string[] {
      const server = deps.servers()[name];
      return server ? deps.users(name).filter((bot) => checkOf(name, server, bot.id)?.ok === false).map((bot) => bot.id) : [];
    },
    engineFailed(botId: string, names: readonly string[]): void {
      const servers = deps.servers();
      for (const name of names) if (servers[name]) void check(name, servers[name], botId);
    },
    changed(name: string): void {
      delete state[name];
      save();
      checkUsers(name, true);
    },
    checkAll(): void {
      for (const name of Object.keys(deps.servers())) checkUsers(name, false);
    },
    async settled(): Promise<void> {
      while (running.size) await Promise.all(running.values());
    },
  };
}
