import type { ProjectChange, ProjectLookAnswer, WireProject } from "../../../../../packages/shared/projects";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

interface ProjectList { projects: WireProject[] }

const PATH = "/api/projects";
const CHANGED = "projects";

const PROJECTS: Read<ProjectList> = {
  path: PATH,
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as ProjectList, "projects"),
  alwaysOfThisServer: true,
};

export const useProjects = (): Shown<ProjectList> => useRead(PROJECTS);

export function useProjectRename(): (id: string, name: string) => Promise<unknown> {
  const { saveForReply } = useChanges(PROJECTS, CHANGED);
  return (id, name) => saveForReply({
    of: id, path: `${PATH}/${encodeURIComponent(id)}`, method: "PATCH", body: { name },
    undoable: true,
    applied: ({ projects }) => ({ projects: projects.map((project) => (project.id === id ? { ...project, name } : project)) }),
  });
}

export type ProjectToAdd = { path: string } | { address: string; into?: string };

interface AddedProject extends ProjectList { project: Pick<WireProject, "id" | "name">; isNew: boolean }

export interface ProjectSaves {
  busy(of: string): boolean;
  add(what: ProjectToAdd, deviceId: string): Promise<AddedProject>;
  setFolder(id: string, folder: { deviceId: string; path: string }): Promise<unknown>;
  change(id: string, change: Omit<ProjectChange, "name">): Promise<unknown>;
  remove(id: string): Promise<unknown>;
}

export function useProjectSaves(): ProjectSaves {
  const { busy, saveForReply } = useChanges(PROJECTS, CHANGED);
  const newList = (_: ProjectList, { projects }: ProjectList) => ({ projects });
  const one = (id: string) => `${PATH}/${encodeURIComponent(id)}`;
  return {
    busy,
    add: (what, deviceId) => saveForReply<AddedProject>({ of: "path" in what ? what.path : what.address, path: PATH, method: "POST", body: { ...what, ...("path" in what ? { instead: true } : {}), deviceId }, replied: newList }),
    setFolder: (id, folder) => saveForReply<ProjectList>({ of: id, path: one(id), method: "PATCH", body: { folder }, replied: newList }),
    change: (id, { setupCommand, clearing, clearingRules }) => saveForReply({
      of: id, path: one(id), method: "PATCH", body: { setupCommand, clearing, clearingRules },
      undoable: true,
      applied: ({ projects }) => ({ projects: projects.map((project) => (project.id !== id ? project : {
        ...project,
        ...(setupCommand === undefined ? {} : { setupCommand: setupCommand ?? undefined }),
        ...(clearing === undefined ? {} : { clearing: clearing ?? undefined }),
        ...(clearingRules ? { clearingRules: { ...project.clearingRules, ...clearingRules } } : {}),
      })) }),
    }),
    remove: (id) => saveForReply<ProjectList>({ of: id, path: one(id), method: "DELETE", replied: newList }),
  };
}

const LOOKED_AT_STAYS_MS = 60_000;
const FOLDERS_STAY_MS = 5_000;

export type ProjectLook =
  | { at: "recent" }
  | { at: "places" | "repositories"; deviceId: string }
  | { at: "folders"; deviceId: string; path: string }
  | { at: "search"; deviceId: string; words: string };

export const useProjectLook = (look: ProjectLook | null): Shown<ProjectLookAnswer> => useRead<ProjectLookAnswer>(look && {
  path: `${PATH}/look?${new URLSearchParams(look)}`,
  due: { on: [CHANGED], afterMs: look.at === "folders" ? FOLDERS_STAY_MS : LOOKED_AT_STAYS_MS },
  answer: (body) => body as ProjectLookAnswer,
  alwaysOfThisServer: true,
});
