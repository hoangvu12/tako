import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { z } from "zod";

import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { projectSchema, type Added, type Project, type Projects } from "../projects/projects.ts";
import { isInside, realFolder } from "../projects/folder.ts";
import type { WorkBroughtHere } from "../runtime/types.ts";
import { commitAt, git, gitAgrees } from "../worktrees/git.ts";
import { hostBranch } from "../worktrees/host.ts";
import type { LinkFiles } from "./link-files.ts";
import { branchesOf, CannotCarry, commitsToOffer, envFilesIn, notHeld, packBranches, packProject, type Branch } from "./pack.ts";
import { gitLine, gitRecords, runGit } from "./run-git.ts";
import { besideName, commitsHeld, placeBranch, unpackBranches, unpackProject } from "./unpack.ts";

const LONG_MS = 31 * 60_000;
const REMOTE_ANSWER_MS = 30_000;
const commits = z.array(z.string()).max(5_000);
const branchSchema = z.object({ branch: z.string(), tip: z.string() });

const projectLook = linkRoute("project-look", z.object({ path: z.string(), offered: commits, envFiles: z.array(z.string()) }),
  z.object({ hostReached: z.boolean(), held: commits, envMissing: z.array(z.string()) }));
const projectArrive = linkRoute("project-arrive", z.object({ file: z.string(), project: projectSchema, folder: z.string(), branch: z.string().nullable(), tip: z.string() }), z.object({ path: z.string() }));
const projectUpdate = linkRoute("project-update", branchSchema.extend({ path: z.string(), file: z.string().optional() }), z.object({ branch: z.string(), openThere: z.string().nullable() }));
const branchesBack = linkRoute("branches-back", z.object({ id: z.string(), held: commits, copyThere: z.boolean() }), z.object({
  changed: z.array(branchSchema), sent: z.object({ file: z.string(), branches: z.array(branchSchema) }).optional(), notPushed: z.array(z.string()), uncommitted: z.number().int(), noBranch: z.boolean(),
}));

export interface ProjectThere { path: string; project: Project; tip?: string; commitsGoBack: boolean; notes: string[]; forThread: string[] }
export interface NotPut { error: string; mayWorkLater?: boolean }
export interface PlaceOfWork extends WorkBroughtHere { cwd: string }

export interface ProjectsElsewhereDeps {
  dataDir: string;
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  projects: Pick<Projects, "copies" | "here" | "add" | "addOn" | "byId">;
  files: LinkFiles;
  busyIn(path: string): boolean;
  placeOfWorkFor(id: string, deviceId: string): PlaceOfWork | undefined;
}

const hasCommit = async (folder: string | undefined): Promise<boolean> => folder !== undefined && await commitAt(folder, "HEAD") !== undefined;
const changedFiles = async (folder: string): Promise<string[]> => (await runGit(folder, ["status", "--porcelain", "-z", "--no-renames"])).split("\0").filter(Boolean).map((line) => line.slice(3));
const countOf = (count: number) => (count === 1 ? "1 changed file" : `${count} changed files`);
const listed = (branches: readonly string[]) => `${branches.length === 1 ? "branch" : "branches"} ${branches.join(", ")}`;
const openBranch = (folder: string) => gitLine(folder, ["branch", "--show-current"]);

export const folderInside = (path: string, subfolder: string): string => (existsSync(join(path, subfolder)) ? join(path, subfolder) : path);

export async function stateBeforeWork(path: string): Promise<Pick<WorkBroughtHere, "path" | "branches" | "uncommitted">> {
  const branches = await branchesOf(path).catch(() => []);
  return { path, branches: Object.fromEntries(branches.map(({ branch, tip }) => [branch, tip])), uncommitted: await changedFiles(path).catch(() => []) };
}

async function worktreesOf(path: string): Promise<Array<{ root: string; branch?: string }>> {
  return (await gitRecords(path, ["worktree", "list", "--porcelain", "-z"])).reduce<Array<{ root: string; branch?: string }>>((found, line) => {
    if (line.startsWith("worktree ")) found.push({ root: realFolder(line.slice("worktree ".length)) });
    else if (line.startsWith("branch refs/heads/")) found.at(-1)!.branch = line.slice("branch refs/heads/".length);
    return found;
  }, []);
}

async function tipsOnHost(folder: string): Promise<Set<string> | undefined> {
  const remotes = (await git(folder, ["remote"]).catch(() => "")).split("\n").filter(Boolean);
  const answers = await Promise.all(remotes.map((remote) => git(folder, ["ls-remote", "--heads", remote], { timeoutMs: REMOTE_ANSWER_MS }).catch(() => undefined)));
  const reached = answers.filter((answer) => answer !== undefined);
  return reached.length ? new Set(reached.flatMap((answer) => answer.split("\n").map((line) => line.split("\t")[0]!))) : undefined;
}

async function asLinkError<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) {
    throw error instanceof DeviceLinkError ? error : new DeviceLinkError(409, (error as Error).message);
  }
}

function sharedWhileRunning<T>() {
  const running = new Map<string, Promise<T>>();
  return (key: string, work: () => Promise<T>): Promise<T> => {
    const going = running.get(key) ?? work().finally(() => running.delete(key));
    running.set(key, going);
    return going;
  };
}

async function placeFor(name: string, tip: string): Promise<{ path: string; isArrived: boolean }> {
  for (let nth = 1; ; nth += 1) {
    const path = join(homedir(), nth === 1 ? name : `${name}-${nth}`);
    if (!existsSync(path) || !readdirSync(path).length) return { path, isArrived: false };
    if (existsSync(join(path, ".git")) && await commitAt(path, tip)) return { path, isArrived: true };
  }
}

export function createProjectsElsewhere(deps: ProjectsElsewhereDeps) {
  const { link, projects, files } = deps;
  const folder = join(deps.dataDir, "tmp", "carried-work");
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const newFile = () => join(folder, `${randomUUID()}.bundle`);
  const arriving = sharedWhileRunning<{ path: string }>(), sending = sharedWhileRunning<{ path: string } | { error: string }>();
  const updating = sharedWhileRunning<{ branch: string; openThere: string | null }>();
  const nameOf = (deviceId: string) => link.devices().find((device) => device.id === deviceId)?.name ?? "the other computer";

  async function withFile<T>(use: (file: string) => Promise<T>): Promise<T> {
    const file = newFile();
    try { return await use(file); } finally { rmSync(file, { force: true }); }
  }
  const arrived = <T>(from: string, sent: string, use: (file: string) => Promise<T>): Promise<T> => withFile(async (file) => {
    await files.bring(from, sent, file);
    return use(file);
  });

  link.handle(projectLook, ({ path, offered, envFiles }) => asLinkError(async () => {
    const hostReached = await tipsOnHost(path) !== undefined, isEmpty = !await hasCommit(path);
    if (hostReached && !isEmpty) await hostBranch(path);
    return { hostReached, held: isEmpty ? [] : await commitsHeld(path, offered), envMissing: envFiles.filter((name) => !existsSync(join(path, name))) };
  }));

  link.handle(projectArrive, ({ file: sent, project, folder: name, branch, tip }, caller) => asLinkError(() => arriving(project.id, async () => {
    const { path, isArrived } = await placeFor(name, tip);
    if (!isArrived) await arrived(caller.id, sent, (file) => unpackProject({ file, unfinished: `${file}.unpacked`, folder: path, branch, cloneUrl: project.cloneUrl }));
    const added = await projects.add({ path }, project);
    if ("error" in added) throw new CannotCarry(added.error);
    return { path: added.path };
  })));

  async function openIn(path: string, { branch, tip }: Branch, placed: string): Promise<boolean> {
    if (!await hasCommit(path)) {
      if (readdirSync(path).length > 1) return false;
      await runGit(path, ["symbolic-ref", "HEAD", `refs/heads/${placed}`]);
      await runGit(path, ["reset", "--quiet", "--hard"]);
      return true;
    }
    if (await openBranch(path) !== branch) return false;
    if (await gitLine(path, ["rev-parse", "HEAD"]) === tip) return true;
    if (deps.busyIn(path) || (await changedFiles(path)).length) return false;
    const follows = await runGit(path, ["merge", "--quiet", "--ff-only", "--no-overwrite-ignore", tip]).then(() => true, () => false);
    if (follows && placed !== branch) await runGit(path, ["branch", "--quiet", "-D", placed]);
    return follows;
  }

  link.handle(projectUpdate, ({ path, file: sent, ...branch }, caller) => asLinkError(() => updating([path, branch.branch, branch.tip].join("\0"), async () => {
    if (await commitAt(path, branch.tip) && await hasCommit(path) && await gitAgrees(path, ["merge-base", "--is-ancestor", branch.tip, "HEAD"])) return { branch: branch.branch, openThere: null };
    const placed = sent ? (await arrived(caller.id, sent, (file) => unpackBranches({ repo: path, file, branches: [branch] })))[0] : await placeBranch(path, branch);
    const isOpen = await openIn(path, branch, placed!.branch);
    return { branch: isOpen ? await openBranch(path) : placed!.branch, openThere: isOpen ? null : await openBranch(path) || "no branch" };
  })));

  async function changedBy(id: string, { path, cwd, branches }: PlaceOfWork): Promise<Branch[]> {
    const before = await commitsHeld(path, Object.values(branches)), folder = realFolder(cwd), changed: Branch[] = [];
    const othersWorkOn = new Set((await worktreesOf(path)).filter(({ root }) => !isInside(folder, root) && deps.busyIn(root)).map(({ branch }) => branch));
    for (const one of await branchesOf(path)) {
      if (branches[one.branch] === one.tip || othersWorkOn.has(one.branch)) continue;
      const madeBy = `branch.${one.branch}.takoMadeBy`, [maker, madeTip] = (await git(path, ["config", "--local", madeBy]).catch(() => "")).split(" ");
      if (maker && maker !== id && madeTip === one.tip) continue;
      if (!await notHeld(path, one.tip, before)) continue;
      if (cwd !== path) await git(path, ["config", "--local", madeBy, `${id} ${one.tip}`]);
      changed.push(one);
    }
    return changed;
  }

  async function leftIn({ path, cwd, uncommitted }: PlaceOfWork): Promise<{ uncommitted: number; noBranch: boolean }> {
    if (!existsSync(cwd)) return { uncommitted: 0, noBranch: false };
    const files = await changedFiles(cwd), known = (await branchesOf(path)).map(({ tip }) => tip);
    return { uncommitted: files.filter((file) => cwd !== path || !uncommitted.includes(file)).length, noBranch: !await openBranch(cwd) && await notHeld(cwd, "HEAD", known) };
  }

  link.handle(branchesBack, ({ id, held: offered, copyThere }, caller) => asLinkError(async () => {
    const place = deps.placeOfWorkFor(id, caller.id);
    if (!place || !await hasCommit(place.path)) return { changed: [], notPushed: [], uncommitted: 0, noBranch: false };
    const { path } = place, onHost = await tipsOnHost(path), changed = await changedBy(id, place), left = await leftIn(place);
    if (onHost && !place.commitsGoBack) {
      const isPushed = async ({ tip }: Branch) => onHost.has(tip) || await runGit(path, ["rev-list", "--max-count=1", tip, "--not", "--remotes"]) === "";
      const pushed = await Promise.all(changed.map(isPushed));
      return { changed: [], ...left, notPushed: changed.filter((_branch, index) => !pushed[index]).map(({ branch }) => branch) };
    }
    const about = { changed, notPushed: [], ...left };
    if (!copyThere) return about;
    const file = newFile(), going = await packBranches({ cwd: path, branches: changed, held: await commitsHeld(path, offered), file });
    return { ...about, ...(going.length ? { sent: { file: files.offerOnce(caller.id, file), branches: going } } : {}) };
  }));

  async function send(deviceId: string, project: Project): Promise<{ path: string } | { error: string }> {
    const here = projects.here(project.id);
    if (!here || !existsSync(here)) return { error: `${project.name} isn't on that computer, it can't be cloned there, and this computer has no copy to send.` };
    const tip = await commitAt(here, "HEAD");
    if (!tip) return { error: `${project.name} isn't on that computer, and it can't be sent: ${here} is not a git repository with a commit.` };
    return withFile(async (file) => {
      const { branch } = await packProject(here, file);
      const { path } = await files.whileOffered(deviceId, file, (sent) => link.call(deviceId, projectArrive, { file: sent, project, folder: basename(here), branch, tip }, { timeoutMs: LONG_MS }));
      const added = await projects.addOn(deviceId, { path }, project);
      return "error" in added ? added : { path: added.path };
    });
  }

  async function sendNewest(deviceId: string, path: string, here: string, held: string[]): Promise<string | undefined> {
    const branch = await openBranch(here);
    if (!branch) return await notHeld(here, "HEAD", held) ? `The newest commits in ${here} are on no branch, so they stayed on ${link.name}.` : undefined;
    const newest = { branch, tip: await gitLine(here, ["rev-parse", "HEAD"]) };
    const update = (sent?: string) => link.call(deviceId, projectUpdate, { path, ...newest, file: sent }, { timeoutMs: LONG_MS });
    return withFile(async (file) => {
      const isPacked = (await packBranches({ cwd: here, branches: [newest], held, file })).length > 0;
      const placed = await (isPacked ? files.whileOffered(deviceId, file, update) : update());
      return placed.openThere === null ? undefined : `The newest code from ${link.name} is on the branch ${placed.branch} there; the folder itself is on ${placed.openThere}.`;
    }).catch((error: unknown) => {
      if (error instanceof CannotCarry) return `The newest commits of ${branch} stayed on ${link.name}: ${error.message}`;
      throw error;
    });
  }

  async function copyThere(deviceId: string, project: Project): Promise<{ path: string } | { error: string }> {
    const known = projects.copies(project.id).find((copy) => copy.deviceId === deviceId);
    const same = (added: Added | undefined) => (added && !("error" in added) && projects.byId(added.project.id)?.id === projects.byId(project.id)?.id ? added : undefined);
    const still = same(known && await projects.addOn(deviceId, { path: known.path }, project));
    if (still) return still;
    const cloned = project.cloneUrl ? await projects.addOn(deviceId, { address: project.cloneUrl }, project) : undefined;
    if (cloned && (!("error" in cloned) || cloned.reason === "other")) return cloned;
    return send(deviceId, project);
  }

  async function placedHere(deviceId: string, here: string, changed: Branch[], sent: { file: string; branches: Branch[] } | undefined): Promise<string[]> {
    const placed = sent ? await arrived(deviceId, sent.file, (file) => unpackBranches({ repo: here, file, branches: sent.branches })) : [];
    const known = await branchesOf(here), names = new Set(placed.map(({ branch }) => branch));
    for (const { branch, tip } of changed) {
      const cameEarlier = known.find((one) => one.tip === tip && (one.branch === branch || one.branch === besideName({ branch, tip })));
      if (cameEarlier) names.add(cameEarlier.branch);
    }
    return [...names];
  }

  async function bringBack(deviceId: string, id: string, projectId: string): Promise<string | undefined> {
    const known = projects.here(projectId), here = known && await hasCommit(known) ? known : undefined, device = nameOf(deviceId);
    const { changed, sent, notPushed, uncommitted, noBranch } = await link.call(deviceId, branchesBack,
      { id, held: here ? await commitsToOffer(here) : [], copyThere: here !== undefined }, { timeoutMs: LONG_MS });
    const placed = here ? await placedHere(deviceId, here, changed, sent) : [];
    return [
      ...(placed.length ? [`Its commits are on this computer now, on the ${listed(placed)} in ${here}.`] : []),
      ...(notPushed.length ? [`Not pushed, so only on ${device}: the ${listed(notPushed)}. Ask it to push when the code is needed.`] : []),
      ...(changed.length && !here ? [`Its commits are on ${device}, on the ${listed(changed.map(({ branch }) => branch))}: this computer has no copy of the project.`] : []),
      ...(noBranch ? [`Some of its commits are on no branch, so they stayed on ${device}: ask it to make a branch.`] : []),
      ...(uncommitted ? [`${countOf(uncommitted)} not committed stayed on ${device}.`] : []),
    ].join(" ") || undefined;
  }

  return {
    async put(deviceId: string, { project, checkout }: { project: Project; checkout?: string }): Promise<ProjectThere | NotPut> {
      try {
        const there = await sending(`${deviceId} ${project.id}`, () => copyThere(deviceId, project));
        if ("error" in there) return there;
        const main = projects.here(project.id), source = await hasCommit(checkout) ? checkout : await hasCommit(main) ? main : undefined;
        const { hostReached, held, envMissing } = await link.call(deviceId, projectLook,
          { path: there.path, offered: source ? await commitsToOffer(source) : [], envFiles: source ? await envFilesIn(source) : [] }, { timeoutMs: LONG_MS });
        const newest = source ? await sendNewest(deviceId, there.path, source, held) : undefined;
        const uncommitted = source ? (await changedFiles(source)).length : 0, commitsGoBack = source !== undefined && !hostReached;
        return {
          path: there.path, project, commitsGoBack, tip: source && await commitAt(source, "HEAD"),
          notes: [
            ...(uncommitted ? [`${countOf(uncommitted)} in ${source} not committed yet stayed on ${link.name}.`] : []),
            ...(envMissing.length ? [`Missing there, because such files never travel: ${envMissing.join(", ")}. Tell the person.`] : []),
            ...(newest ? [newest] : []),
          ],
          forThread: [
            ...(newest ? [newest] : []),
            ...(commitsGoBack ? [`${nameOf(deviceId)} can't reach a host of this project. Commit what you finish on a branch: it goes back to ${link.name} with your answer. What is not committed stays.`] : []),
          ],
        };
      } catch (error) {
        return { error: `${project.name} could not be put on ${nameOf(deviceId)}: ${(error as Error).message}`, mayWorkLater: error instanceof DeviceLinkError && error.status >= 500 };
      }
    },

    bringBack: (deviceId: string, id: string, projectId: string): Promise<string | undefined> => bringBack(deviceId, id, projectId).catch((error: unknown) => {
      if (error instanceof DeviceLinkError && error.status >= 500) throw error;
      return `Its commits could not be brought to ${link.name}, so they are still on ${nameOf(deviceId)}: ${(error as Error).message}`;
    }),
  };
}

export type ProjectsElsewhere = ReturnType<typeof createProjectsElsewhere>;
