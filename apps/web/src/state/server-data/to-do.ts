import type { ToDoList } from "../../../../../packages/shared/to-do";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const PATH = "/api/to-do";
const CHANGED = "to-do";

const TO_DO: Read<ToDoList> = {
  path: PATH,
  due: { on: [CHANGED] },
  answer: (body) => snapshotArrays(body as ToDoList, "items"),
};

export const useToDoList = (): Shown<ToDoList> => useRead(TO_DO);

export function useToDoRemovals(): { notRemoved(id: string): boolean; remove(id: string): void } {
  const { whyFailed, save } = useChanges(TO_DO, CHANGED);
  return {
    notRemoved: (id) => whyFailed(id) !== null,
    remove: (id) => void save({
      of: id, path: `${PATH}/${encodeURIComponent(id)}`, method: "DELETE", undoable: true,
      applied: ({ items }) => ({ items: items.filter((item) => item.id !== id) }),
    }),
  };
}
