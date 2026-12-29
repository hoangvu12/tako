import { sharedProjectFolder } from "../bot-cwd.ts";
import type { Projects } from "../projects/projects.ts";
import type { Store } from "../store.ts";
import { serverLine } from "../server-lines.ts";

export interface ProjectPlaceDeps {
  dataDir: string;
  store: Pick<Store, "taskByThread" | "botByThread" | "placeThread" | "appendMessage">;
  projects: Pick<Projects, "workIn" | "ofFolder" | "add">;
  staysPrivate(threadId: string): boolean;
}

export type Place = { cwd: string; project?: string };

export function createProjectPlace(deps: ProjectPlaceDeps) {
  const { store, projects } = deps;

  const tellAdded = (threadId: string, name: string) => {
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(undefined, "server.project.added", { name })}`, ok: true }, event: { kind: "project", state: "added", name } });
  };

  return {
    async named(fromThreadId: string, text: string): Promise<Place | { error: string }> {
      if (deps.staysPrivate(fromThreadId)) return { error: "This conversation works only in its own private folder: leave project out." };
      const place = await projects.workIn(text);
      if ("error" in place) return { error: place.error };
      if (place.isNew) tellAdded(fromThreadId, place.project.name);
      return { cwd: place.cwd, project: place.project.id };
    },

    sameAs(fromThreadId: string): Place | undefined {
      const bot = store.botByThread(fromThreadId), task = bot && store.taskByThread(bot.id, fromThreadId);
      const cwd = sharedProjectFolder(task?.cwd, deps.dataDir);
      return cwd ? { cwd, project: task!.project } : undefined;
    },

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
