// A bot's own Claude Code settings (`.claude/settings.json` in its working folder, else in its own folder) for a turn
// that runs in another folder: a thread's own folder, or one chosen for the thread.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import { SPAWNED_PROXIES } from "../proxy-paths.ts";

type Settings = Record<string, unknown>;

/** Far above any real settings file; only bounds what is read for a turn. */
const MAX_BYTES = 1024 * 1024;

const isObject = (value: unknown): value is Settings => typeof value === "object" && value !== null && !Array.isArray(value);

/** `value`'s entries that `keep` maps to something, or undefined when none does. */
function entriesOf(value: unknown, keep: (entry: unknown, name: string) => unknown): Settings | undefined {
  if (!isObject(value)) return undefined;
  const entries = Object.entries(value).map(([name, entry]) => [name, keep(entry, name)] as const).filter(([, entry]) => entry !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

const isMatcher = (entry: unknown) => isObject(entry) && (entry.matcher === undefined || typeof entry.matcher === "string") &&
  Array.isArray(entry.hooks) && entry.hooks.every((hook) => isObject(hook) && typeof hook.type === "string");

const nonEmpty = <T>(list: T[]): T[] | undefined => list.length ? list : undefined;

/** null when there is nothing to take: no regular file there, not JSON, or the turn's own folder's, which Claude Code reads itself. */
function readBotSettings(file: string, cwd: string): unknown {
  try {
    const real = realpathSync(file);
    // Never through a link: the bot can write this folder, and the file is read here, outside any box it runs in.
    if (real !== join(realpathSync(dirname(dirname(file))), ".claude", "settings.json")) return null;
    try {
      if (realpathSync(join(cwd, ".claude", "settings.json")) === real) return null;
    } catch {}
    // O_NONBLOCK: a planted FIFO must not hang the open.
    const fd = openSync(real, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK));
    try {
      const stat = fstatSync(fd);
      return stat.isFile() && stat.size <= MAX_BYTES ? JSON.parse(readFileSync(fd, "utf8")) : null;
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** What a turn takes from the bot's settings file: its hooks, plugins, permission rules and env. They ride in
 * dusk bot's own --settings file (Claude Code takes one), and Claude Code 2.1.312 drops a whole settings file when a
 * field it knows has the wrong type, so only these, each checked, come along. An env name the turn's process already
 * has keeps dusk bot's value. */
export function botSettingsFor(file: string | undefined, cwd: string, processEnv: Record<string, string | undefined>): Settings {
  const parsed = file ? readBotSettings(file, cwd) : null;
  return isObject(parsed) ? carried(parsed, processEnv) : {};
}

const definedOnly = (settings: Settings): Settings => Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined));

const compactWindow = (value: unknown) => typeof value === "number" || value === "auto" ? value : undefined;

const compaction = (parsed: Settings): Settings => definedOnly({
  autoCompactWindow: compactWindow(parsed.autoCompactWindow),
  autoCompactEnabled: typeof parsed.autoCompactEnabled === "boolean" ? parsed.autoCompactEnabled : undefined,
  modelSettings: entriesOf(parsed.modelSettings, (model) => {
    const autoCompactWindow = isObject(model) ? compactWindow(model.autoCompactWindow) : undefined;
    return autoCompactWindow === undefined ? undefined : { autoCompactWindow };
  }),
});

/** The auto-compact choices in the `settings.json` of the Claude Code config folder `dir`, which `--setting-sources
 * project` leaves out. */
export function compactionSettingsFor(dir: string): Settings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
    return isObject(parsed) ? compaction(parsed) : {};
  } catch {
    return {};
  }
}

function carried(parsed: Settings, processEnv: Record<string, string | undefined>): Settings {
  return definedOnly({
    ...compaction(parsed),
    hooks: entriesOf(parsed.hooks, (matchers) => Array.isArray(matchers) ? nonEmpty(matchers.filter(isMatcher)) : undefined),
    enabledPlugins: entriesOf(parsed.enabledPlugins, (on) =>
      typeof on === "boolean" || (Array.isArray(on) && on.every((item) => typeof item === "string")) ? on : undefined),
    extraKnownMarketplaces: entriesOf(parsed.extraKnownMarketplaces, (marketplace) => isObject(marketplace) ? marketplace : undefined),
    permissions: entriesOf(parsed.permissions, (rules, key) => ["allow", "ask", "deny", "additionalDirectories"].includes(key) && Array.isArray(rules)
      ? nonEmpty(rules.filter((rule) => typeof rule === "string")) : undefined),
    env: entriesOf(parsed.env, (value, name) => typeof value === "string" && !Object.hasOwn(processEnv, name) ? value : undefined),
  });
}

/** A command hook that runs `script` with this app's own Node. Claude Code runs a `command` alone as a shell line: sh on
 * macOS and Linux; on Windows Git Bash, or PowerShell when Git Bash is missing, and the two quote differently. Given `args`
 * (2.1.139), it starts `command` itself. JSON quoting is not shell quoting: $(), backticks and $names expand inside double quotes. */
export function nodeHook(script: string, args: readonly string[] = [], platform: NodeJS.Platform = process.platform): { command: string; args?: string[] } {
  if (platform === "win32") return { command: process.execPath, args: [script, ...args] };
  return { command: [process.execPath, script, ...args].map((part) => `'${part.replace(/'/g, "'\\''")}'`).join(" ") };
}

type Matcher = { matcher?: string; hooks: Array<{ type: string; command?: unknown; args?: unknown; shell?: unknown }> };

/** `matcher`'s command hooks, each run by `hooks/own-hook.ts`, or undefined when it has none. */
function holdingBackOnly({ hooks, ...matcher }: Matcher): Matcher | undefined {
  const held = hooks.flatMap(({ command, args, shell, ...hook }) => (hook.type === "command" && typeof command === "string"
    ? [{ ...hook, ...nodeHook(SPAWNED_PROXIES.ownHook, [typeof shell === "string" ? shell : "", command, ...(Array.isArray(args) ? args.map(String) : [])]) }] : []));
  return held.length ? { ...matcher, hooks: held } : undefined;
}

/** What a turn takes from the person's own `settings.json` in `dir`: what a bot's settings carry and its commit and PR
 * attribution, but nothing that could widen what the bot may do or change its account or model: of its permissions only the
 * deny and ask rules, of its hooks none that answers a permission request and no approval from one before a tool call, no
 * env name of Claude's own, and no plugins, whose skills the app doesn't manage. `names` are the person's servers that a
 * turn mounts under another name: a rule about one holds under both, for a project's server can have the first. */
export function userSettingsFor(dir: string, processEnv: Record<string, string | undefined>, names: ReadonlyArray<readonly [string, string]> = []): Settings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
  } catch {
    return {};
  }
  if (!isObject(parsed)) return {};
  const bothNames = (text: string) => [...new Set([text, names.reduce((said, [theirs, name]) => {
    const prefix = `mcp__${theirs.replace(/[^\w-]/g, "_")}`;
    return said === prefix ? `mcp__${name}` : said.replaceAll(`${prefix}__`, `mcp__${name}__`);
  }, text)])];
  const { permissions, env, hooks, enabledPlugins: _plugins, extraKnownMarketplaces: _marketplaces, ...rest } = carried(parsed, processEnv);
  return definedOnly({
    ...rest,
    hooks: entriesOf(hooks, (matchers, event) => {
      if (event === "PermissionRequest") return undefined;
      const own = (matchers as Matcher[]).map((entry) => (entry.matcher === undefined ? entry : { ...entry, matcher: bothNames(entry.matcher).join("|") }));
      return event === "PreToolUse" ? nonEmpty(own.map(holdingBackOnly).filter((entry) => entry !== undefined)) : own;
    }),
    permissions: entriesOf(permissions, (rules, key) => key === "deny" || key === "ask" ? (rules as string[]).flatMap(bothNames) : undefined),
    env: entriesOf(env, (value, name) => /^(ANTHROPIC|CLAUDE)_/.test(name) ? undefined : value),
    attribution: entriesOf(parsed.attribution, (value, key) =>
      (key === "commit" || key === "pr") && typeof value === "string" || key === "sessionUrl" && typeof value === "boolean" ? value : undefined),
  });
}

/** The person's own CLAUDE.md in `dir`, introduced as Claude Code introduces it, or null when there is none. */
export function userInstructionsFor(dir: string): string | null {
  const path = join(dir, "CLAUDE.md");
  try {
    const text = readFileSync(path, "utf8").trim();
    return text ? `Contents of ${path} (user's private global instructions for all projects):\n\n${text}` : null;
  } catch {
    return null;
  }
}

/** Claude Code's rule for two settings sources, `own` the later: objects merge, lists join, a value replaces. */
export function withBotSettings(bot: Settings, own: Settings): Settings {
  return merged(bot, own) as Settings;
}

function merged(base: unknown, over: unknown): unknown {
  if (Array.isArray(base) && Array.isArray(over)) return [...base, ...over.filter((item) => !base.includes(item))];
  if (!isObject(base) || !isObject(over)) return over;
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(over)])].map((key) => [key,
    !Object.hasOwn(over, key) ? base[key] : Object.hasOwn(base, key) ? merged(base[key], over[key]) : over[key]]));
}
