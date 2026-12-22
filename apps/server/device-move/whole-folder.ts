import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdtempSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { chmod, lstat, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { fileSha256, realFolders } from "../cloud-send-files.ts";
import { inSecretFolder } from "../secret-folder.ts";

const inFolder = z.string().refine((path) => !path.includes("\0") && path.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
export const wholeFolderSchema = z.object({
  files: z.array(z.object({ path: inFolder, size: z.number().int().min(0), sha256: z.string().regex(/^[a-f0-9]{64}$/u), runs: z.literal(true).optional() })),
  links: z.array(z.object({ path: inFolder, to: z.string() })),
});
export type WholeFolder = z.infer<typeof wholeFolderSchema>;

const OF_THE_DEVICE = /^(?:bots\/[^/]+\/data-tmp|skill-state\/[^/]+\/(?:managed-links\.json|task-links|link-removal))(?:\/|$)/u;
const MADE_BY_THE_APP = /^[^/]+\/[^/]+\/(?:[^/]+\/)?\.(?:claude|agents|grok)\//u;
const REAL_NAMES = "Real names";
const MOST_AT_ONCE = 5_000;
const LONGEST_NAME_BYTES = 255;

type Found = { path: string; full: string } & ({ is: "file" } | { is: "link"; to: string | null });

async function* everythingIn(dataDir: string, folder: string): AsyncGenerator<Found> {
  const root = join(dataDir, folder);
  if (!existsSync(root)) return;
  for (const entry of (await readdir(root, { recursive: true, withFileTypes: true })).sort((a, b) => (join(a.parentPath, a.name) < join(b.parentPath, b.name) ? -1 : 1))) {
    const full = join(entry.parentPath, entry.name);
    const path = `${folder}/${relative(root, full).split(sep).join("/")}`;
    if (OF_THE_DEVICE.test(path)) continue;
    if (entry.isFile()) yield { path, full, is: "file" };
    else if (entry.isSymbolicLink() && !MADE_BY_THE_APP.test(path)) {
      const target = relative(root, resolve(dirname(full), readlinkSync(full)));
      const inside = target !== "" && !isAbsolute(target) && target.split(sep)[0] !== "..";
      yield { path, full, is: "link", to: inside ? `${folder}/${target.split(sep).join("/")}` : null };
    }
  }
}

export async function wholeFolder(dataDir: string, folders: readonly string[], besides: readonly string[] = []): Promise<WholeFolder> {
  const files: WholeFolder["files"] = [];
  const add = async (path: string, full: string) => {
    const { size, mtimeMs, mode } = await lstat(full);
    files.push({ path, size, sha256: await fileSha256(full, size, mtimeMs), ...(mode & 0o100 ? { runs: true as const } : {}) });
  };
  const links: WholeFolder["links"] = [];
  for (const folder of folders) {
    for await (const found of everythingIn(dataDir, folder)) {
      if (inSecretFolder(found.path)) continue;
      if (found.is === "link") { if (found.to) links.push({ path: found.path, to: found.to }); continue; }
      await add(found.path, found.full);
    }
  }
  for (const path of besides) await add(path, join(dataDir, path));
  return { files, links };
}

export async function notCopied(dataDir: string, folders: readonly string[]): Promise<{ signIns: string[]; links: string[] }> {
  const signIns: string[] = [];
  const links: string[] = [];
  for (const folder of folders) {
    for await (const found of everythingIn(dataDir, folder)) {
      const name = found.path.slice(folder.length + 1);
      if (inSecretFolder(found.path)) { if (found.is === "file") signIns.push(name); }
      else if (found.is === "link" && !found.to) links.push(name);
    }
  }
  return { signIns, links };
}

export async function* bytesOf(dataDir: string, files: WholeFolder["files"], partBytes: number): AsyncGenerator<Buffer> {
  let held: Buffer[] = [];
  let bytes = 0;
  const add = function* (chunk: Buffer) {
    held.push(chunk);
    bytes += chunk.length;
    if (bytes < partBytes) return;
    const all = Buffer.concat(held);
    let at = 0;
    for (; all.length - at >= partBytes; at += partBytes) yield all.subarray(at, at + partBytes);
    held = [all.subarray(at)];
    bytes = all.length - at;
  };
  for (const { path, size } of files) {
    let left = size;
    const reading = size ? createReadStream(join(dataDir, path), { end: size - 1, highWaterMark: partBytes }) : [];
    try {
      for await (const chunk of reading) { left -= (chunk as Buffer).length; yield* add(chunk as Buffer); }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    for (; left > 0; left -= partBytes) yield* add(Buffer.alloc(Math.min(left, partBytes)));
  }
  if (bytes) yield Buffer.concat(held);
}

export interface NamingRules { windows: boolean; foldsCase: boolean }

const refusedOnWindows = (name: string) => /[<>:"|?*\\\p{Cc}]|[. ]$/u.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name);
const allowed = (name: string, { windows }: NamingRules) => Buffer.byteLength(name) <= LONGEST_NAME_BYTES && !(windows && refusedOnWindows(name));

function safeName(real: string, nth: number): string {
  const plain = (text: string, most: number) => [...text.replace(/[^\p{L}\p{N} _-]/gu, "-")].slice(0, most).join("").trim();
  const ending = plain(extname(real).slice(1), 10);
  const hash = createHash("sha256").update(`${nth}${real}`).digest("hex").slice(0, 12);
  return `${plain(basename(real, extname(real)), 40)} ${hash}${ending ? `.${ending}` : ""}`.trim();
}

export function namesThere(paths: readonly string[], rules: NamingRules): Map<string, string> {
  interface Folder { there: string; taken: Set<string>; inside: Map<string, Folder> }
  const folder = (there: string): Folder => ({ there, taken: new Set(), inside: new Map() });
  const root = folder("");
  const key = (name: string) => (rules.foldsCase ? name.normalize("NFC").toLowerCase() : name);
  return new Map([...paths].sort().map((path) => {
    let at = root;
    for (const real of path.split("/")) {
      let next = at.inside.get(real);
      if (!next) {
        let name = real;
        for (let nth = 0; !allowed(name, rules) || at.taken.has(key(name)); nth++) name = safeName(real, nth);
        at.taken.add(key(name));
        next = folder(at.there ? `${at.there}/${name}` : name);
        at.inside.set(real, next);
      }
      at = next;
    }
    return [path, at.there];
  }));
}

function namingRules(scratch: string): NamingRules {
  const probe = mkdtempSync(join(scratch, "case-"));
  try {
    return { windows: process.platform === "win32", foldsCase: existsSync(join(scratch, basename(probe).toUpperCase())) };
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
}

export interface Destination {
  dataDir: string;
  arriving: string;
  folders: ReadonlyMap<string, string>;
  files: readonly string[];
  sharedFolder: string;
  realNamesIn: string;
}

function placed({ arriving, folders: own, files: single, sharedFolder }: Destination, { files, links }: WholeFolder): Map<string, string> {
  const folders = new Map([...own, [sharedFolder, sharedFolder]]);
  const paths = [...files.map(({ path }) => path).filter((path) => !single.includes(path)), ...links.flatMap(({ path, to }) => [path, to])];
  const insideOf = (path: string) => {
    const from = [...folders.keys()].find((folder) => path.startsWith(`${folder}/`));
    if (!from) throw new Error("This move only reaches its own bot.");
    return { from, inside: path.slice(from.length + 1) };
  };
  const rules = namingRules(dirname(arriving));
  const there = new Map(single.filter((path) => files.some((file) => file.path === path)).map((path) => [path, path]));
  for (const [from, to] of folders) {
    const inThis = paths.map(insideOf).filter((one) => one.from === from).map(({ inside }) => inside);
    for (const [inside, name] of namesThere(inThis, rules)) there.set(`${from}/${inside}`, `${to}/${name}`);
  }
  return there;
}

async function extras(to: Destination, folder: WholeFolder): Promise<string[]> {
  const kept = new Set<string>();
  const holds = new Set<string>();
  const keep = (path: string) => {
    kept.add(path);
    for (let at = posix.dirname(path); at !== "."; at = posix.dirname(at)) holds.add(at);
  };
  for (const path of placed(to, folder).values()) keep(path);
  const found = to.files.filter((path) => existsSync(join(to.dataDir, path))).map((path) => ({ path, folder: false }));
  for (const root of to.folders.values()) {
    for (const entry of await readdir(join(to.dataDir, root), { recursive: true, withFileTypes: true }).catch(() => [])) {
      const path = `${root}/${relative(join(to.dataDir, root), join(entry.parentPath, entry.name)).split(sep).join("/")}`;
      if (OF_THE_DEVICE.test(path) || (entry.isSymbolicLink() && MADE_BY_THE_APP.test(path))) keep(path);
      else found.push({ path, folder: entry.isDirectory() });
    }
  }
  return found.filter((one) => !(one.folder ? holds : kept).has(one.path)).map(({ path }) => path);
}

export async function removeExtras(to: Destination, folder: WholeFolder): Promise<void> {
  for (const path of await extras(to, folder)) await rm(join(to.dataDir, path), { recursive: true, force: true });
}

export async function isExactly(to: Destination, folder: WholeFolder): Promise<boolean> {
  return !(await missingFiles(to, folder)).length && !(await extras(to, folder)).length;
}

export async function missingFiles(to: Destination, folder: WholeFolder): Promise<number[]> {
  const there = placed(to, folder);
  const missing: number[] = [];
  for (const [index, { path, size, sha256 }] of folder.files.entries()) {
    const full = join(to.dataDir, there.get(path)!);
    const info = await lstat(full).catch(() => null);
    if (!info?.isFile() || info.size !== size || await fileSha256(full, size, info.mtimeMs) !== sha256) missing.push(index);
    if (missing.length === MOST_AT_ONCE) break;
  }
  return missing;
}

export async function placeFiles(to: Destination, folder: WholeFolder, sent: readonly number[], bundle: string): Promise<void> {
  const there = placed(to, folder);
  let start = 0;
  for (const index of sent) {
    const { path, size, runs } = folder.files[index]!;
    const target = there.get(path)!;
    if (!await realFolders(to.dataDir, target)) throw new Error(`${dirname(target)} is not a folder.`);
    if (size) await pipeline(createReadStream(bundle, { start, end: start + size - 1 }), createWriteStream(to.arriving, { mode: 0o600 }));
    else await writeFile(to.arriving, "", { mode: 0o600 });
    if (runs) await chmod(to.arriving, 0o700);
    await rename(to.arriving, join(to.dataDir, target));
    start += size;
  }
}

export async function finishFolder(to: Destination, folder: WholeFolder): Promise<void> {
  const there = placed(to, folder);
  const listed: Record<string, string> = {};
  for (const link of folder.links) {
    const at = there.get(link.path)!;
    if (await lstat(join(to.dataDir, at)).catch(() => null) || !await realFolders(to.dataDir, at)) continue;
    try { symlinkSync(posix.relative(posix.dirname(at), there.get(link.to)!), join(to.dataDir, at)); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
      listed[posix.relative(to.realNamesIn, at)] = `link to ${posix.relative(posix.dirname(link.path), link.to)}`;
    }
  }
  for (const [path, at] of there) {
    const [from, into] = [...to.folders].find(([one]) => path.startsWith(`${one}/`)) ?? [];
    if (!from) continue;
    const real = path.slice(from.length + 1);
    if (at !== `${into}/${real}`) listed[posix.relative(to.realNamesIn, at)] = real;
  }
  if (!Object.keys(listed).length) return;
  for (let nth = 1; ; nth++) {
    const list = join(to.dataDir, to.realNamesIn, `${REAL_NAMES}${nth === 1 ? "" : ` ${nth}`}.json`);
    if (existsSync(list)) continue;
    return void await writeFile(list, `${JSON.stringify(listed, null, 2)}\n`, { mode: 0o600 });
  }
}
