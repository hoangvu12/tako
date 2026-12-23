import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { parseSkillMd, scanSkillText, withSkillName } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";

export interface SkillFile {
  path: string;
  content: string;
  executable: boolean;
}

export interface SkillText {
  skillMd: string;
  /** The text files beside SKILL.md, by path inside the skill. */
  files: readonly SkillFile[];
}

export const APP_SKILLS_DIR = join(DATA_DIR, "app-skills");
const FILES_DIR = join(APP_SKILLS_DIR, "files");

const sha256 = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

const revisionOfHashes = (hashes: ReadonlyArray<{ path: string; sha256: string }>) =>
  sha256([...hashes].sort((a, b) => (a.path < b.path ? -1 : 1)).map((file) => `${file.path}\0${file.sha256}\n`).join(""));

const hashWithoutName = (skillMd: string) => sha256(withSkillName(skillMd, ""));

/** The same for a skill under any name: the list may give it another one. */
export const revisionOf = (text: SkillText): string =>
  revisionOfHashes([{ path: "SKILL.md", sha256: hashWithoutName(text.skillMd) }, ...text.files.map((file) => ({ path: file.path, sha256: sha256(file.content) }))]);

/** README.md beside readme.md, or a file named as a folder: a disk that ignores case cannot hold both, so the first stays. */
export function withDistinctPaths(text: SkillText): SkillText {
  const taken = new Set(["skill.md"]);
  const folders = new Set<string>();
  const files = text.files.filter((file) => {
    const path = file.path.toLowerCase();
    const parents = path.split("/").slice(0, -1).map((_, depth, parts) => parts.slice(0, depth + 1).join("/"));
    if (taken.has(path) || folders.has(path) || parents.some((parent) => taken.has(parent))) return false;
    taken.add(path);
    for (const parent of parents) folders.add(parent);
    return true;
  });
  return { skillMd: text.skillMd, files };
}

const MAX_WARNINGS = 20;

export function skillTextWarnings(text: SkillText): string[] {
  const all = [...new Set([...scanSkillText(text.skillMd), ...text.files.flatMap((file) => scanSkillText(file.content).map((warning) => `${file.path}: ${warning}`))])];
  return all.length > MAX_WARNINGS ? [...all.slice(0, MAX_WARNINGS), `${all.length - MAX_WARNINGS} more warnings in its files`] : all;
}

export const skillFolder = (skill: { name: string; revision: string }): string => join(FILES_DIR, skill.revision.slice(0, 16), skill.name);

export function readFileNoFollow(path: string): Buffer | null {
  let fd: number | null = null;
  try {
    fd = openSync(path, constants.O_RDONLY | (process.platform === "win32" ? 0 : constants.O_NOFOLLOW));
    return fstatSync(fd).isFile() ? readFileSync(fd) : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

const MAX_DEPTH = 16;

/** Every file below `folder`; null when anything there is not a plain file or folder. */
function plainFiles(folder: string): Array<{ path: string; full: string; stamp: string; executable: boolean }> | null {
  const found: Array<{ path: string; full: string; stamp: string; executable: boolean }> = [];
  const walk = (at: string, prefix: string, depth: number): boolean => readdirSync(at).every((name) => {
    const full = join(at, name), path = `${prefix}${name}`, info = lstatSync(full);
    if (info.isDirectory()) return depth < MAX_DEPTH && walk(full, `${path}/`, depth + 1);
    if (!info.isFile()) return false;
    found.push({ path, full, stamp: `${info.ino} ${info.size} ${info.mtimeMs} ${info.ctimeMs}`, executable: (info.mode & 0o100) !== 0 });
    return true;
  });
  try {
    return lstatSync(folder).isDirectory() && walk(folder, "", 0) ? found : null;
  } catch {
    return null;
  }
}

const checked = new Map<string, { stamps: string; revision: string }>();

const isNamed = (skillMd: string, name: string) => {
  const parsed = parseSkillMd(skillMd);
  return !("error" in parsed) && parsed.name === name;
};

function revisionOnDisk(folder: string): string | null {
  const files = plainFiles(folder);
  if (!files) return null;
  const stamps = files.map((file) => `${file.path} ${file.stamp}`).sort().join("\n");
  const known = checked.get(folder);
  if (known?.stamps === stamps) return known.revision;
  const hashes = files.flatMap((file) => {
    const bytes = readFileNoFollow(file.full);
    if (!bytes || (file.path === "SKILL.md" && !isNamed(bytes.toString("utf8"), basename(folder)))) return [];
    return [{ path: file.path, sha256: file.path === "SKILL.md" ? hashWithoutName(bytes.toString("utf8")) : sha256(bytes) }];
  });
  if (hashes.length !== files.length) return null;
  const revision = revisionOfHashes(hashes);
  checked.set(folder, { stamps, revision });
  return revision;
}

/** Whether the kept files are still what the list says: a bot can reach them on a computer without a bot box. */
export const filesIntact = (skill: { name: string; revision: string }): boolean => revisionOnDisk(skillFolder(skill)) === skill.revision;

/** False while another device's skill has not brought its files here yet. */
export const filesHere = (skill: { name: string; revision: string }): boolean => lstatSync(skillFolder(skill), { throwIfNoEntry: false }) !== undefined;

/** On Windows a read-only file can stop the folder holding it from being removed. */
const fileMode = (executable: boolean) => (process.platform === "win32" ? 0o600 : executable ? 0o500 : 0o400);

export function keepSkillFiles(skill: { name: string; revision: string }, text: SkillText): void {
  if (filesIntact(skill)) return;
  const skillMd = isNamed(text.skillMd, skill.name) ? text.skillMd : withSkillName(text.skillMd, skill.name);
  const folder = skillFolder(skill), staged = join(FILES_DIR, `.staged-${randomUUID()}`), replaced = join(FILES_DIR, `.replaced-${randomUUID()}`);
  try {
    for (const file of [{ path: "SKILL.md", content: skillMd, executable: false }, ...text.files]) {
      const path = join(staged, file.path);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, file.content, { mode: fileMode(file.executable), flag: "wx" });
    }
    mkdirSync(dirname(folder), { recursive: true, mode: 0o700 });
    if (lstatSync(folder, { throwIfNoEntry: false })) renameSync(folder, replaced);
    renameSync(staged, folder);
  } finally {
    rmSync(staged, { recursive: true, force: true });
    rmSync(replaced, { recursive: true, force: true });
  }
}

/** A plain skill folder's text, scripts keeping their executable bit. */
export function readSkillFolder(folder: string): SkillText | null {
  let skillMd: string | null = null;
  const files: SkillFile[] = [];
  for (const { path, full, executable } of plainFiles(folder) ?? []) {
    const content = readFileNoFollow(full)?.toString("utf8");
    if (content === undefined) return null;
    if (path === "SKILL.md") skillMd = content;
    else files.push({ path, content, executable });
  }
  return skillMd === null ? null : { skillMd, files };
}

export const readKeptText = (skill: { name: string; revision: string }): SkillText | null => (filesIntact(skill) ? readSkillFolder(skillFolder(skill)) : null);

export function dropFilesExcept(kept: ReadonlyArray<{ revision: string }>): void {
  const names = new Set(kept.map((skill) => skill.revision.slice(0, 16)));
  let folders: string[] = [];
  try {
    folders = readdirSync(FILES_DIR);
  } catch {}
  for (const folder of folders) if (!names.has(folder)) rmSync(join(FILES_DIR, folder), { recursive: true, force: true });
}
