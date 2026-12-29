import type { Dirent } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";

import type { FolderPlace, OwnRepository, ProjectLookAnswer, ProjectPlaces, RecentFolder } from "../../../packages/shared/projects.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { setupPaths, thisMachine } from "../setup-import.ts";
import { output } from "../worktrees/git.ts";
import { realFolder, samePath } from "./folder.ts";
import type { Projects } from "./projects.ts";

const FOUND_AT_MOST = 50;
const RECENT_AT_MOST = 5;
const SEARCH_MS = 4_000;
const FOUND_FOLDERS_STAY_MS = 60_000;
const ELSEWHERE_MS = 15_000;
const PLACE_MS = 2_000;
const RECENT_ELSEWHERE_MS = 2_000;
const HISTORY_HEAD_BYTES = 64 * 1024;
const NEWEST_CHATS = 60;
const NOT_WALKED = new Set(["node_modules", "Library", "AppData", "Applications", "Movies", "Music", "Pictures"]);

export const lookSchema = z.discriminatedUnion("at", [
  z.object({ at: z.literal("places") }),
  z.object({ at: z.literal("folders"), path: z.string().min(1).max(4_096) }),
  z.object({ at: z.literal("search"), words: z.string().trim().min(1).max(200) }),
  z.object({ at: z.literal("repositories") }),
  z.object({ at: z.literal("recent") }),
]);
export type Look = z.infer<typeof lookSchema>;

const folderSchema = z.object({ name: z.string(), path: z.string() });
const seenSchema = z.object({
  places: z.object({ home: z.string(), drives: z.array(z.string()), github: z.boolean() }).optional(),
  folders: z.array(folderSchema).optional(),
  repositories: z.array(z.object({ name: z.string(), address: z.string() })).optional(),
  recent: z.array(folderSchema.extend({ deviceId: z.string(), at: z.number() })).optional(),
  error: z.string().optional(),
} satisfies Record<keyof ProjectLookAnswer | "error", z.ZodType>);
export type Seen = z.infer<typeof seenSchema>;
const projectLook = linkRoute("project-folders-look", lookSchema, seenSchema);

const byName = (a: FolderPlace, b: FolderPlace) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
const isHidden = (name: string) => name.startsWith(".") || name.startsWith("$");
const isFolder = (path: string) => stat(path).then((info) => info.isDirectory(), () => false);
const entriesOf = (path: string): Promise<Dirent[]> => readdir(path, { withFileTypes: true });
const opens = (path: string) => entriesOf(path).then(() => true, () => false);
const newestFirst = <T extends { at: number }>(a: T, b: T) => b.at - a.at;

async function drives(): Promise<string[]> {
  if (process.platform === "win32") {
    const letters = Array.from({ length: 26 }, (_, at) => `${String.fromCharCode(65 + at)}:\\`);
    const found = await Promise.all(letters.map((letter) => Promise.race([isFolder(letter), delay(PLACE_MS, false)])));
    return letters.filter((_, at) => found[at]);
  }
  const volumes = process.platform === "darwin" ? await entriesOf("/Volumes").catch(() => []) : [];
  return ["/", ...volumes.filter((entry) => entry.isDirectory()).map(({ name }) => join("/Volumes", name))];
}

const github = (args: string[], timeoutMs: number) => output("gh", args, { cwd: homedir(), timeoutMs, env: { GH_PROMPT_DISABLED: "1" } });

async function places(): Promise<ProjectPlaces> {
  const [found, isSignedIn] = await Promise.all([drives(), github(["auth", "token"], PLACE_MS).then(Boolean, () => false)]);
  return { home: homedir(), drives: found, github: isSignedIn };
}

async function foldersIn(path: string): Promise<FolderPlace[]> {
  const found = await Promise.all((await entriesOf(path)).filter(({ name }) => !isHidden(name)).map(async (entry) => {
    const place = { name: entry.name, path: join(path, entry.name) };
    return entry.isDirectory() || (entry.isSymbolicLink() && await opens(place.path)) ? [place] : [];
  }));
  return found.flat().sort(byName);
}

type Walked = FolderPlace & { isRepository: boolean; depth: number };

async function walk(home: string): Promise<Walked[]> {
  const until = Date.now() + SEARCH_MS, found: Walked[] = [];
  let level = [home];
  for (let depth = 1; level.length && Date.now() < until; depth++) {
    const next: string[] = [];
    for (let at = 0; at < level.length && Date.now() < until; at += 64) {
      await Promise.all(level.slice(at, at + 64).map(async (folder) => {
        for (const entry of await entriesOf(folder).catch(() => [])) {
          if (!entry.isDirectory() || isHidden(entry.name) || NOT_WALKED.has(entry.name)) continue;
          const path = join(folder, entry.name);
          const isRepository = await stat(join(path, ".git")).then(() => true, () => false);
          found.push({ name: entry.name, path, isRepository, depth });
          if (!isRepository) next.push(path);
        }
      }));
    }
    level = next;
  }
  return found;
}

function matching(folders: readonly Walked[], words: string): FolderPlace[] {
  const wanted = words.toLowerCase();
  const startsWithIt = ({ name }: Walked) => name.toLowerCase().startsWith(wanted);
  return folders.filter(({ name }) => name.toLowerCase().includes(wanted))
    .sort((a, b) => Number(b.isRepository) - Number(a.isRepository) || Number(startsWithIt(b)) - Number(startsWithIt(a)) || a.depth - b.depth || byName(a, b))
    .slice(0, FOUND_AT_MOST).map(({ name, path }) => ({ name, path }));
}

function whyNoRepositories(said: string): string {
  if (/error connecting|could not resolve|no such host|dial tcp|network is unreachable/iu.test(said)) return "Couldn't load your repositories: no connection to GitHub.";
  if (/HTTP 401|bad credentials|gh auth login/iu.test(said)) return "Couldn't load your repositories: GitHub is signed out on this computer.";
  return "Couldn't load your repositories.";
}

async function ownRepositories(): Promise<OwnRepository[]> {
  const answer = await github(["api", "--paginate", "user/repos?sort=pushed&per_page=100"], ELSEWHERE_MS)
    .catch((error: { stderr?: string }) => { throw new Error(whyNoRepositories(error.stderr ?? "")); });
  const listed = z.array(z.object({ full_name: z.string(), clone_url: z.string() })).parse(JSON.parse(answer));
  return listed.map(({ full_name, clone_url }) => ({ name: full_name, address: clone_url }));
}

interface Chat { file: string; at: number }

async function newestChats(root: string, shape: "projectFiles" | "dayFolders"): Promise<Chat[]> {
  const names = async (folder: string) => (await readdir(folder).catch(() => [])).sort().reverse();
  const dated = async (files: string[]): Promise<Chat[]> => (await Promise.all(files.map((file) => stat(file).then((info) => [{ file, at: info.mtimeMs }], () => [])))).flat().sort(newestFirst);
  if (shape === "projectFiles") {
    const folders = (await dated((await names(root)).map((name) => join(root, name)))).slice(0, NEWEST_CHATS);
    const newest = await Promise.all(folders.map(async ({ file: folder }) => (await dated((await names(folder)).filter((name) => name.endsWith(".jsonl")).map((name) => join(folder, name))))[0]));
    return newest.flatMap((chat) => chat ?? []);
  }
  const files: string[] = [];
  for (const year of await names(root)) for (const month of await names(join(root, year))) for (const day of await names(join(root, year, month))) {
    if (files.length >= NEWEST_CHATS) return dated(files);
    files.push(...(await names(join(root, year, month, day))).filter((name) => name.endsWith(".jsonl")).map((name) => join(root, year, month, day, name)));
  }
  return dated(files);
}

async function folderOfChat(file: string): Promise<string | undefined> {
  const handle = await open(file).catch(() => undefined);
  if (!handle) return undefined;
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HISTORY_HEAD_BYTES), 0, HISTORY_HEAD_BYTES, 0);
    const [, written] = /"cwd":("(?:[^"\\]|\\.)*")/u.exec(buffer.toString("utf8", 0, bytesRead)) ?? [];
    return written && JSON.parse(written) as string;
  } finally {
    await handle.close();
  }
}

export function createProjectLook({ projects, link }: { projects: Pick<Projects, "ofFolder">; link: Pick<DeviceLink, "id" | "call" | "handle" | "devices"> }) {
  let walked: { at: number; folders: Promise<Walked[]> } | undefined;
  const homeFolders = () => {
    if (!walked || Date.now() - walked.at > FOUND_FOLDERS_STAY_MS) walked = { at: Date.now(), folders: walk(homedir()) };
    return walked.folders;
  };

  async function recentHere(): Promise<RecentFolder[]> {
    const { claudeCode, codex } = setupPaths(thisMachine()).usage;
    const chats = (await Promise.all([newestChats(claudeCode.root, "projectFiles"), newestChats(codex.root, "dayFolders")])).flat().sort(newestFirst);
    const worked = await Promise.all(chats.map(async ({ file, at }) => ({ at, folder: await folderOfChat(file) })));
    const found = new Map<string, RecentFolder>(), seen = new Set<string>(), home = realFolder(homedir()), until = Date.now() + PLACE_MS;
    for (const { at, folder } of worked) {
      if (found.size === RECENT_AT_MOST || Date.now() > until) break;
      if (!folder || seen.has(folder) || !isAbsolute(folder) || !await isFolder(folder)) continue;
      seen.add(folder);
      if (samePath(realFolder(folder), home)) continue;
      const known = await projects.ofFolder(folder);
      if (known && !known.project && !found.has(known.root)) found.set(known.root, { name: basename(known.root), path: known.root, deviceId: link.id, at });
    }
    return [...found.values()];
  }

  async function here(look: Look): Promise<Seen> {
    try {
      switch (look.at) {
        case "places": return { places: await places() };
        case "folders": return { folders: await foldersIn(look.path) };
        case "search": return { folders: matching(await homeFolders(), look.words) };
        case "repositories": return { repositories: await ownRepositories() };
        case "recent": return { recent: await recentHere() };
      }
    } catch (error) {
      return { error: String((error as { stderr?: string }).stderr || (error as Error).message).trim().slice(0, 400) };
    }
  }
  link.handle(projectLook, here);

  return {
    on: (deviceId: string, look: Look): Promise<Seen> => (deviceId === link.id ? here(look) : link.call(deviceId, projectLook, look, { timeoutMs: ELSEWHERE_MS })),

    async recentEverywhere(): Promise<Seen> {
      const others = link.devices().filter((device) => !device.self && device.online);
      const heard = await Promise.all([here({ at: "recent" }), ...others.map(({ id }) => link.call(id, projectLook, { at: "recent" }, { timeoutMs: RECENT_ELSEWHERE_MS }).catch((): Seen => ({})))]);
      return { recent: heard.flatMap(({ recent = [] }) => recent).sort(newestFirst).slice(0, RECENT_AT_MOST) };
    },
  };
}

export type ProjectLook = ReturnType<typeof createProjectLook>;
