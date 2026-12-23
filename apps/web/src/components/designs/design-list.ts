import { useCallback, useSyncExternalStore } from "react";
import { listenLiveFrames } from "@/lib/live-events";
import { friendlyError } from "@/lib/plain-error";
import { api, ApiError } from "@/state/store";
import type { DesignSummary } from "../../../../../packages/shared/design/design";
import type { DesignFrame } from "../../../../../packages/shared/design/live";
import { designPath, designsPath } from "../../../../../packages/shared/design/routes";

type Read = DesignSummary[] | { failedBecause: string };

const lists = new Map<string, Read>();
const framesSinceAsked = new Map<string, DesignFrame[]>();
const listeners = new Map<string, Set<() => void>>();

function afterFrame(designs: DesignSummary[], frame: DesignFrame): DesignSummary[] {
  if (frame.kind === "design.deleted") return designs.filter(({ id }) => id !== frame.designId);
  const known = designs.find(({ id }) => id === frame.design.id);
  if (known && known.revision > frame.design.revision) return designs;
  return [frame.design, ...designs.filter((design) => design !== known)].sort((a, b) => b.updatedAt - a.updatedAt);
}

function set(botId: string, read: Read): void {
  lists.set(botId, read);
  for (const listener of listeners.get(botId) ?? []) listener();
}

function take(frame: DesignFrame): void {
  framesSinceAsked.get(frame.botId)?.push(frame);
  const designs = lists.get(frame.botId);
  if (Array.isArray(designs)) set(frame.botId, afterFrame(designs, frame));
}

export function readDesigns(botId: string): void {
  const arrived: DesignFrame[] = [];
  framesSinceAsked.set(botId, arrived);
  const answer = (read: Read) => {
    if (framesSinceAsked.get(botId) !== arrived) return;
    framesSinceAsked.delete(botId);
    set(botId, read);
  };
  void api<{ designs: DesignSummary[] }>(designsPath(botId)).then(
    ({ designs }) => answer(arrived.reduce(afterFrame, designs)),
    (error: unknown) => {
      const known = lists.get(botId);
      answer(Array.isArray(known) ? known : { failedBecause: friendlyError(error, "") });
    },
  );
}

function readAgainWhatIsShown(): void {
  for (const botId of new Set([...lists.keys(), ...framesSinceAsked.keys()])) {
    if (listeners.has(botId)) readDesigns(botId);
    else {
      lists.delete(botId);
      framesSinceAsked.delete(botId);
    }
  }
}

listenLiveFrames({
  onFrame(frame) {
    if (frame.kind === "design.changed" || frame.kind === "design.deleted") take(frame);
    else if (frame.kind === "lists.stale") readAgainWhatIsShown();
  },
  onMissedFrames: readAgainWhatIsShown,
});

function watch(botId: string, listener: () => void): () => void {
  const watching = listeners.get(botId) ?? new Set();
  listeners.set(botId, watching.add(listener));
  if (!Array.isArray(lists.get(botId)) && !framesSinceAsked.has(botId)) readDesigns(botId);
  return () => {
    watching.delete(listener);
    if (!watching.size) listeners.delete(botId);
  };
}

export function useDesigns(botId: string): Read | null {
  return useSyncExternalStore(useCallback((listener) => watch(botId, listener), [botId]), () => lists.get(botId) ?? null);
}

export async function renameDesign(botId: string, designId: string, name: string): Promise<void> {
  const design = await api<DesignSummary>(designPath(botId, designId), { method: "PATCH", body: JSON.stringify({ name }) });
  take({ kind: "design.changed", botId, design });
}

export async function deleteDesign(botId: string, designId: string): Promise<void> {
  await api(designPath(botId, designId), { method: "DELETE" }).catch((error: unknown) => {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  });
  take({ kind: "design.deleted", botId, designId });
}
