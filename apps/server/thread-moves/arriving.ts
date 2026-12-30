import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

import type { LinkFiles } from "../carried-work/link-files.ts";
import { stateBeforeWork } from "../carried-work/projects-elsewhere.ts";
import { commitsHeld, unpackWork } from "../carried-work/unpack.ts";
import type { DefaultSelectionContext } from "../default-model-selection.ts";
import { readyToRun } from "../default-model-selection.ts";
import { threadEngine, type DeviceEngine } from "../device-engines.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { carriedChatsSchema, movedChat, placeTranscriptIfWhole } from "../device-move/chats.ts";
import { savedById } from "../device-move/saved-by-id.ts";
import type { OpenedWorktree, ThreadWorktrees } from "../host/thread-worktrees.ts";
import type { ModelSelection } from "../contracts.ts";
import { oneAtATime } from "../one-at-a-time.ts";
import { broughtHereSchema } from "../runtime/store.ts";
import type { Message, Store, TaskRecord } from "../store.ts";
import type { WorkBroughtHere } from "../runtime/types.ts";
import { movedThread, threadMoveArrive, threadMoveDrop, threadMoveLive, threadMoveLook, type MovedThread } from "./link-routes.ts";

const madeWorktree = z.object({ repo: z.string(), root: z.string(), branch: z.string(), start: z.string(), madeBranch: z.boolean() });
const arrivedSchema = z.object({
  from: z.string(),
  phase: z.enum(["arrived", "live"]),
  thread: movedThread,
  project: z.string(),
  opened: z.object({ cwd: z.string(), made: madeWorktree }),
  place: broughtHereSchema,
  chats: carriedChatsSchema,
  shown: z.array(z.string()),
});
type Arrived = z.infer<typeof arrivedSchema>;

export interface ArrivingDeps {
  dataDir: string;
  link: Pick<DeviceLink, "name" | "handle">;
  files: Pick<LinkFiles, "bring">;
  store: Pick<Store, "replaceTranscript" | "messagesFor" | "activeLeaf" | "ownBot" | "botByThread" | "patchBot" | "deleteTasks">;
  worktrees: Pick<ThreadWorktrees, "openArrived" | "undo">;
  engines(): Promise<DeviceEngine[]>;
  engineContext: DefaultSelectionContext;
  clearLeftCopy(threadId: string): void;
  isHere(threadId: string): boolean;
  neverHere(): string | null;
  host(thread: MovedThread, task: TaskRecord, place: WorkBroughtHere): void;
  arrivedLine(threadId: string): void;
  goOn(botId: string, threadId: string): Promise<boolean>;
}

export function createArrivingThreads(deps: ArrivingDeps) {
  const { link, store } = deps;
  const folder = join(deps.dataDir, "thread-moves-in");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const { entries, save } = savedById(join(deps.dataDir, "thread-moves-in.json"), arrivedSchema);
  const { entries: wentLive, save: saveWentLive } = savedById(join(deps.dataDir, "thread-moves-done.json"), z.object({}));
  const sentBy = (threadId: string, deviceId: string) => `${threadId} from ${deviceId}`;
  const folderOf = (threadId: string) => join(folder, Buffer.from(threadId).toString("hex"));

  const inTurn = oneAtATime();

  async function engineFor(selection: ModelSelection): Promise<ModelSelection> {
    const engines = await deps.engines(), picked = threadEngine(engines, selection, false, deps.engineContext);
    const engine = engines.find((one) => one.instanceId === picked.instanceId);
    if (!engine || !readyToRun(engine)) throw new DeviceLinkError(409, `No AI is signed in on ${link.name}. Sign one in there first.`);
    return picked;
  }

  async function drop(threadId: string): Promise<void> {
    const arrived = entries.get(threadId);
    if (arrived?.phase === "live" && deps.isHere(threadId)) throw new DeviceLinkError(409, `That thread runs on ${link.name} already.`);
    if (arrived?.phase === "arrived") await deps.worktrees.undo(arrived.opened);
    rmSync(folderOf(threadId), { recursive: true, force: true });
    if (entries.delete(threadId)) save();
  }

  link.handle(threadMoveLook, async ({ botId, modelSelection, askedByPerson, path, offered }) => {
    const refused = askedByPerson || store.ownBot(botId) ? null : deps.neverHere();
    if (refused) throw new DeviceLinkError(409, refused);
    await engineFor(modelSelection);
    return { held: await commitsHeld(path, offered) };
  });

  link.handle(threadMoveArrive, async ({ thread, project, path, subfolder, commitsGoBack, work, chats, files }, caller) => inTurn(thread.threadId, async () => {
    const { threadId } = thread;
    deps.clearLeftCopy(threadId);
    if (deps.isHere(threadId)) throw new DeviceLinkError(409, `That thread runs on ${link.name} already.`);
    await drop(threadId);
    const modelSelection = await engineFor(thread.modelSelection), into = folderOf(threadId);
    mkdirSync(into, { recursive: true, mode: 0o700 });
    const place = { ...await stateBeforeWork(path), commitsGoBack };
    let opened: OpenedWorktree | undefined;
    try {
      await deps.files.bring(caller.id, files.transcript, join(into, "transcript.json"));
      for (const { path: shown, file } of files.shown) {
        mkdirSync(dirname(join(into, shown)), { recursive: true, mode: 0o700 });
        await deps.files.bring(caller.id, file, join(into, shown));
      }
      const bundle = join(into, "work.bundle");
      await deps.files.bring(caller.id, files.work, bundle);
      opened = await deps.worktrees.openArrived({ repo: path, subfolder }, async (worktrees) => (await unpackWork({ repo: path, file: bundle, work, into: worktrees })).worktree);
      rmSync(bundle);
      if (wentLive.delete(sentBy(threadId, caller.id))) saveWentLive();
      entries.set(threadId, { from: caller.id, phase: "arrived", thread: { ...thread, modelSelection }, project, opened, place, chats, shown: files.shown.map(({ path: shown }) => shown) });
      save();
    } catch (error) {
      entries.delete(threadId);
      if (opened) await deps.worktrees.undo(opened);
      rmSync(into, { recursive: true, force: true });
      throw error instanceof DeviceLinkError ? error : new DeviceLinkError(409, (error as Error).message);
    }
    return {};
  }));

  async function settleIn(threadId: string, { thread, project, opened, place, chats, shown }: Arrived): Promise<void> {
    try { await placeChat(threadId, thread.bot.botId, chats, shown); } catch (error) { throw new DeviceLinkError(409, (error as Error).message); }
    deps.host(thread, { ...movedChat(chats, deps.dataDir), modelSelection: thread.modelSelection, cwd: opened.cwd, project }, place);
    deps.arrivedLine(threadId);
  }

  async function placeChat(threadId: string, botId: string, chats: Arrived["chats"], shown: string[]): Promise<void> {
    const into = folderOf(threadId);
    for (const path of shown) {
      const target = join(deps.dataDir, path), unfinished = `${target}.arriving`;
      mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
      await copyFile(join(into, path), unfinished);
      renameSync(unfinished, target);
    }
    const rows = JSON.parse(readFileSync(join(into, "transcript.json"), "utf8")) as Message[];
    if (!placeTranscriptIfWhole(store, botId, deps.dataDir, chats, threadId, rows)) throw new Error("The chat did not arrive whole.");
  }

  async function goOn(threadId: string): Promise<void> {
    const arrived = entries.get(threadId)!, { thread } = arrived;
    rmSync(folderOf(threadId), { recursive: true, force: true });
    if (thread.goesOn && await deps.goOn(thread.bot.botId, threadId)) return;
    if (entries.get(threadId) === arrived) forget(threadId);
  }

  function forget(threadId: string): void {
    if (entries.delete(threadId)) save();
  }

  link.handle(threadMoveLive, async ({ threadId }, caller) => inTurn(threadId, async () => {
    const arrived = entries.get(threadId);
    if (wentLive.has(sentBy(threadId, caller.id))) return {};
    if (arrived && arrived.from !== caller.id) throw new DeviceLinkError(409, "That thread came from another device.");
    if (arrived?.phase === "arrived") {
      if (!deps.isHere(threadId)) await settleIn(threadId, arrived);
      entries.set(threadId, { ...arrived, phase: "live" });
      save();
      wentLive.set(sentBy(threadId, caller.id), {});
      saveWentLive();
      void goOn(threadId);
    } else if (!arrived) throw new DeviceLinkError(409, `${link.name} no longer has what was sent.`);
    return {};
  }));

  link.handle(threadMoveDrop, async ({ threadId }, caller) => inTurn(threadId, async () => {
    if (entries.get(threadId)?.from === caller.id) await drop(threadId);
    return {};
  }));

  return {
    turnEnded: (threadId: string): void => { if (entries.get(threadId)?.phase === "live") forget(threadId); },
    folders: (): string[] => [...entries.values()].map(({ opened }) => opened.cwd),
    start(): void {
      for (const [threadId, { phase }] of entries) if (phase === "live") void goOn(threadId);
    },
  };
}
