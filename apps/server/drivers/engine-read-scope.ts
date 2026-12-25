// Security: what an engine's own file tools may not touch: the server's data folder minus this bot's own folders, the
// server's SSH keys and app settings, and Tako's other install folders. The engines enforce these rules themselves.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { savedFilesDir, taskWorkspaceIds, under } from "../conversation-folders.ts";
import { AGENT_TOOLS_DIR } from "../tool-output-file.ts";

const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Hidden even before they exist, so a warm engine process does not miss one made after it started. */
const ALWAYS_HIDDEN_DATA = ["config.json", "config.json.last-good", "messages.db", "runtime.db", "bots.json", "engine-homes", "providers", "ssh", "people", "browser", "e2b",
  "email.json.enc", "email-key", "logins.json.enc", "logins-key", "contacts.json.enc", "contacts-key", "app-tokens.json.enc", "app-tokens-key",
  "app-accounts.json.enc", "api-keys.json.enc", "api-keys-of-this-device.json.enc", "browser-engine-key", "webhook-key", "seal-identity.key"];
const INSTALL_FAMILIES = [["/var/lib", "tako"], ["/etc", "tako"], ["/run", "tako"]] as const;

export interface ReadScopeInput {
  dataDir: string;
  home: string;
  cwd: string;
  botId?: string;
  threadId: string;
  extraReadOnly?: readonly string[];
}

export interface EngineReadScope {
  /** Files and folders (with everything below) no engine file tool may read or change. */
  hidden: string[];
  /** Folders besides the working folder the turn reads. */
  readable: string[];
  readOnly: string[];
  /** Readable folders filled during the turn, which must exist before it starts. */
  missing: string[];
  closedFolders: string[];
  ownPaths: string[];
}

const children = (path: string): string[] => {
  try { return readdirSync(path).map((name) => join(path, name)); } catch { return []; }
};

/** `root` whole, or, when it holds a kept path, each of its entries that holds none, down to the kept ones. A root inside
 * a kept path (a working folder that is HOME) stays hidden. */
function around(root: string, keep: readonly string[]): string[] {
  if (keep.includes(root)) return [];
  if (!keep.some((path) => under(path, root))) return [root];
  return children(root).flatMap((child) => around(child, keep));
}

export function engineReadScope(input: ReadScopeInput): EngineReadScope {
  const dataDir = resolve(input.dataDir), home = resolve(input.home), cwd = resolve(input.cwd);
  const ids = taskWorkspaceIds(cwd, dataDir);
  const botId = input.botId && ID.test(input.botId) ? input.botId : ids?.botId;
  const own = botId ? join(dataDir, "workspaces", botId) : null;
  const soul = botId ? join(dataDir, "bots", botId) : null;
  const saved = ids ? savedFilesDir(dataDir, ids.botId, ids.threadId) : null;
  // a chat working in a project folder still reads its own folder: compaction saves the folded tool results there
  const chat = botId && ID.test(input.threadId) ? join(dataDir, "task-workspaces", botId, input.threadId) : null;
  const outputs = chat ? join(chat, AGENT_TOOLS_DIR) : null;
  const skills = join(dataDir, "app-skills", "files");
  const granted = [...new Set([
    ...(own ? [own] : []),
    ...(chat && existsSync(chat) ? [chat] : []),
    ...(saved && existsSync(saved) ? [saved] : []),
    join(dataDir, "attachments"),
    ...(outputs ? [outputs] : []),
    ...(existsSync(skills) ? [skills] : []),
  ])];
  const readable = granted.filter((path) => !under(path, cwd));
  const readOnly = [...(soul ? [soul] : []), ...(input.extraReadOnly ?? [])];
  const ownPaths = [...granted, ...readOnly, skills,
    ...(botId ? [join(dataDir, "task-workspaces", botId)] : [])];
  const keep = [cwd, ...ownPaths];

  const outside = [
    join(home, ".ssh"),
    join(home, ".config"),
    ...[[home, ".tako"], ...INSTALL_FAMILIES].flatMap(([parent, prefix]) =>
      children(parent!).filter((path) => basename(path).startsWith(prefix!))),
  ];
  const roots = [...new Set([...children(dataDir), ...ALWAYS_HIDDEN_DATA.map((name) => join(dataDir, name))]), ...outside];
  const missing = outputs && readable.includes(outputs) && !existsSync(outputs) ? [outputs] : [];
  return { hidden: [...new Set(roots.flatMap((root) => around(root, keep)))], readable, readOnly, missing, closedFolders: [...new Set([dataDir, ...outside])], ownPaths };
}

/** A path in Claude Code's permission rule form: `//` is the filesystem root, Windows drives as `//c/...`, glob
 * characters escaped (Claude Code matches rules gitignore-style). */
export function claudeRulePath(path: string, platform: NodeJS.Platform = process.platform): string {
  const posix = platform === "win32"
    ? path.replace(/^([A-Za-z]):[\\/]?/, (_, drive: string) => `/${drive.toLowerCase()}/`).replace(/\\/g, "/")
    : path;
  return `/${posix.replace(/[*?[\]\\]/g, (char) => `\\${char}`)}`;
}

/** Deny rules for Claude Code: deny wins over any allow, including one from the bot's own settings. */
export function claudeDenyRules(scope: EngineReadScope, platform: NodeJS.Platform = process.platform): string[] {
  const rules: string[] = [];
  for (const path of scope.hidden) {
    const rule = claudeRulePath(path, platform);
    rules.push(`Read(${rule})`, `Read(${rule}/**)`, `Edit(${rule})`, `Edit(${rule}/**)`);
  }
  for (const path of scope.readOnly) {
    const rule = claudeRulePath(path, platform);
    rules.push(`Edit(${rule})`, `Edit(${rule}/**)`);
  }
  return rules;
}

export const CODEX_WORKSPACE_PROFILE = "tako-workspace";

type CodexFilesystem = Record<string, "read" | "write" | "none">;

const realPath = (path: string): string | null => {
  try { return realpathSync(path); } catch { return null; }
};

function readableOutside(folders: readonly string[]): string[] {
  const real = [...new Set(folders.flatMap((path) => [path, realPath(path) ?? path]))];
  const staysOutside = (path: string) => {
    const target = realPath(path);
    return target !== null && !real.some((folder) => under(target, folder) || under(folder, target));
  };
  return around("/", real).filter(staysOutside);
}

function codexLinuxReads({ closedFolders, ownPaths }: EngineReadScope, writable: readonly string[]): CodexFilesystem {
  const roots = writable.flatMap((path) => [path, realPath(path) ?? path]);
  const inWritable = (path: string) => roots.some((root) => under(path, root));
  const grants = [...readableOutside(closedFolders), ...ownPaths].filter((path) => !inWritable(path) && !/[*?[\]]/.test(path) && path !== "/dev" && path !== "/proc");
  const hidden = closedFolders.filter((path) => inWritable(path) || !ownPaths.some((own) => under(own, path)));
  const reopened = ownPaths.filter((path) => inWritable(path) && hidden.some((folder) => under(path, folder)));
  return {
    ":minimal": "read",
    ...Object.fromEntries(grants.map((path) => [path, "read" as const])),
    ...Object.fromEntries(hidden.map((path) => [path, "none" as const])),
    ...Object.fromEntries(reopened.map((path) => [path, "write" as const])),
  };
}

/** In a Codex `[permissions.<id>.filesystem]` table the narrower entry wins. */
export function codexReads(scope: EngineReadScope, writable: readonly string[]): CodexFilesystem {
  if (process.platform === "linux") return codexLinuxReads(scope, writable);
  return { ":root": "read", ...Object.fromEntries(scope.hidden.map((path) => [path, "none" as const])) };
}
