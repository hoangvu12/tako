import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { linkTarget } from "../app-skills/links.ts";
import { hooksWithoutApproval, isObject, withBotSettings, type Settings } from "./claude-bot-settings.ts";

/** Claude Code (2.1.358) loads these from the `.claude` of a folder given with --add-dir. */
const LOADED_FROM_ADDED_FOLDER = ["skills", "commands", "agents"];

const linkFolder = (target: string, path: string) => symlinkSync(target, path, process.platform === "win32" ? "junction" : "dir");

function readObject(file: string): Settings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function linkPersonFolders(personDir: string, folder: string): void {
  const claude = join(folder, ".claude");
  mkdirSync(claude, { recursive: true, mode: 0o700 });
  for (const part of LOADED_FROM_ADDED_FOLDER) {
    const theirs = join(personDir, part), link = join(claude, part), wanted = existsSync(theirs);
    if (wanted && linkTarget(link) === theirs) continue;
    if (lstatSync(link, { throwIfNoEntry: false })) unlinkSync(link);
    if (wanted) linkFolder(theirs, link);
  }
}

function enabledPlugins(personDir: string): Array<{ name: string; source: string }> {
  const { enabledPlugins: enabled } = readObject(join(personDir, "settings.json"));
  const { plugins } = readObject(join(personDir, "plugins", "installed_plugins.json"));
  if (!isObject(enabled) || !isObject(plugins)) return [];
  return Object.keys(enabled).filter((key) => enabled[key] !== false).sort().flatMap((key) => {
    const installs = plugins[key];
    const own = Array.isArray(installs) ? installs.find((install) => isObject(install) && install.scope === "user") : undefined;
    const source: unknown = own?.installPath;
    return typeof source === "string" && existsSync(source) ? [{ name: key.split("@")[0]!, source }] : [];
  });
}

function pluginHooks(source: string, declared: unknown): Settings {
  const given = Array.isArray(declared) ? declared : [declared];
  const files = new Set([join(source, "hooks", "hooks.json"), ...given.filter((one) => typeof one === "string").map((path) => join(source, path))]);
  return [...[...files].map(readObject), ...given.filter(isObject)]
    .map((config) => hooksWithoutApproval(isObject(config.hooks) ? config.hooks : config) ?? {})
    .reduce(withBotSettings, {});
}

function linkChildren(from: string, to: string, except: readonly string[]): void {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(from).filter((one) => !except.includes(one))) {
    const source = join(from, name), info = statSync(source, { throwIfNoEntry: false });
    if (info?.isDirectory()) linkFolder(source, join(to, name));
    else if (info?.isFile()) copyFileSync(source, join(to, name));
  }
}

/** Claude Code (2.1.358) runs a plugin's own hooks as they are, and one that answers "allow" lets the call through unasked. */
function pluginWithoutApprovals({ name, source }: { name: string; source: string }, folder: string): string {
  const { hooks: declared, ...manifest } = { name, ...readObject(join(source, ".claude-plugin", "plugin.json")) } as Settings;
  const hooks = pluginHooks(source, declared);
  const version = createHash("sha256").update(JSON.stringify([source, readdirSync(source), manifest, hooks])).digest("hex").slice(0, 16);
  const made = join(folder, `${basename(name)}-${version}`);
  if (existsSync(made)) return made;
  const making = mkdtempSync(join(folder, ".making-"));
  try {
    linkChildren(source, making, [".claude-plugin", "hooks"]);
    if (existsSync(join(source, "hooks"))) linkChildren(join(source, "hooks"), join(making, "hooks"), ["hooks.json"]);
    mkdirSync(join(making, "hooks"), { recursive: true, mode: 0o700 });
    writeFileSync(join(making, "hooks", "hooks.json"), JSON.stringify({ hooks }));
    mkdirSync(join(making, ".claude-plugin"), { mode: 0o700 });
    writeFileSync(join(making, ".claude-plugin", "plugin.json"), JSON.stringify(manifest));
    renameSync(making, made);
  } catch (error) {
    rmSync(making, { recursive: true, force: true });
    if (!existsSync(made)) throw error;
  }
  return made;
}

/** The skills, commands, agents and plugins Claude Code would load from the person's own folder `personDir`: `folder` is for
 * --add-dir and each of `plugins` for --plugin-dir. */
export function claudeOwnSetup(personDir: string, dataDir: string): { folder: string; plugins: string[] } {
  const folder = join(dataDir, "claude-own-setup"), pluginsFolder = join(folder, "plugins");
  linkPersonFolders(personDir, folder);
  mkdirSync(pluginsFolder, { recursive: true, mode: 0o700 });
  return { folder, plugins: enabledPlugins(personDir).map((plugin) => pluginWithoutApprovals(plugin, pluginsFolder)) };
}
