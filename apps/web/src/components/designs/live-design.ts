import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { motionReduced } from "@/lib/ghost-exit";
import { listenLiveFrames } from "@/lib/live-events";
import { friendlyError } from "@/lib/plain-error";
import { api, ApiError } from "@/state/store";
import type { Design } from "../../../../../packages/shared/design/design";
import { designAfter, type DesignChangedFrame } from "../../../../../packages/shared/design/live";
import { designPath } from "../../../../../packages/shared/design/routes";
import type { RuntimeEvent } from "../../../../../packages/shared/runtime-events";
import { changedNodes, designWithout, playIn, type Play } from "./playback";

export type DesignProblem = "gone" | "unread";

export interface LiveDesign {
  play: Play | null;
  name: string | null;
  problem: DesignProblem | null;
  reason: string;
  workers: readonly string[];
  isAtWork: boolean;
  isChecking: boolean;
}

interface Followed {
  botId: string;
  designId: string;
  now: LiveDesign;
  followers: Set<() => void>;
  isReading: boolean;
  unapplied: DesignChangedFrame[];
  checks: Set<string>;
}

const LATE_MS = 500;
const RECENT_MS = 15_000;
const NOT_READ_YET: LiveDesign = { play: null, name: null, problem: null, reason: "", workers: [], isAtWork: false, isChecking: false };

const followed = new Map<string, Followed>();
let recent: Array<{ frame: DesignChangedFrame; at: number }> = [];

function update(one: Followed, changes: Partial<LiveDesign>): void {
  one.now = { ...one.now, ...changes };
  for (const follower of one.followers) follower();
}

function withWorker({ workers }: LiveDesign, frame: DesignChangedFrame | undefined): Partial<LiveDesign> {
  const worker = frame?.by?.threadId;
  return worker ? { isAtWork: true, workers: workers.includes(worker) ? workers : [...workers, worker] } : {};
}

const workerOf = (frame: DesignChangedFrame | undefined): string | null => frame?.by?.threadId ?? null;

function take(one: Followed, frame: DesignChangedFrame): void {
  const { play } = one.now;
  const after = play && !one.isReading ? designAfter(play.design, frame) : null;
  if (!after) {
    one.unapplied.push(frame);
    void read(one);
  } else if (after !== play!.design) {
    const work = [{ worker: workerOf(frame), nodes: Object.keys(frame.change!.nodes) }];
    update(one, { play: playIn(play!, after, work, performance.now(), motionReduced()), ...withWorker(one.now, frame) });
  }
}

async function read(one: Followed): Promise<void> {
  if (one.isReading) return;
  one.isReading = true;
  const answer = await api<Design>(designPath(one.botId, one.designId)).catch((error: unknown) => error);
  one.isReading = false;
  if (followed.get(one.designId) !== one) return;
  if (answer instanceof ApiError && answer.status === 404) return update(one, { problem: "gone" });
  if (answer instanceof Error) return update(one, { problem: "unread", reason: friendlyError(answer, "") });
  readAs(one, answer as Design);
  for (const frame of one.unapplied.splice(0)) take(one, frame);
}

function readAs(one: Followed, design: Design): void {
  if (one.now.name === null) update(one, { name: design.name });
  const { play } = one.now, last = one.unapplied.findLast((frame) => frame.design.revision <= design.revision);
  if (!play) return update(one, { play: { design, parts: [], since: performance.now() }, problem: null, ...withWorker(one.now, last) });
  if (design.revision <= play.design.revision) return update(one, { problem: null });
  const work = [{ worker: workerOf(last), nodes: changedNodes(play.design, design) }];
  update(one, { play: playIn(play, design, work, performance.now(), motionReduced()), problem: null, ...withWorker(one.now, last) });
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

function readAllAgain(): void {
  for (const one of followed.values()) void read(one);
}

listenLiveFrames({
  onFrame(frame) {
    if (frame.kind === "design.changed") {
      const now = performance.now();
      recent = [...recent.filter(({ at }) => now - at < RECENT_MS), { frame, at: now }];
      const one = followed.get(frame.design.id);
      if (!one) return;
      if (one.now.name !== frame.design.name) update(one, { name: frame.design.name });
      take(one, frame);
    } else if (frame.kind === "design.deleted") {
      const one = followed.get(frame.designId);
      if (one) update(one, { problem: "gone" });
    } else if (frame.kind === "message" || frame.kind === "message.patch") {
      const card = frame.message.design, one = card && card.state !== "working" ? followed.get(card.designId) : undefined;
      if (one?.now.isAtWork) update(one, { isAtWork: false });
    } else if (frame.kind === "runtime") noteCheck(frame.event);
    else if (frame.kind === "lists.stale") readAllAgain();
  },
  onMissedFrames: readAllAgain,
});

function follow(botId: string, designId: string, follower: () => void): () => void {
  const one = followed.get(designId) ?? { botId, designId, now: NOT_READ_YET, followers: new Set(), isReading: false, unapplied: [], checks: new Set() };
  one.followers.add(follower);
  if (!followed.has(designId)) {
    followed.set(designId, one);
    void read(one);
  }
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
  const live = useSyncExternalStore(
    useCallback((changed: () => void) => follow(botId, designId, changed), [botId, designId]),
    () => followed.get(designId)?.now ?? NOT_READ_YET,
  );
  const held = live.play?.design.revision;
  useEffect(() => {
    if (held === undefined || held >= revision) return;
    const late = setTimeout(() => { const one = followed.get(designId); if (one) void read(one); }, LATE_MS);
    return () => clearTimeout(late);
  }, [designId, held, revision]);
  const actions = useMemo(() => ({
    retry() {
      const one = followed.get(designId);
      if (!one) return;
      update(one, { problem: null });
      void read(one);
    },
    playSince: (since: number) => playSince(designId, since),
  }), [designId]);
  return { ...live, ...actions };
}
