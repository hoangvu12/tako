import { isAbsolute, relative } from "node:path";

import { sharedProjectFolder, validateBotCwd } from "../bot-cwd.ts";
import { realFolder } from "../projects/folder.ts";
import { git } from "../worktrees/git.ts";
import type { Project, Projects } from "../projects/projects.ts";
import { repoAddress } from "../projects/repo-address.ts";
import type { Store } from "../store.ts";
import { serverLine } from "../server-lines.ts";

export interface ProjectPlaceDeps {
  dataDir: string;
  store: Pick<Store, "taskByThread" | "botByThread" | "placeThread" | "appendMessage">;
  projects: Pick<Projects, "workIn" | "ofFolder" | "add" | "addOn" | "byId" | "copies" | "named">;
  staysPrivate(threadId: string): boolean;
}

export type Place = { cwd: string; project?: string };
export const worksWithout = (project: string, device: string): string => `It works without your project: ${project} isn't on ${device} yet. To work in it there, name it in project.`;
export type PlaceElsewhere = { project: Project; subfolder: string; checkout?: string };

const PRIVATE_ONLY = { error: "This conversation works only in its own private folder: leave project out." };

export function createProjectPlace(deps: ProjectPlaceDeps) {
  const { store, projects } = deps;

  const tellAdded = (threadId: string, name: string) => {
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(undefined, "server.project.added", { name })}`, ok: true }, event: { kind: "project", state: "added", name } });
  };

  const sameFolder = (fromThreadId: string): Place | undefined => {
    const bot = store.botByThread(fromThreadId), task = bot && store.taskByThread(bot.id, fromThreadId);
    const cwd = sharedProjectFolder(task?.cwd, deps.dataDir);
    return cwd ? { cwd, project: task!.project } : undefined;
  };

  async function checkoutOf(cwd: string): Promise<{ subfolder: string; checkout?: string }> {
    const top = await git(cwd, ["rev-parse", "--show-toplevel"]).catch(() => undefined);
    if (!top) return { subfolder: "" };
    const checkout = realFolder(top);
    return { checkout, subfolder: relative(checkout, realFolder(cwd)).replaceAll("\\", "/") };
  }

  async function namedElsewhere(deviceId: string, text: string): Promise<PlaceElsewhere & { isNew: boolean } | { error: string }> {
    const isPath = isAbsolute(text) || text.startsWith("~") || /^[a-z]:[\\/]/iu.test(text);
    if (isPath && validateBotCwd(text).ok) {
      const place = await projects.workIn(text);
      return "error" in place ? place : { project: place.project, isNew: place.isNew, ...await checkoutOf(place.cwd) };
    }
    const known = isPath ? undefined : projects.named(text);
    if (known && !("error" in known)) return { project: known, isNew: false, subfolder: "" };
    if (known && !repoAddress(text)) return known;
    const added = await projects.addOn(deviceId, isPath ? { path: text } : { address: text });
    return "error" in added ? added : { project: added.project, isNew: added.isNew, subfolder: "" };
  }

  return {
    async elsewhere(fromThreadId: string, deviceId: string, text: string | undefined): Promise<PlaceElsewhere | { error: string } | { notThere: string } | undefined> {
      if (text === undefined) {
        const same = sameFolder(fromThreadId), project = projects.byId(same?.project);
        if (!project) return undefined;
        const isThere = projects.copies(project.id).some((copy) => copy.deviceId === deviceId);
        return isThere ? { project, ...await checkoutOf(same!.cwd) } : { notThere: project.name };
      }
      if (deps.staysPrivate(fromThreadId)) return PRIVATE_ONLY;
      const found = await namedElsewhere(deviceId, text);
      if ("error" in found) return { error: found.error };
      if (found.isNew) tellAdded(fromThreadId, found.project.name);
      const same = sameFolder(fromThreadId), worksInIt = same && projects.byId(same.project)?.id === found.project.id;
      return { project: found.project, subfolder: found.subfolder, checkout: found.checkout ?? (worksInIt ? (await checkoutOf(same.cwd)).checkout : undefined) };
    },

    async named(fromThreadId: string, text: string): Promise<Place | { error: string }> {
      if (deps.staysPrivate(fromThreadId)) return PRIVATE_ONLY;
      const place = await projects.workIn(text);
      if ("error" in place) return { error: place.error };
      if (place.isNew) tellAdded(fromThreadId, place.project.name);
      return { cwd: place.cwd, project: place.project.id };
    },

    sameAs: sameFolder,

    async settle(botId: string, threadId: string, cwd: string): Promise<void> {
      const known = await projects.ofFolder(cwd);
      if (!known) return;
      const added = known.project ? undefined : await projects.add({ path: known.root });
      const project = known.project ?? (added && "project" in added ? added.project : undefined);
      if (project && store.taskByThread(botId, threadId)?.cwd === cwd) store.placeThread(botId, threadId, { cwd, project: project.id });
    },
  };
}

export type ProjectPlace = ReturnType<typeof createProjectPlace>;
