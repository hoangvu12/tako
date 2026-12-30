// With `wait` and the `version` a previous read returned, the request is held until the job changes or the wait runs out.
import type { SessionRegistry } from "../sessions.ts";
import type { Coordinator } from "../coordinator.ts";
import { jobView, type ConversationState, type JobScope, type JobView } from "../job-view.ts";
import { hasQueuedSteeredMessages } from "../steer-queue.ts";
import type { AskedBot } from "../host/bot-messages.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** Clients ask again with the version they got. */
export const JOB_WAIT_MAX_MS = 25_000;
const RECHECK_MS = 2_000;
const SETTLE_MS = 150;

export interface JobRouteDeps {
  store: Pick<Store, "bot" | "botByThread" | "taskByThread" | "onChange">;
  coordinator: Pick<Coordinator, "job">;
  owesTurn(threadId: string): boolean;
  askedFrom(threadId: string): AskedBot[];
  /** A held read outlives its start: the session is asked again before it answers. */
  sessions: Pick<SessionRegistry, "isLive">;
  now?: () => number;
  recheckMs?: number;
}

export function createJobRoutes(deps: JobRouteDeps): RouteHandler {
  const { store, coordinator } = deps;
  const now = deps.now ?? Date.now;

  const conversationOf = (threadId: string): ConversationState | null => {
    const bot = store.botByThread(threadId);
    if (!bot) return null;
    const task = store.taskByThread(bot.id, threadId);
    return {
      busy: task?.busy === true || task?.activity === "working" || task?.activity === "parked.computer" || deps.owesTurn(threadId),
      ...(task?.activity ? { activity: task.activity } : {}), queued: hasQueuedSteeredMessages(bot.id, threadId) ? 1 : 0,
      asked: deps.askedFrom(threadId).map((one) => ({ ...one, needsYou: store.taskByThread(one.botId, one.threadId)?.activity === "waiting-on-you" })),
    };
  };

  const read = (threadId: string, scope: JobScope, since: number, full: boolean): JobView | null => {
    const conversation = conversationOf(threadId);
    if (!conversation) return null;
    const owner = store.botByThread(threadId);
    const { scopes, rows } = coordinator.job(threadId, since, owner?.id);
    return jobView({
      threadId, scope, since, now: now(), scopes, rows, conversation, full,
      activityOf: (row) => store.taskByThread(row.assignee.botId, row.assignee.destination.threadId)?.activity,
      nameOf: (botId) => store.bot(botId)?.name,
      titleOf: (row) => store.taskByThread(row.assignee.botId, row.assignee.destination.threadId)?.title,
    });
  };

  return async ({ res, url, path, method, auth, json }) => {
    const m = /^\/api\/threads\/([\w-]+)\/job$/.exec(path);
    if (!m || method !== "GET") return PASS;
    const threadId = m[1]!;
    const params = url.searchParams;
    const scope = params.get("scope") ?? "job";
    if (scope !== "job" && scope !== "turn") return json(res, 400, { error: "scope must be job or turn" });
    const number = (name: string, max: number) => {
      const raw = params.get(name);
      if (raw === null || raw === "") return 0;
      const value = Number(raw);
      return Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
    };
    const sinceParam = number("since", Number.MAX_SAFE_INTEGER);
    const wait = number("wait", JOB_WAIT_MAX_MS);
    if (sinceParam === null) return json(res, 400, { error: "since must be a server time in milliseconds" });
    if (wait === null) return json(res, 400, { error: `wait must be 0 to ${JOB_WAIT_MAX_MS} milliseconds` });
    // No `since`: the work open now. A waiter passes back the since it got, so its job does not move under it.
    const since = params.has("since") ? sinceParam : now();
    const full = params.get("full") === "1";
    const known = params.get("version") ?? "";
    const view = read(threadId, scope, since, full);
    if (!view) return json(res, 404, { error: "no such conversation" });
    if (!wait || view.version !== known) return json(res, 200, view);

    const held = await new Promise<{ view: JobView | null } | { error: unknown }>((answer) => {
      let settleTimer: ReturnType<typeof setTimeout> | undefined;
      let done = false;
      const finish = (next: { view: JobView | null } | { error: unknown }) => {
        if (done) return;
        done = true;
        clearTimeout(settleTimer);
        clearTimeout(deadline);
        clearInterval(recheck);
        unsubscribe();
        res.off("close", abandoned);
        answer(next);
      };
      const look = (always: boolean) => {
        if (done) return;
        let next: JobView | null;
        try { next = read(threadId, scope, since, full); } catch (error) { return finish({ error }); }
        if (always || !next || next.version !== known) finish({ view: next });
      };
      const abandoned = () => finish({ view: null });
      const unsubscribe = store.onChange(() => {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => look(false), SETTLE_MS);
      });
      const recheck = setInterval(() => look(false), deps.recheckMs ?? RECHECK_MS);
      const deadline = setTimeout(() => look(true), wait);
      res.on("close", abandoned);
    });
    if (res.writableEnded || res.destroyed) return;
    if ("error" in held) throw held.error;
    if (!held.view) return json(res, 404, { error: "no such conversation" });
    // The hold may have outlived a sign-out: authorize again.
    if (auth.kind === "session" && !deps.sessions.isLive(auth.session.id)) {
      return json(res, 401, { error: "unauthorized: this session has expired or was revoked" });
    }
    const fresh = read(threadId, scope, since, full);
    if (!fresh) return json(res, 404, { error: "no such conversation" });
    return json(res, 200, fresh);
  };
}
