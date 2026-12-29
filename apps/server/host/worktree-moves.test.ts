import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createGoingOn } from "./going-on.ts";
import { createWorktreeMoves, type WorktreeMovesDeps } from "./worktree-moves.ts";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function movedWhileItWorked() {
  const now = { busy: true, stopped: false, refused: 0 }, sent: string[] = [];
  const task = { threadId: "roof", cwd: tmpdir() } as NonNullable<ReturnType<WorktreeMovesDeps["store"]["taskByThread"]>>;
  const busy = () => now.busy;
  const goingOn = createGoingOn({
    busy,
    isThere: () => true,
    stoppedByPerson: () => now.stopped,
    start: async (_bot, threadId) => {
      if (now.refused-- > 0) throw Object.assign(new Error("this thread is already working"), { status: 409, code: "thread_busy" });
      sent.push(threadId);
    },
    settled: () => {},
  });
  const moves = createWorktreeMoves({
    dataDir: "/data",
    store: { taskByThread: () => task, placeThread: (_bot, _thread, { cwd }) => { task.cwd = cwd; return task; }, patchTask: () => task } as WorktreeMovesDeps["store"],
    worktrees: { holds: () => false, startFor: async () => ({ from: {}, told: "" }), open: async () => ({ cwd: "/worktrees/barn", made: { branch: "tako/1" } }), undo: async () => {} } as unknown as WorktreeMovesDeps["worktrees"],
    mainThread: () => "main",
    busy,
    goingOn,
  });
  const answered: number[] = [];
  await moves.routes({ res: {} as ServerResponse, path: "/api/bots/b/tasks/roof/worktree", method: "POST", json: (_res: unknown, status: number) => { answered.push(status); } } as unknown as Parameters<typeof moves.routes>[0]);
  expect(answered).toEqual([200]);
  moves.turnEnded("b", "roof", true);
  return { now, sent, goingOn };
}

it("lets a moved thread go on once it is free, however long its turn takes to settle", async () => {
  const { now, sent, goingOn } = await movedWhileItWorked();
  await vi.advanceTimersByTimeAsync(5_000);
  expect([sent, goingOn.owes("roof")]).toEqual([[], true]);
  now.busy = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect([sent, goingOn.owes("roof")]).toEqual([["roof"], false]);
});

it("sends the message again when the thread was taken just before it", async () => {
  const { now, sent, goingOn } = await movedWhileItWorked();
  now.busy = false;
  now.refused = 2;
  await vi.advanceTimersByTimeAsync(5_000);
  expect([sent, goingOn.owes("roof")]).toEqual([["roof"], false]);
});

it("sends nothing after another turn started or the person stopped the thread", async () => {
  const [other, stopped] = [await movedWhileItWorked(), await movedWhileItWorked()];
  other.goingOn.turnStarted("roof");
  stopped.now.stopped = true;
  other.now.busy = stopped.now.busy = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect([other.sent, stopped.sent, other.goingOn.owes("roof"), stopped.goingOn.owes("roof")]).toEqual([[], [], false, false]);
});
