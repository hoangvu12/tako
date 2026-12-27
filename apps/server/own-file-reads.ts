// A bot reading its own files never needs the person: its standing instructions (SOUL.md), its skills with every
// revision, its memory and its conversation folders are its own, and an unattended run that waits for an approval to
// read them only stalls. Only plain reads count: one of the reading commands below made of plain words alone, or a read
// tool's own paths, with every path inside the bot's own folders once every link is followed.
import { lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import { isInside } from "./sentinel/paths.ts";

/** Commands that only read the files they name, with the flags that keep them that way: none that follows links out
 * (grep -R, rg -L), runs a program (rg --pre), follows a file forever (tail -f) or writes (sed -i). */
const READERS: Record<string, { flags: RegExp; valued?: RegExp; pattern?: boolean; script?: RegExp }> = {
  cat: { flags: /^-[nbsvAET]+$/ },
  head: { flags: /^-(?:[nqv]+|\d+)$/, valued: /^-[nc]$/ },
  tail: { flags: /^-(?:[nqv]+|\d+)$/, valued: /^-[nc]$/ },
  wc: { flags: /^-[lwcmL]+$/ },
  ls: { flags: /^-[laAhRt1SrdFpG]+$/ },
  nl: { flags: /^-[ba]+$/ },
  stat: { flags: /^-L$/ },
  grep: { flags: /^-(?:[nilcrvwxHhEFsoq]+|-color=never)$/, valued: /^-[ABCm]$/, pattern: true },
  rg: { flags: /^-(?:[nilcvwxHhFsS]+|-no-heading|-color=never)$/, valued: /^-[ABCmg]$/, pattern: true },
  sed: { flags: /^-n$/, script: /^(?:\d+|\$)(?:,(?:\d+|\$))?p$/ },
};

/** One plain word: letters, digits and the punctuation of paths and numbers, or a whole quoted string the shell expands
 * nothing in, each ending at a space or the end. No glob, variable, substitution, redirection, pipe or second command can
 * be one. */
const WORD = /[ \t]*(?:'([^']*)'|"([^"$`\\!]*)"|([\w./~+@%:,=-]+))(?=[ \t]|$)/y;

function words(command: string): string[] | null {
  if (/[\0\r\n]/.test(command)) return null;
  const text = command.trim(), out: string[] = [];
  for (let index = 0; index < text.length;) {
    WORD.lastIndex = index;
    const found = WORD.exec(text);
    if (!found) return null;
    // A bare word with a ~ anywhere (bash expands one after an =, as in foo=~/x) or starting with = (zsh's =cmd) is the
    // shell's to expand, to a home, the folder it was in before or a command's own path, none of which is checked here.
    if (found[3] !== undefined && (found[3].includes("~") || found[3].startsWith("="))) return null;
    out.push(found[1] ?? found[2] ?? found[3]!);
    index = WORD.lastIndex;
  }
  return out.length ? out : null;
}

export function readOnlyPaths(command: string): string[] | null {
  const parts = words(command);
  if (!parts) return null;
  const [name, ...rest] = parts;
  const reader = Object.hasOwn(READERS, name!) ? READERS[name!] : undefined;
  if (!reader) return null;
  const paths: string[] = [];
  let patternTaken = !reader.pattern, scriptTaken = !reader.script, endOfFlags = false;
  for (let index = 0; index < rest.length; index++) {
    const word = rest[index]!;
    if (!endOfFlags && word === "--") { endOfFlags = true; continue; }
    if (!endOfFlags && word.startsWith("-") && word !== "-") {
      if (reader.valued?.test(word)) { if (++index >= rest.length) return null; continue; }
      if (!reader.flags.test(word)) return null;
      continue;
    }
    if (!scriptTaken) { if (!reader.script!.test(word)) return null; scriptTaken = true; continue; }
    if (!patternTaken) { patternTaken = true; continue; }
    if (word === "-") return null;
    paths.push(word);
  }
  return scriptTaken && patternTaken && paths.length ? paths : null;
}

/** The files a read tool's ask names (Claude's Read, Grep, Glob, LS, NotebookRead), or undefined for any other tool or
 * a search that could reach past the path it names. */
export function readToolPaths(tool: unknown, input: unknown): string[] | undefined {
  if (typeof tool !== "string" || !input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const fields = input as Record<string, unknown>;
  const path = tool === "Read" ? fields.file_path : tool === "NotebookRead" ? fields.notebook_path
    : tool === "Grep" || tool === "LS" ? fields.path
    : tool === "Glob" && typeof fields.pattern === "string" && !fields.pattern.split(/[\\/]/).includes("..") && !isAbsolute(fields.pattern) ? fields.path
    : undefined;
  return typeof path === "string" && isAbsolute(path) ? [path] : undefined;
}

export function acpReadPaths(toolCall: { kind?: unknown; locations?: unknown; rawInput?: unknown }): string[] | undefined {
  if (toolCall.kind !== "read") return undefined;
  const input = toolCall.rawInput && typeof toolCall.rawInput === "object" && !Array.isArray(toolCall.rawInput) ? toolCall.rawInput as Record<string, unknown> : {};
  const located = Array.isArray(toolCall.locations) ? toolCall.locations.map((location) => (location as { path?: unknown })?.path) : [];
  const paths = [...located, input.filePath, input.file_path, input.path].filter((path): path is string => typeof path === "string");
  return paths.length && paths.every((path) => isAbsolute(path)) ? [...new Set(paths)] : undefined;
}

function real(path: string): string | null {
  try { return realpathSync(path); } catch { return null; }
}

/** The bot's own folders and files, as they are on disk: its folder, its conversation folders and its SOUL.md. */
export function ownReadRoots(dataDir: string, botId: string): string[] {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(botId)) return [];
  return [join(dataDir, "workspaces", botId), join(dataDir, "task-workspaces", botId), join(dataDir, "bots", botId, "SOUL.md")]
    .flatMap((root) => real(root) ?? []);
}

function changedPaths(input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  const { file_path, filePath, notebook_path, path, locations, changes } = input as Record<string, unknown>;
  return [file_path, filePath, notebook_path, path, ...[locations, changes].flatMap((list) => Array.isArray(list) ? list.map((one) => (one as { path?: unknown } | null)?.path) : [])]
    .filter((named): named is string => typeof named === "string");
}

function realWhereNew(path: string): string | null {
  const parent = dirname(path);
  try {
    if (lstatSync(path, { throwIfNoEntry: false })) return real(path);
  } catch {
    return null;
  }
  const above = parent === path ? null : realWhereNew(parent);
  return above && join(above, basename(path));
}

export function changesOwnChatFile(dataDir: string, botId: string, threadId: string, input: unknown): boolean {
  const paths = changedPaths(input), own = real(join(dataDir, "task-workspaces", botId, threadId));
  return own !== null && paths.length > 0 && paths.every((path) => {
    const full = isAbsolute(path) ? realWhereNew(resolve(path)) : null;
    return full !== null && isInside(full, own);
  });
}

/** Security: an AI engine, or the git it runs, obeys these from the folder it works in. A folder with a HEAD can be a git repository of its own. */
const OBEYED_BY_ENGINES = /^(?:\..*|(?:agents|claude|gemini|qwen|hermes|soul)(?:\..+)?\.md|opencode\.jsonc?|head)$/u;
const asTheDiskReadsIt = (name: string) => name.normalize("NFKC").toLowerCase().replace(/:.*$/u, "").replace(/[. ]+$/u, "");

function movesTo(input: unknown): string[] {
  const { files } = (input ?? {}) as { files?: unknown };
  return Array.isArray(files) ? files.flatMap((file: { movePath?: unknown } | null) => (typeof file?.movePath === "string" ? file.movePath : [])) : [];
}

export function changesOwnWork(dataDir: string, botId: string, threadId: string, tool: string, input: unknown): boolean {
  const own = real(join(dataDir, "task-workspaces", botId, threadId)), moved = movesTo(input);
  if (own === null || tool === "move" || !changesOwnChatFile(dataDir, botId, threadId, input)) return false;
  if (moved.length && !changesOwnChatFile(dataDir, botId, threadId, { locations: moved.map((path) => ({ path })) })) return false;
  return [...changedPaths(input), ...moved].every((path) =>
    !relative(own, realWhereNew(resolve(path))!).split(/[\\/]/u).some((name) => OBEYED_BY_ENGINES.test(asTheDiskReadsIt(name))));
}

/** Every path exists and is inside one of `roots` once its links are followed. */
export function readsOnly(paths: readonly string[], cwd: string, roots: readonly string[]): boolean {
  if (!paths.length || !roots.length) return false;
  return paths.every((path) => {
    const full = real(resolve(cwd, path));
    return full !== null && roots.some((root) => isInside(full, root));
  });
}

export function readsOwnFiles(dataDir: string, botId: string, ask: { command?: { command: string; cwd: string }; reads?: readonly string[] }): boolean {
  const roots = ownReadRoots(dataDir, botId);
  if (ask.reads?.length) return readsOnly(ask.reads, "/", roots);
  const paths = ask.command ? readOnlyPaths(ask.command.command) : null;
  return Boolean(paths && ask.command && readsOnly(paths, ask.command.cwd, roots));
}
