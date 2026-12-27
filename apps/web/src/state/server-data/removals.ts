import { useChanges, type Changes } from "./changes";
import type { LiveChange, Read } from "./read";

export interface Removals extends Pick<Changes<never>, "busy" | "failed"> {
  remove(id: string): Promise<boolean>;
}

export function useRemovals<Answer>(read: Read<Answer>, makesDue: LiveChange, notRemoved: string, without: (answer: Answer, id: string) => Answer): Removals {
  const { busy, failed, save } = useChanges(read, makesDue, notRemoved);
  return {
    busy,
    failed,
    remove: (id) => save({ of: id, path: `${read.path}/${encodeURIComponent(id)}`, method: "DELETE", applied: (kept) => without(kept, id) }),
  };
}
