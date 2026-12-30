import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { LinkFiles } from "../carried-work/link-files.ts";
import { commitsToOffer, packWork } from "../carried-work/pack.ts";
import type { ProjectsElsewhere } from "../carried-work/projects-elsewhere.ts";
import { enginesOn } from "../device-engines.ts";
import { onlineDevice, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { chatsToCarry, pagesShown } from "../device-move/chats.ts";
import { savedById } from "../device-move/saved-by-id.ts";
import type { OneOnOneGoals } from "../host/one-on-one-goals.ts";
import type { ProjectPlace } from "../host/project-place.ts";
import { writtenByPersonOf } from "../memory-trust.ts";
import type { Store, TaskRecord } from "../store.ts";
import { threadMoveArrive, threadMoveDrop, threadMovedTo, threadMoveLive, threadMoveLook, type MovedThread } from "./link-routes.ts";

const LONG_MS = 31 * 60_000;
const RETRY_MS = 2_000;
const LOOK_AGAIN_MS = 250;
const LISTED_MS = 15_000;
const REPORTED_MS = 15_000;

const moveSchema = z.object({ to: z.string(), name: z.string(), botId: z.string(), goesOn: z.boolean(), askedByPerson: z.boolean(), phase: z.enum(["waiting", "copying", "left", "dropping"]), project: z.string().optional(), trackedBy: z.string().optional() });
type Move = z.infer<typeof moveSchema>;

export function savedThreadMoves(dataDir: string) {
  const { entries, save } = savedById(join(dataDir, "thread-moves-out.json"), moveSchema);
  const phase = (threadId: string) => entries.get(threadId)?.phase ?? "";
  return {
    entries, save,
    waitsToLeave: (threadId: string): boolean => phase(threadId) === "waiting",
    holds: (threadId: string): boolean => ["copying", "left"].includes(phase(threadId)),
    hasLeft: (threadId: string): boolean => phase(threadId) === "left",
  };
}

export type Answer = { status: number; body: Record<string, unknown> };
export type AskedBy = "person" | "bot";

export interface LeavingDeps {
  dataDir: string;
  saved: ReturnType<typeof savedThreadMoves>;
  link: DeviceLink;
  files: LinkFiles;
  store: Pick<Store, "bot" | "taskByThread" | "messagesFor" | "activeLeaf">;
  placeElsewhere: ProjectPlace["elsewhere"];
  projectsElsewhere: Pick<ProjectsElsewhere, "put">;
  whyItStays(botId: string, thread: TaskRecord): string | null;
  runs(botId: string, threadId: string): boolean;
  owesTurn(threadId: string): boolean;
  stoppedByPerson(threadId: string): boolean;
  goals: Pick<OneOnOneGoals, "runsIn" | "leaveUnfinished">;
  workUnder(botId: string, threadId: string): boolean;
  reportOnItsWay(threadId: string): boolean;
  hasQueuedMessages(botId: string, threadId: string): boolean;
  identity(botId: string, threadId: string): Omit<MovedThread, "threadId" | "title" | "modelSelection" | "goesOn" | "askedByPerson">;
  listedThere(threadId: string, deviceId: string): boolean;
  handOver(botId: string, thread: TaskRecord, deviceId: string, project: string, goesOn: boolean): void;
  takeBack(threadId: string): void;
  letGo(botId: string, threadId: string): void;
  stopCommands(botId: string, threadId: string): void;
  tellStayed(threadId: string, device: string, why: string): void;
  goOnHere(botId: string, threadId: string, why: string): void;
  freed(): void;
}

class PersonSpoke extends Error {
  constructor() { super("You wrote a message first."); }
}

const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createLeavingThreads(deps: LeavingDeps) {
  const { link, store } = deps;
  const tmp = join(deps.dataDir, "tmp", "thread-moves");
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true, mode: 0o700 });
  const { entries: moves, save } = deps.saved;
  const linesWhenAsked = new Map<string, string | undefined>();
  const liveThere = new Set<string>();

  function put(threadId: string, move: Move): void {
    moves.set(threadId, move);
    save();
  }
  const lastPersonLine = (threadId: string) => {
    const rows = store.messagesFor(threadId);
    return rows.findLast(writtenByPersonOf(rows))?.id;
  };
  const personSpoke = (threadId: string, { botId }: Move) => deps.hasQueuedMessages(botId, threadId) || lastPersonLine(threadId) !== linesWhenAsked.get(threadId);

  async function unlessPersonSpeaks<T>(threadId: string, move: Move, step: () => Promise<T>): Promise<T> {
    let watch: ReturnType<typeof setInterval> | undefined;
    const spoke = new Promise<never>((_resolve, reject) => {
      const look = () => { if (personSpoke(threadId, move)) reject(new PersonSpoke()); };
      look();
      watch = setInterval(look, LOOK_AGAIN_MS);
    });
    try { return await Promise.race([spoke, step()]); } finally { clearInterval(watch); }
  }

  const done = (deviceId: string, call: Promise<unknown>) => call.then(() => true, () => !link.devices().some(({ id }) => id === deviceId));

  async function forgetThere(threadId: string): Promise<void> {
    for (let move = moves.get(threadId); move?.phase === "dropping"; move = moves.get(threadId)) {
      const { to, trackedBy, goesOn } = move;
      const isSettled = await Promise.all([
        done(to, link.call(to, threadMoveDrop, { threadId })),
        trackedBy === undefined || done(trackedBy, link.call(trackedBy, threadMovedTo, { threadId, to: link.id, goesOn })),
      ]);
      if (moves.get(threadId) !== move) return;
      if (isSettled.every(Boolean)) {
        moves.delete(threadId);
        return save();
      }
      await later(RETRY_MS);
    }
  }

  function stay(threadId: string, move: Move, why: string, goesOn = move.goesOn): void {
    put(threadId, { ...move, phase: "dropping" });
    linesWhenAsked.delete(threadId);
    void forgetThere(threadId);
    if (store.taskByThread(move.botId, threadId)) {
      deps.tellStayed(threadId, move.name, why);
      if (goesOn) return deps.goOnHere(move.botId, threadId, why);
    }
    deps.freed();
  }

  async function copy(threadId: string, move: Move): Promise<string> {
    const step = <T>(work: () => Promise<T>): Promise<T> => unlessPersonSpeaks(threadId, move, work);
    const { botId, to } = move, thread = store.taskByThread(botId, threadId)!, bot = store.bot(botId)!, cwd = thread.cwd!;
    const asked = await step(() => deps.placeElsewhere(threadId, to, cwd));
    if (!asked || "notThere" in asked) throw new Error("This thread works in no project.");
    if ("error" in asked) throw new Error(asked.error);
    const { project, subfolder } = asked, there = await step(() => deps.projectsElsewhere.put(to, { project }));
    if ("error" in there) throw new Error(there.error);
    const modelSelection = thread.modelSelection ?? bot.modelSelection;
    const { held } = await step(async () => link.call(to, threadMoveLook, { botId, modelSelection, askedByPerson: move.askedByPerson, path: there.path, offered: await commitsToOffer(cwd) }, { timeoutMs: LONG_MS }));
    const folder = join(tmp, randomUUID());
    mkdirSync(folder, { mode: 0o700 });
    const bundle = join(folder, "work.bundle"), transcript = join(folder, "transcript.json");
    const copying = (async () => {
      const work = await packWork({ cwd, held, file: bundle, tmp: folder });
      const alone = { ...bot, tasks: [thread], threadId }, chats = await chatsToCarry(store, alone, deps.dataDir);
      const paths = [...chats.attachments.map(({ name }) => `attachments/${name}`), ...pagesShown(store, alone, deps.dataDir)];
      writeFileSync(transcript, JSON.stringify(store.messagesFor(threadId)), { mode: 0o600 });
      const shown: Array<{ path: string; file: string }> = [];
      const offerFrom = async (next: number): Promise<void> => {
        const path = paths[next];
        if (path) return deps.files.whileOffered(to, join(deps.dataDir, path), async (file) => { shown.push({ path, file }); await offerFrom(next + 1); });
        await deps.files.whileOffered(to, bundle, (workFile) => deps.files.whileOffered(to, transcript, (transcriptFile) => link.call(to, threadMoveArrive, {
          thread: { ...deps.identity(botId, threadId), threadId, title: thread.title, modelSelection, goesOn: move.goesOn, askedByPerson: move.askedByPerson },
          project: project.id, path: there.path, subfolder, commitsGoBack: there.commitsGoBack, work, chats, files: { work: workFile, transcript: transcriptFile, shown },
        }, { timeoutMs: LONG_MS })));
      };
      await offerFrom(0);
    })().finally(() => rmSync(folder, { recursive: true, force: true }));
    copying.catch(() => {});
    await step(() => copying);
    return project.id;
  }

  async function leaveOnceAnswered(threadId: string): Promise<void> {
    const move = moves.get(threadId)!, wasStoppedBefore = deps.stoppedByPerson(threadId);
    while (deps.runs(move.botId, threadId) || deps.owesTurn(threadId)) {
      await later(LOOK_AGAIN_MS);
      if (moves.get(threadId) !== move) return;
    }
    if (!wasStoppedBefore && deps.stoppedByPerson(threadId)) return stay(threadId, move, "You stopped it.", false);
    await leave(threadId);
  }

  async function leave(threadId: string): Promise<void> {
    const move = { ...moves.get(threadId)!, phase: "copying" as const }, { botId } = move;
    put(threadId, move);
    try {
      if (!store.taskByThread(botId, threadId)) return stay(threadId, move, "It was deleted.");
      if (deps.workUnder(botId, threadId)) throw new Error("Its subagents are still working.");
      for (const until = Date.now() + REPORTED_MS; deps.reportOnItsWay(threadId);) {
        if (Date.now() > until) throw new Error("Its last answer hasn't reached the bot that opened it yet.");
        await later(LOOK_AGAIN_MS);
      }
      const project = await copy(threadId, move);
      if (personSpoke(threadId, move)) throw new PersonSpoke();
      put(threadId, { ...move, phase: "left", project });
      deps.goals.leaveUnfinished(threadId);
    } catch (error) {
      return stay(threadId, move, (error as Error).message, move.goesOn && !(error instanceof PersonSpoke));
    }
    await finish(threadId, false);
  }

  async function finish(threadId: string, mayRunThere: boolean): Promise<void> {
    const move = moves.get(threadId)!, { botId, to } = move, thread = store.taskByThread(botId, threadId);
    for (;;) {
      let isHandedOver = false;
      try {
        if (move.trackedBy === undefined) {
          if (thread) deps.handOver(botId, thread, to, move.project!, move.goesOn);
        } else if (move.trackedBy !== to) await link.call(move.trackedBy, threadMovedTo, { threadId, to, goesOn: move.goesOn });
        isHandedOver = true;
        await link.call(to, threadMoveLive, { threadId });
        break;
      } catch (error) {
        const status = error instanceof DeviceLinkError ? error.status : undefined, neverAsked = !isHandedOver || status === 503;
        if ((isHandedOver && (status === 409 || status === 404)) || (neverAsked && !mayRunThere)) {
          if (move.trackedBy === undefined) deps.takeBack(threadId);
          return stay(threadId, move, (error as Error).message);
        }
        if (!neverAsked) mayRunThere = true;
      }
      await later(RETRY_MS);
    }
    liveThere.add(threadId);
    for (const until = Date.now() + (mayRunThere ? 0 : LISTED_MS); liveThere.has(threadId) && !deps.listedThere(threadId, to) && Date.now() < until;) await later(LOOK_AGAIN_MS);
    clearLeftCopy(threadId);
  }

  function clearLeftCopy(threadId: string): void {
    if (!liveThere.delete(threadId)) return;
    const { botId } = moves.get(threadId)!;
    if (store.taskByThread(botId, threadId)) {
      deps.stopCommands(botId, threadId);
      deps.letGo(botId, threadId);
    }
    moves.delete(threadId);
    save();
    deps.freed();
  }

  const isMoving = (threadId: string) => ["waiting", "copying", "left"].includes(moves.get(threadId)?.phase ?? "");

  return {
    clearLeftCopy,
    async move(botId: string, threadId: string, wanted: string, by: AskedBy): Promise<Answer> {
      const refuse = (status: number, error: string): Answer => ({ status, body: { error } });
      const thread = store.taskByThread(botId, threadId);
      if (!thread) return refuse(404, "That thread doesn't run on this computer.");
      const stays = deps.whyItStays(botId, thread);
      if (stays) return refuse(409, stays);
      if (isMoving(threadId)) return refuse(409, `This thread is moving to ${moves.get(threadId)!.name} already.`);
      const device = onlineDevice(link, wanted);
      if (device instanceof DeviceLinkError) return refuse(device.status, device.message);
      if (device.self) return refuse(409, `This thread runs on ${device.name} already.`);
      if (deps.workUnder(botId, threadId)) return refuse(409, "Its subagents are still working. Move it when they are done.");
      const engines = await enginesOn(link, device.id).catch((error: Error) => error);
      if (engines instanceof Error) return refuse(502, engines.message);
      if (!engines.some(({ connected }) => connected)) return refuse(409, `No AI is signed in on ${device.name}. Sign one in there first.`);
      if (isMoving(threadId)) return refuse(409, `This thread is moving to ${moves.get(threadId)!.name} already.`);
      const isWorking = store.taskByThread(botId, threadId)?.busy === true, { trackedBy } = deps.identity(botId, threadId);
      linesWhenAsked.set(threadId, lastPersonLine(threadId));
      put(threadId, { to: device.id, name: device.name, botId, goesOn: isWorking || deps.goals.runsIn(threadId) || by === "bot", askedByPerson: by === "person", phase: "waiting", ...(trackedBy === link.id ? {} : { trackedBy }) });
      void leaveOnceAnswered(threadId);
      return { status: 200, body: { device: device.name, afterReply: isWorking, told: isWorking ? `The thread moves to ${device.name} when this turn ends, and goes on there by itself: end the turn now.` : `The thread is moving to ${device.name}.` } };
    },

    turnEnded(threadId: string, stoppedByPerson: boolean): void {
      const move = moves.get(threadId);
      if (move?.phase === "waiting" && stoppedByPerson) stay(threadId, move, "You stopped it.", false);
    },

    whyNotWritable(threadId: string): string | undefined {
      const move = moves.get(threadId);
      if (move?.phase !== "left") return undefined;
      const isOnline = link.devices().some(({ id, online }) => id === move.to && online);
      return isOnline ? `This thread is moving to ${move.name}. Write again in a moment.` : `This thread is on its way to ${move.name}, which is offline. It goes on there when ${move.name} is back.`;
    },

    start(): void {
      for (const [threadId, move] of moves) {
        if (move.phase === "left") void finish(threadId, true);
        else if (move.phase === "dropping") void forgetThere(threadId);
        else stay(threadId, move, `${link.name} was restarted.`, false);
      }
    },
  };
}

export type LeavingThreads = ReturnType<typeof createLeavingThreads>;
