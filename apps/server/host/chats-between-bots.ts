import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import { personWait } from "../../../packages/shared/person-wait.ts";
import { writeFileAtomic } from "../atomic.ts";
import { chatFollowups, moveChatFollowups, saveChatFollowup, threadsReferencing } from "../message-db.ts";
import { withMessageNote, type WorkOrigin } from "../peer-provenance.ts";
import { assignmentSchema } from "../runtime/store.ts";
import type { BotRecord, Store } from "../store.ts";
import type { BotMessage } from "./bot-message-arrival.ts";
import { savedUnderWay } from "./bot-messages.ts";
import { withoutCopies } from "./job-files.ts";

const jobSchema = assignmentSchema.extend({ requester: assignmentSchema.shape.requester.extend({ botId: z.string().default("") }) });
type Job = z.output<typeof jobSchema>;

const lineSchema = z.object({
  id: z.string(), side: z.enum(["asked", "received"]), peer: z.object({ botId: z.string(), name: z.string() }), title: z.string(), state: z.string(), why: z.string().optional(),
});
const runsSchema = z.looseObject({
  routines: z.array(z.looseObject({ id: z.string(), name: z.string().optional() })).default([]),
  runs: z.array(z.looseObject({ id: z.string(), routineId: z.string().optional(), status: z.string() })).default([]),
});

const ENDED = new Set(["completed", "failed", "cancelled"]);
const NO_NAME = "a bot";

function savedJobs(dataDir: string): { all: Job[]; forget(): string[] } | undefined {
  const file = join(dataDir, "runtime.db");
  if (!existsSync(file)) return undefined;
  const db = new DatabaseSync(file);
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'assignments'").get()) return void db.close();
  const between = "parent_id IS NOT NULL OR json_extract(json, '$.requester.device') IS NOT NULL";
  const rows = db.prepare("SELECT json FROM assignments").all() as { json: string }[];
  return {
    all: rows.flatMap(({ json }) => jobSchema.safeParse(JSON.parse(json)).data ?? []),
    forget() {
      const now = Date.now();
      db.exec("BEGIN IMMEDIATE");
      const waited = db.prepare(`UPDATE assignments SET status = 'completed', finished_at = ?, json = json_set(json, '$.status', 'completed', '$.outcome', 'done', '$.finishedAt', ?)
        WHERE status IN ('waiting', 'resume') AND NOT (${between}) RETURNING json_extract(json, '$.requester.runId') AS run`).all(now, now) as { run: string | null }[];
      for (const table of ["assignment_events", "inbox"]) db.exec(`DELETE FROM ${table} WHERE assignment_id IN (SELECT id FROM assignments WHERE ${between})`);
      db.exec(`DELETE FROM assignments WHERE ${between}`);
      db.exec("COMMIT");
      db.close();
      return waited.flatMap(({ run }) => run ?? []);
    },
  };
}

export function carryOverChatsBetweenBots({ dataDir, store, mainThread }: { dataDir: string; store: Store; mainThread(botId: string): string }): void {
  const saved = savedJobs(dataDir), jobs = new Map(saved?.all.map((job) => [job.id, job]));
  const between = [...jobs.values()].filter(({ parentId, requester }) => parentId !== undefined && !requester.device && store.bot(requester.botId));
  const routinesFile = join(dataDir, "routines.json"), routines = existsSync(routinesFile) ? runsSchema.safeParse(JSON.parse(readFileSync(routinesFile, "utf8"))).data : undefined;
  const openers = store.bots.flatMap((bot) => store.tasks(bot.id).flatMap(({ openedBy, threadId }) => (openedBy && openedBy.botId !== bot.id ? [{ bot, threadId, by: openedBy }] : [])));
  const nameOf = (botId: string, saved?: string) => store.bot(botId)?.name || saved || openers.find(({ by }) => by.botId === botId)?.by.name || NO_NAME;

  const underWay = savedUnderWay(dataDir), carriedOn = new Set<string>();
  const queued = new Set(chatFollowups("bot").map(({ id }) => id));

  function originOf({ origin }: Job, run: string | undefined): WorkOrigin {
    if (origin.kind === "person" && origin.quote) return { kind: "user", request: origin.quote };
    const routineId = routines?.runs.find(({ id }) => id === run)?.routineId, name = routines?.routines.find(({ id }) => id === routineId)?.name;
    return origin.kind === "routine" && name ? { kind: "routine", name } : { kind: "outside" };
  }

  function send(id: string, from: BotRecord, askedIn: string, answerIn: string, to: { botId: string; name: string }, message: Pick<BotMessage, "text" | "files" | "origin" | "level" | "unattended" | "outside" | "passedOn" | "answers">): void {
    const sender = { botId: from.id, name: from.name, threadId: askedIn, answerIn, ...(from.peers ? { peers: from.peers } : {}) };
    underWay.entries.set(id, { botId: from.id, threadId: askedIn, answerIn, toBotId: to.botId, toName: to.name, toThreadId: "", unread: { id, toBotId: to.botId, act: true, from: sender, read: [], ...message } });
  }

  function carryOver(job: Job): void {
    const { id, requester, assignee } = job, root = jobs.get(job.rootId), run = root?.requester.runId, askedIn = requester.threadId ?? "", asker = store.bot(requester.botId)!;
    if (!store.taskByThread(asker.id, askedIn)) return;
    const answerIn = run ? mainThread(asker.id) : askedIn, worker = { botId: assignee.botId, name: nameOf(assignee.botId) }, here = assignee.device ? null : store.bot(assignee.botId);
    const origin = originOf(job, run), rights = { origin, level: ENDED.has(job.status) ? root?.level ?? job.level : job.level, unattended: run !== undefined, outside: store.taskByThread(asker.id, askedIn)?.outside === true };
    if (!ENDED.has(job.status)) {
      const changes = (job.changes ?? []).filter(({ read }) => !read), begun = job.startedAt === undefined ? [] : [`(You had begun this before Tako was updated. What you did so far is in your earlier conversation with ${asker.name}: look there first, then carry on.)`];
      send(id, asker, askedIn, answerIn, worker, { ...rights, text: [withoutCopies(job.brief), ...changes.map(({ text }) => withoutCopies(text)), ...begun].join("\n\n"), files: [...(job.files ?? []), ...changes.flatMap(({ files }) => files ?? [])], passedOn: job.passedOn ?? [], answers: [] });
      carriedOn.add(id);
      return;
    }
    if (job.deliveredAt !== undefined || job.reply === "none" || !root || ENDED.has(root.status)) return;
    const text = job.status === "completed" ? job.result : `I couldn't finish "${job.title ?? job.brief.slice(0, 60)}". ${job.result}`, answerId = `${id}-answer`;
    if (here) return send(answerId, here, mainThread(here.id), mainThread(here.id), { botId: asker.id, name: asker.name }, { ...rights, text, files: job.answerFiles, passedOn: [], answers: [{ id, threadId: answerIn }] });
    if (queued.has(answerId)) return;
    const { level, unattended } = rights, peerAsk = { ...worker, level, ...(unattended ? { unattended } : {}) };
    saveChatFollowup({ id: answerId, kind: "bot", ownerId: asker.id, threadId: answerIn, payload: { text, prompt: withMessageNote(text, { from: worker.name, origin }), sendId: answerId, peerAsk, origin, unattended, queuedAt: Date.now() } });
  }

  function leaveOldChat({ assignee, helpers = [] }: Job): void {
    const { botId, destination: { threadId: workedIn } } = assignee;
    if (assignee.device || !store.taskByThread(botId, workedIn)) return;
    const goesOnIn = mainThread(botId);
    moveChatFollowups(workedIn, goesOnIn);
    for (const { threadId, owed } of helpers) {
      const openedBy = owed ? store.taskByThread(botId, threadId)?.openedBy : undefined;
      if (openedBy) store.setTaskOpenedBy(botId, threadId, { ...openedBy, threadId: goesOnIn });
    }
    for (const row of store.messagesFor(workedIn)) if (row.card && personWait(row)?.kind === "question") store.patchMessage(workedIn, row.id, { card: { ...row.card, answered: "unavailable", dismissed: true } });
  }

  for (const job of between) carryOver(job);
  if (between.length) underWay.save();
  for (const job of jobs.values()) if (!ENDED.has(job.status) && (job.parentId !== undefined || job.requester.device)) leaveOldChat(job);

  function stateOf(id: string, state: string): "waiting" | "answered" | "stopped" | "ended" {
    if (carriedOn.has(id)) return "waiting";
    return state === "replied" || state === "withheld" ? "answered" : state === "stopped" ? "stopped" : "ended";
  }

  const withoutOldLine = { botJob: undefined };
  for (const threadId of threadsReferencing('"botJob":{')) {
    const chatOf = store.botByThread(threadId);
    for (const row of chatOf ? store.messagesFor(threadId) : []) {
      const line = lineSchema.safeParse((row as { botJob?: unknown }).botJob).data;
      if (!line) continue;
      const { id, side, peer, title, why } = line, job = jobs.get(id), name = nameOf(peer.botId, peer.name);
      const workedIn = job?.assignee.destination.threadId || openers.find(({ bot, by, threadId: half }) => bot.id === peer.botId && by.botId === chatOf!.id && store.messagesFor(half).some(({ sendId }) => sendId === id))?.threadId;
      store.patchMessage(threadId, row.id, { ...withoutOldLine, ...(side === "received"
        ? { forModel: true, text: `Earlier ${name} asked you for this: "${title}". It stands in your conversation "Earlier with @${name}".` }
        : { toBot: { id, to: { botId: peer.botId, name }, text: job ? withoutCopies(job.brief) : title, state: stateOf(id, line.state), ...(workedIn && !carriedOn.has(id) ? { threadId: workedIn } : {}), ...(why ? { why } : {}) } }) });
    }
  }

  store.archiveChatsBetweenBots(({ botId, name }) => `Earlier with @${nameOf(botId, name)}`);
  const runs = new Set(saved?.forget());
  const settled = routines?.runs.filter(({ id, status }) => status === "waiting" && runs.has(id)) ?? [];
  if (!settled.length) return;
  for (const run of settled) Object.assign(run, { status: "completed", attention: undefined, finishedAt: Date.now() });
  writeFileAtomic(routinesFile, JSON.stringify(routines, null, 2), { mode: 0o600 });
}
