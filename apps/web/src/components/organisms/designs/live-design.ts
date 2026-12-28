import { useCallback, useEffect, useLayoutEffect, useReducer } from "react";
import { motionReduced } from "@/lib/ghost-exit";
import { listenLiveFrames } from "@/lib/live-events";
import { friendlyError } from "@/lib/plain-error";
import { useDesign } from "@/state/server-data/designs";
import type { Design } from "../../../../../../packages/shared/design/design";
import type { DesignChangedFrame } from "../../../../../../packages/shared/design/live";
import { plainDesign } from "../../../../../../packages/shared/design/plain";
import type { RuntimeEvent } from "../../../../../../packages/shared/runtime-events";
import { designWithout, nodesToPlay, playIn, type Play } from "./playback";

export type DesignProblem = "gone" | "unread";

interface Playing {
  play: Play | null;
  name: string | null;
  workers: readonly string[];
  isAtWork: boolean;
  isChecking: boolean;
}

export interface LiveDesign extends Playing {
  problem: DesignProblem | null;
  reason: string;
}

interface Followed {
  now: Playing;
  stored: Design | null;
  followers: Set<() => void>;
  checks: Set<string>;
}

const LATE_MS = 500;
const RECENT_MS = 15_000;
const NOT_READ_YET: Playing = { play: null, name: null, workers: [], isAtWork: false, isChecking: false };

const followed = new Map<string, Followed>();
let recent: Array<{ frame: DesignChangedFrame; at: number }> = [];

function update(one: Followed, changes: Partial<Playing>): void {
  one.now = { ...one.now, ...changes };
  for (const follower of one.followers) follower();
}

function withWorker({ workers }: Playing, { by }: DesignChangedFrame): Partial<Playing> {
  const worker = by?.threadId;
  return worker ? { isAtWork: true, workers: workers.includes(worker) ? workers : [...workers, worker] } : {};
}

const workerOf = (frame: DesignChangedFrame | undefined): string | null => frame?.by?.threadId ?? null;

function playOn(play: Play, stored: Design, frame: DesignChangedFrame | undefined, drawn: readonly string[]): Play {
  const design = plainDesign(stored);
  return playIn(play, design, [{ worker: workerOf(frame), nodes: nodesToPlay(play.design, design, drawn) }], performance.now(), motionReduced());
}

function playTo(designId: string, design: Design): void {
  const one = followed.get(designId);
  if (!one) return;
  const { stored, now: { play } } = one;
  if (stored && design.revision <= stored.revision) return;
  one.stored = design;
  if (!stored || !play) return update(one, { name: design.name, play: { design: plainDesign(design), parts: [], since: performance.now() } });
  const frame = recent.findLast(({ frame }) => frame.design.id === designId && frame.design.revision === design.revision && frame.change)?.frame;
  const drawn = frame && design.revision === stored.revision + 1 ? Object.keys(frame.change!.nodes) : [];
  update(one, { name: design.name, play: playOn(play, design, frame, drawn) });
}

function noteCheck(event: RuntimeEvent): void {
  const { itemId } = event;
  if (!itemId || (event.type !== "item.started" && event.type !== "item.completed")) return;
  for (const one of followed.values()) {
    if (event.type === "item.completed") one.checks.delete(itemId);
    else if (one.now.workers.includes(event.threadId) && event.title?.endsWith("read_design")) one.checks.add(itemId);
    if (one.now.isChecking !== one.checks.size > 0) update(one, { isChecking: one.checks.size > 0 });
  }
}

function forgetChecks(): void {
  for (const one of followed.values()) {
    one.checks.clear();
    update(one, { isChecking: false });
  }
}

listenLiveFrames({
  onFrame(frame) {
    if (frame.kind === "design.changed") {
      const now = performance.now();
      recent = [...recent.filter(({ at }) => now - at < RECENT_MS), { frame, at: now }];
      const one = followed.get(frame.design.id);
      if (one && frame.design.revision > (one.stored?.revision ?? 0)) update(one, { name: frame.design.name, ...withWorker(one.now, frame) });
    } else if (frame.kind === "message" || frame.kind === "message.patch") {
      const card = frame.message.design, one = card && card.state !== "working" ? followed.get(card.designId) : undefined;
      if (one?.now.isAtWork) update(one, { isAtWork: false });
    } else if (frame.kind === "runtime") noteCheck(frame.event);
    else if (frame.kind === "lists.stale") forgetChecks();
  },
  onMissedFrames: forgetChecks,
});

function follow(designId: string, follower: () => void): () => void {
  const one = followed.get(designId) ?? { now: NOT_READ_YET, stored: null, followers: new Set(), checks: new Set() };
  one.followers.add(follower);
  followed.set(designId, one);
  return () => {
    one.followers.delete(follower);
    if (!one.followers.size) followed.delete(designId);
  };
}

function playSince(designId: string, since: number): void {
  const one = followed.get(designId);
  if (!one?.now.play || one.followers.size > 1) return;
  const { design } = one.now.play;
  const frames = recent.filter(({ frame, at }) => frame.design.id === designId && frame.design.revision <= design.revision && frame.change && at >= since).map(({ frame }) => frame);
  const nodesOf = new Map<string | null, string[]>();
  for (const frame of frames) nodesOf.set(workerOf(frame), [...nodesOf.get(workerOf(frame)) ?? [], ...Object.keys(frame.change!.nodes)]);
  const before = { design: designWithout(design, frames.map(({ change }) => change!)), parts: [] };
  const work = [...nodesOf].map(([worker, nodes]) => ({ worker, nodes }));
  update(one, { play: playIn(before, design, work, performance.now(), motionReduced()) });
  for (const frame of frames) update(one, withWorker(one.now, frame));
}

export function useLiveDesign(botId: string, designId: string, revision: number): LiveDesign & { retry(): void; playSince(since: number): void } {
  const { value: stored, failed, isGone, whyFailed, askAgain } = useDesign(botId, designId);
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  useLayoutEffect(() => follow(designId, drawAgain), [designId]);
  useLayoutEffect(() => { if (stored) playTo(designId, stored); }, [designId, stored]);
  const held = stored?.revision;
  useEffect(() => {
    if (held === undefined || held >= revision) return;
    const late = setTimeout(() => void askAgain(), LATE_MS);
    return () => clearTimeout(late);
  }, [designId, held, revision]);
  return {
    ...followed.get(designId)?.now ?? NOT_READ_YET,
    problem: isGone ? "gone" : failed ? "unread" : null,
    reason: failed ? friendlyError(whyFailed, "") : "",
    retry: () => void askAgain(),
    playSince: useCallback((since: number) => playSince(designId, since), [designId]),
  };
}
