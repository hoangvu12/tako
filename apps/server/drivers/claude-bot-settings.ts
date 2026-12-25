// A bot's own Claude Code settings (`.claude/settings.json` in its working folder, else in its own folder) for a turn
// that runs in another folder: a thread's own folder, or one chosen for the thread.
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import { execCli } from "../procs.ts";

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
    // Security: never through a link: the bot can write this folder.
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
 * Tako's own --settings file (Claude Code takes one), and Claude Code 2.1.312 drops a whole settings file when a
 * field it knows has the wrong type, so only these, each checked, come along. An env name the turn's process already
 * has keeps Tako's value. */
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

const envTakoLeavesUnset = (env: unknown, processEnv: Record<string, string | undefined>) =>
  entriesOf(env, (value, name) => Object.hasOwn(processEnv, name) ? undefined : value);

export const withoutTakoEnv = (settings: Settings, processEnv: Record<string, string | undefined>): Settings =>
  definedOnly({ ...settings, env: envTakoLeavesUnset(settings.env, processEnv) });

function carried(parsed: Settings, processEnv: Record<string, string | undefined>): Settings {
  return definedOnly({
    ...compaction(parsed),
    hooks: entriesOf(parsed.hooks, (matchers) => Array.isArray(matchers) ? nonEmpty(matchers.filter(isMatcher)) : undefined),
    enabledPlugins: entriesOf(parsed.enabledPlugins, (on) =>
      typeof on === "boolean" || (Array.isArray(on) && on.every((item) => typeof item === "string")) ? on : undefined),
    extraKnownMarketplaces: entriesOf(parsed.extraKnownMarketplaces, (marketplace) => isObject(marketplace) ? marketplace : undefined),
    permissions: entriesOf(parsed.permissions, (rules, key) => ["allow", "ask", "deny", "additionalDirectories"].includes(key) && Array.isArray(rules)
      ? nonEmpty(rules.filter((rule) => typeof rule === "string")) : undefined),
    env: entriesOf(envTakoLeavesUnset(parsed.env, processEnv), (value) => typeof value === "string" ? value : undefined),
  });
}

/** Claude Code runs a `command` alone as a shell line: sh on macOS and Linux; on Windows Git Bash, or PowerShell when Git
 * Bash is missing, and the two quote differently. Given `args` (2.1.139), it starts `command` itself. JSON quoting is not
 * shell quoting: $(), backticks and $names expand inside double quotes. */
export function nodeHook(script: string, platform: NodeJS.Platform = process.platform): { command: string; args?: string[] } {
  if (platform === "win32") return { command: process.execPath, args: [script] };
  return { command: [process.execPath, script].map((part) => `'${part.replace(/'/g, "'\\''")}'`).join(" ") };
}

const DOCTOR_TIMEOUT_MS = 10_000;
const SKIPPED_BY_CLAUDE = /\b(?:was|entry|matcher) (?:ignored|removed|skipped)\b/;
const refusedByFile = new Map<string, { text: string; refused: Promise<Set<string> | null> }>();

/** The top-level fields of `file` that make Claude Code (2.1.354) drop a whole --settings file, as its own `doctor` names
 * them, or null when this Claude Code cannot say. */
function refusedFields(cli: string, file: string, text: string, env: NodeJS.ProcessEnv): Promise<Set<string> | null> {
  const key = JSON.stringify([cli, file]);
  const known = refusedByFile.get(key);
  if (known?.text === text) return known.refused;
  const refused = new Promise<Set<string> | null>((resolve) => {
    execCli(cli, ["--setting-sources", "project", "--settings", file, "doctor"],
      { timeout: DOCTOR_TIMEOUT_MS, env: { ...env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" }, cwd: dirname(file) }, (error, stdout) => {
        if (error || !stdout.startsWith("Claude Code doctor")) {
          refusedByFile.delete(key);
          return resolve(null);
        }
        const said = stdout.split("\n").filter((line) => !SKIPPED_BY_CLAUDE.test(line));
        resolve(new Set(said.flatMap((line) => /^- .+? › ([^.:]+)/.exec(line)?.[1] ?? [])));
      });
  });
  refusedByFile.set(key, { text, refused });
  return refused;
}

export async function userSettingsFor(dir: string, cli: string, processEnv: NodeJS.ProcessEnv, renamedServers: ReadonlyArray<readonly [string, string]> = []): Promise<Settings> {
  const file = join(dir, "settings.json");
  let text: string, parsed: unknown;
  try {
    text = readFileSync(file, "utf8");
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (!isObject(parsed)) return {};
  const refused = await refusedFields(cli, file, text, processEnv);
  const settings = refused ? Object.fromEntries(Object.entries(parsed).filter(([name]) => !refused.has(name))) : carried(parsed, processEnv);
  const underBothNames = (rule: string) => [...new Set([rule, renamedServers.reduce((said, [theirs, name]) => {
    const prefix = `mcp__${theirs.replace(/[^\w-]/g, "_")}`;
    return said === prefix ? `mcp__${name}` : said.replaceAll(`${prefix}__`, `mcp__${name}__`);
  }, rule)])];
  return definedOnly({
    ...settings,
    hooks: entriesOf(settings.hooks, (matchers) => Array.isArray(matchers) ? matchers.map((entry) =>
      isObject(entry) && typeof entry.matcher === "string" ? { ...entry, matcher: underBothNames(entry.matcher).join("|") } : entry) : undefined),
    permissions: entriesOf(settings.permissions, (rules) => Array.isArray(rules)
      ? rules.flatMap((rule) => typeof rule === "string" ? underBothNames(rule) : []) : rules),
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
