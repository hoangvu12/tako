import { routineRunVisible, routineVisible, SEES_EVERYTHING, VisibleSet, type PathSubject, type ThreadOwner, type Viewer } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { RoutineManager } from "../routines.ts";
import type { Store } from "../store.ts";

export interface VisibilityHostDeps {
  /** index.ts's store, made after this host. */
  store(): Pick<Store, "bots" | "bot" | "botByThread">;
  routines(): Pick<RoutineManager, "listRoutines" | "listRuns"> | null;
  threadsReferencing(name: string): readonly string[];
}

export function createVisibilityHost(deps: VisibilityHostDeps) {
  const store = { get bots() { return deps.store().bots; }, bot: (id: string) => deps.store().bot(id), botByThread: (id: string) => deps.store().botByThread(id) };
  function viewerFor(auth: RequestAuth): Viewer {
    if (auth.kind === "loopback" || auth.scopes.includes("admin")) return SEES_EVERYTHING;
    return { kind: "member", ...(auth.session.email ? { email: auth.session.email } : {}) };
  }

  const threadOwners = new Map<string, ThreadOwner | null>();
  const visibleSets = new Map<string, VisibleSet>();
  function threadOwner(threadId: string): ThreadOwner | undefined {
    let owner = threadOwners.get(threadId);
    if (owner === undefined) {
      const bot = store.botByThread(threadId);
      owner = bot ? { bot: bot.id } : null;
      if (threadOwners.size >= 20_000) threadOwners.clear();
      threadOwners.set(threadId, owner);
    }
    return owner ?? undefined;
  }
  function visibleTo(viewer: Viewer): VisibleSet {
    const key = viewer.kind === "all" ? (viewer.email === undefined ? "*" : `admin:${viewer.email.trim().toLowerCase()}`) : `member:${viewer.email?.trim().toLowerCase() ?? ""}`;
    let set = visibleSets.get(key);
    if (!set) {
      set = new VisibleSet(store.bots, viewer, threadOwner);
      if (visibleSets.size >= 1_000) visibleSets.clear();
      visibleSets.set(key, set);
    }
    return set;
  }
  /** Cached until the next bot or thread change (store.onChange). */
  function forgetVisibility(): void {
    threadOwners.clear();
    visibleSets.clear();
  }
  const threadShown = (auth: RequestAuth) => {
    const visible = visibleTo(viewerFor(auth));
    return (threadId: string) => !visible.hides(threadId);
  };

  const attachmentThreads = new Map<string, { at: number; threads: readonly string[] }>();
  function threadsUsingAttachment(name: string): readonly string[] {
    const cached = attachmentThreads.get(name);
    if (cached && Date.now() - cached.at < 60_000) return cached.threads;
    const threads = deps.threadsReferencing(name);
    if (attachmentThreads.size >= 2_000) attachmentThreads.clear();
    attachmentThreads.set(name, { at: Date.now(), threads });
    return threads;
  }

  function subjectVisible(subject: PathSubject, visible: VisibleSet): boolean {
    switch (subject.kind) {
      case "bot":
        return !store.bot(subject.id) || visible.bot(subject.id);
      case "thread":
        return !threadOwner(subject.id) || visible.thread(subject.id);
      case "routine": {
        const routine = deps.routines()?.listRoutines().find((candidate) => candidate.id === subject.id);
        return !routine || routineVisible(routine, visible);
      }
      case "routine-run": {
        const run = deps.routines()?.listRuns().find((candidate) => candidate.id === subject.id);
        return !run || routineRunVisible(run, visible);
      }
      case "attachment":
        return visible.attachment(subject.name, threadsUsingAttachment);
    }
  }

  /** A member may schedule a routine only for a bot they can see. */
  function hiddenRoutineTarget(body: unknown, visible: VisibleSet): string | null {
    if (visible.everything || !body || typeof body !== "object") return null;
    const { botId } = body as { botId?: unknown };
    if (typeof botId === "string" && store.bot(botId) && !visible.bot(botId)) return "no such bot";
    return null;
  }

  return { viewerFor, threadOwner, visibleTo, forgetVisibility, threadShown, subjectVisible, hiddenRoutineTarget };
}
