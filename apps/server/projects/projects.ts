import { randomBytes } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { z } from "zod";

import { PROJECT_NAME_MAX, type ProjectChange, type WireProject } from "../../../packages/shared/projects.ts";
import { PROJECT_CLEARING, SETUP_COMMAND_MAX } from "../../../packages/shared/worktree-clearing.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { worktreesDir } from "../worktrees/make.ts";
import { clearingRulesSchema } from "../worktrees/rules.ts";
import { digest, mergeEntries, seenOf, type Entries, type SharedDoc } from "../home/docs.ts";
import { cloneInto, type Refused } from "./clone.ts";
import { folderFacts, isInside, realFolder, samePath, type FolderFacts } from "./folder.ts";
import { repoAddress } from "./repo-address.ts";

export const projectSchema = z.object({
  id: z.string().min(1), name: z.string().min(1).max(PROJECT_NAME_MAX), address: z.string().optional(), cloneUrl: z.string().optional(), createdAt: z.number(), at: z.number(),
  setupCommand: z.string().min(1).max(SETUP_COMMAND_MAX).optional(), clearing: z.enum(PROJECT_CLEARING).optional(), clearingRules: clearingRulesSchema.partial().optional(),
});
const copySchema = z.object({ projectId: z.string(), deviceId: z.string(), path: z.string(), at: z.number() });
const savedSchema = z.object({ projects: z.array(projectSchema), copies: z.array(copySchema) });
const whatSchema = z.union([z.strictObject({ path: z.string().min(1), instead: z.literal(true).optional() }), z.strictObject({ address: z.string().min(1), into: z.string().min(1).optional() })]);
const refusedSchema = z.object({ error: z.string(), reason: z.enum(["unreachable", "other"]) });

export type Project = z.infer<typeof projectSchema>;
export type Copy = z.infer<typeof copySchema>;
export type ToAdd = z.infer<typeof whatSchema>;
export type Added = { project: Project; path: string; isNew: boolean } | Refused;
type Saved = z.infer<typeof savedSchema>;

export const projectAdd = linkRoute("project-add", z.object({ what: whatSchema, as: projectSchema.optional() }),
  z.union([z.object({ project: projectSchema, path: z.string(), isNew: z.boolean() }), refusedSchema]));
const ADD_ELSEWHERE_MS = 31 * 60_000;

type Entry = Project | Copy;
const entriesOf = ({ projects, copies }: Saved): Entries<Entry> => [
  ...projects.map((project): [string, Entry] => [`project:${project.id}`, project]),
  ...copies.map((copy): [string, Entry] => [`copy:${copy.projectId}:${copy.deviceId}`, copy]),
];
const versions = { version: (entry: Entry) => JSON.stringify(entry), at: (entry: Entry) => entry.at };
const savedFrom = (entries: Entries<Entry>): Saved => ({
  projects: entries.flatMap(([, entry]) => ("deviceId" in entry ? [] : [entry])),
  copies: entries.flatMap(([, entry]) => ("deviceId" in entry ? [entry] : [])),
});

const other = (error: string): Refused => ({ error, reason: "other" });
const oldestFirst = (a: Project, b: Project) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);

export function createProjects(deps: { dataDir: string; link: Pick<DeviceLink, "id" | "call" | "handle">; changed(): void }) {
  const file = join(deps.dataDir, "projects.json"), { link } = deps;
  let saved = readSavedStateOrEmpty(file, savedSchema, { projects: [], copies: [] });

  function save(next: Saved): void {
    saved = next;
    if (writeFileAtomicIfChanged(file, `${JSON.stringify(next, null, 2)}\n`)) deps.changed();
  }
  const together = (project: Project) => project.address ? saved.projects.filter((one) => one.address === project.address).sort(oldestFirst) : [project];
  const byAddress = (address: string | undefined) => address ? saved.projects.filter((one) => one.address === address).sort(oldestFirst)[0] : undefined;
  const list = () => saved.projects.filter((project) => together(project)[0] === project).sort(oldestFirst);
  function byId(id: string | undefined): Project | undefined {
    const project = saved.projects.find((one) => one.id === id);
    return project && together(project)[0];
  }
  function copies(id: string): Copy[] {
    const project = byId(id), ids = project ? together(project).map((one) => one.id) : [];
    const newest = new Map<string, Copy>();
    for (const copy of saved.copies.filter((one) => ids.includes(one.projectId)).sort((a, b) => a.at - b.at)) newest.set(copy.deviceId, copy);
    return [...newest.values()];
  }
  const here = (id: string) => copies(id).find((copy) => copy.deviceId === link.id)?.path;

  function put(project: Project, copy?: Pick<Copy, "deviceId" | "path">): void {
    save({
      projects: [...saved.projects.filter((one) => one.id !== project.id), project],
      copies: copy ? [...saved.copies.filter((one) => one.projectId !== project.id || one.deviceId !== copy.deviceId), { projectId: project.id, ...copy, at: Date.now() }] : saved.copies,
    });
  }

  function projectAt({ root, git, address }: FolderFacts): Project | undefined {
    const known = byAddress(address);
    if (known) return known;
    const around = saved.copies.filter((copy) => copy.deviceId === link.id && (git || samePath(copy.path, realFolder(homedir())) ? samePath(copy.path, root) : isInside(root, copy.path)))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return byId(around?.projectId);
  }

  function movedTo({ root, address }: FolderFacts): Project | undefined {
    const left = saved.copies.filter((copy) => copy.deviceId === link.id && basename(copy.path) === basename(root) && !existsSync(copy.path)).map((copy) => byId(copy.projectId));
    return address ? undefined : left.find((project) => project && !project.address);
  }

  const isTakosOwn = (path: string) => {
    const folder = realFolder(path), data = realFolder(deps.dataDir);
    return isInside(folder, data) && !isInside(folder, realFolder(worktreesDir(deps.dataDir)));
  };

  async function ofFolder(path: string): Promise<{ project?: Project; root: string; git: boolean } | undefined> {
    if (isTakosOwn(path)) return undefined;
    const facts = await folderFacts(path);
    return { project: projectAt(facts), root: facts.root, git: facts.git };
  }

  async function addFolder(path: string, as?: Project, instead?: true): Promise<Added> {
    const checked = validateBotCwd(path);
    if (!checked.ok) return other(checked.error);
    if (!checked.cwd) return other("Name the folder's full path.");
    if (isTakosOwn(checked.cwd)) return other("That is one of Tako's own folders, not a project.");
    const facts = await folderFacts(checked.cwd);
    const now = Date.now();
    const there = projectAt(facts);
    if (instead && as && there && there.id !== byId(as.id)?.id) return other(`That folder belongs to the project ${there.name}.`);
    if (instead && as?.address && facts.address && as.address !== facts.address && copies(as.id).some((copy) => copy.deviceId !== link.id)) return other(`That folder is of another repository than ${as.name} on your other computers.`);
    const known = there ?? byId(as?.id) ?? movedTo(facts);
    const changedSince = as && as.id === known?.id && as.at > known.at ? as : undefined;
    const idOfAddress = facts.address && digest(`project:${facts.address}`).slice(0, 24);
    const project: Project = changedSince ?? known ?? as ?? {
      id: idOfAddress && !byId(idOfAddress) ? idOfAddress : randomBytes(12).toString("hex"),
      name: basename(facts.root).slice(0, PROJECT_NAME_MAX), createdAt: now, at: now,
    };
    const gotAddress = facts.address !== undefined && project.address !== facts.address;
    const next = gotAddress ? { ...project, address: facts.address, cloneUrl: facts.cloneUrl, at: now } : project;
    const copy = here(project.id), isPartOfCopy = !as && !facts.git && copy !== undefined && isInside(facts.root, copy);
    const kept = copy && existsSync(copy) && (!instead || isPartOfCopy) ? copy : facts.root;
    if (kept !== copy) put(next, { deviceId: link.id, path: kept });
    else if (gotAddress || changedSince) put(next);
    return { project: byId(next.id)!, path: kept, isNew: !known };
  }

  const unfinishedClones = join(deps.dataDir, "tmp", "clones");
  rmSync(unfinishedClones, { recursive: true, force: true });
  const cloning = new Map<string, Promise<Added>>();
  async function cloneAndAdd(url: string, into: string | undefined, as?: Project): Promise<Added> {
    const address = repoAddress(url);
    if (!address) return other(`"${url}" is not the address of a repository.`);
    const known = byAddress(address), copy = known && here(known.id);
    if (copy && existsSync(copy)) return { project: known, path: copy, isNew: false };
    const running = cloning.get(address);
    if (running) return running.then((added) => ("error" in added ? added : { ...added, isNew: false }));
    const work = cloneInto(url, unfinishedClones, into).then((cloned) => ("error" in cloned ? cloned : addFolder(cloned.path, as))).finally(() => cloning.delete(address));
    cloning.set(address, work);
    return work;
  }

  const add = (what: ToAdd, as?: Project): Promise<Added> => ("path" in what ? addFolder(what.path, as, what.instead) : cloneAndAdd(what.address, what.into, as));

  async function addOn(deviceId: string, what: ToAdd, as?: Project): Promise<Added> {
    if (deviceId === link.id) return add(what, as);
    const added = await link.call(deviceId, projectAdd, { what, as }, { timeoutMs: ADD_ELSEWHERE_MS });
    if ("error" in added) return added;
    const known = byId(added.project.id);
    put(known ?? added.project, { deviceId, path: added.path });
    return { ...added, isNew: !known };
  }
  link.handle(projectAdd, ({ what, as }) => add(what, as));

  function named(text: string): Project | { error: string } {
    const wanted = text.trim(), address = repoAddress(wanted);
    const exact = byId(wanted) ?? byAddress(address);
    if (exact) return exact;
    const called = list().filter((project) => project.name.toLowerCase() === wanted.toLowerCase());
    if (called.length === 1) return called[0]!;
    const shown = (projects: Project[]) => projects.map((project) => `${project.name} (${here(project.id) ?? "not on this computer"})`).join(", ");
    if (called.length) return { error: `${called.length} projects are called "${wanted}": ${shown(called)}. Name the folder's full path.` };
    return { error: `No project is called "${wanted}". ${saved.projects.length ? `The projects are: ${shown(list())}.` : "There is none yet."} For a new one, name its folder's full path or its repository's address: look for the folder first, and ask the person when you can't find it.` };
  }

  return {
    list, byId, copies, here, ofFolder, named, add, addOn,

    async workIn(text: string): Promise<{ project: Project; cwd: string; isNew: boolean } | { error: string }> {
      const known = isAbsolute(text) || text.startsWith("~") ? undefined : named(text);
      const project = known && !("error" in known) ? known : undefined;
      const folder = project && here(project.id);
      if (project && folder && existsSync(folder)) return { project, cwd: folder, isNew: false };
      if (project && folder && !repoAddress(text)) return { error: `${project.name} was in ${folder}, and that folder is gone. Look for where it moved and name its full path; ask the person when you can't find it.` };
      if (project && !project.cloneUrl) return { error: `${project.name} has no folder on this computer.` };
      if (known && "error" in known && !repoAddress(text)) return known;
      const added = await add(project ? { address: project.cloneUrl! } : known ? { address: text } : { path: text });
      if ("error" in added) return added;
      const asked = known ? undefined : validateBotCwd(text);
      return { project: added.project, cwd: asked?.ok && asked.cwd ? asked.cwd : added.path, isNew: added.isNew };
    },

    change(id: string, { setupCommand, clearing, clearingRules, ...patch }: ProjectChange): Project | undefined {
      const project = byId(id);
      if (!project) return undefined;
      const next: Project = {
        ...project, ...patch, at: Date.now(),
        ...(setupCommand === undefined ? {} : { setupCommand: setupCommand ?? undefined }),
        ...(clearing === undefined ? {} : { clearing: clearing ?? undefined }),
        ...(clearingRules ? { clearingRules: { ...project.clearingRules, ...clearingRules } } : {}),
      };
      put(next);
      return next;
    },

    async setFolder(id: string, { deviceId, path }: { deviceId: string; path: string }): Promise<Added | undefined> {
      const project = byId(id);
      return project && addOn(deviceId, { path, instead: true }, project);
    },

    remove(id: string): boolean {
      const project = byId(id);
      if (!project) return false;
      const gone = together(project).map((one) => one.id);
      save({ projects: saved.projects.filter((one) => !gone.includes(one.id)), copies: saved.copies.filter((copy) => !gone.includes(copy.projectId)) });
      return true;
    },

    shown: (): WireProject[] => list().map((project) => {
      const { id, name, address, setupCommand, clearing, clearingRules } = project, formerIds = together(project).slice(1).map((one) => one.id);
      return { id, name, ...(address ? { address } : {}), ...(setupCommand ? { setupCommand } : {}), ...(clearing ? { clearing } : {}), ...(clearingRules ? { clearingRules } : {}), ...(formerIds.length ? { formerIds } : {}), copies: copies(id).map(({ deviceId, path }) => ({ deviceId, path })) };
    }),

    doc: {
      name: "projects",
      stamp: () => digest(JSON.stringify(saved)),
      read: () => saved,
      write: (value) => save(savedSchema.parse(value)),
      merge: (home, theirs, seen) => savedFrom(mergeEntries(entriesOf(savedSchema.parse(home)), entriesOf(savedSchema.parse(theirs)), seen, versions)),
      seen: (value) => seenOf(entriesOf(savedSchema.parse(value)), versions),
    } satisfies SharedDoc,
  };
}

export type Projects = ReturnType<typeof createProjects>;
