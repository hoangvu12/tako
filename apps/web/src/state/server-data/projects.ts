import type { WireProject } from "../../../../../packages/shared/projects";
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
