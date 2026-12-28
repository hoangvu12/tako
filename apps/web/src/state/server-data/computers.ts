import { t } from "@/lib/i18n";
import type { ComputersView, NewComputer } from "../../../../../packages/shared/computers";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const PATH = "/api/computers";

const COMPUTERS: Read<ComputersView> = {
  path: PATH,
  due: { on: ["computers", "home"] },
  answer: (body) => snapshotArrays(body as ComputersView, "computers"),
};

export const useAddedComputers = (): Shown<ComputersView> => useRead(COMPUTERS);

export interface ComputerSaves {
  add(computer: NewComputer): Promise<boolean>;
  isAdding: boolean;
  notAdded: string | undefined;
  remove(id: string): Promise<boolean>;
  isRemoving(id: string): boolean;
  notRemoved(id: string): string | undefined;
}

export function useComputerSaves(): ComputerSaves {
  const { busy, failed, save } = useChanges(COMPUTERS, "computers", t("error.plain.generic"));
  return {
    add: (computer) => save({ of: "new", path: PATH, method: "POST", body: computer }),
    isAdding: busy("new"),
    notAdded: failed("new"),
    remove: (id) => save({ of: id, path: `${PATH}/${id}`, method: "DELETE",
      applied: (kept) => ({ ...kept, computers: kept.computers.filter((one) => one.id !== id) }) }),
    isRemoving: busy,
    notRemoved: failed,
  };
}
