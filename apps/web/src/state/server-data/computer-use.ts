import { t } from "@/lib/i18n";
import type { ComputerMay, ComputerUseView } from "../../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../../packages/shared/device-link";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const OFFLINE: ComputerUseView = { unavailable: "offline", may: null };

const choiceOn = (deviceId: string): Read<ComputerUseView> => ({
  path: `/api/computer-use/${deviceId}`,
  due: { on: ["computer-permissions", "devices"] },
  answer: (body) => body as ComputerUseView,
  alwaysOfThisServer: true,
});

export interface ComputerChoice extends Pick<Shown<ComputerUseView>, "value" | "failed" | "askAgain"> {
  change(may: ComputerMay): Promise<boolean>;
  notChanged: string | undefined;
}

export function useComputerChoice({ id, online }: Pick<WireDevice, "id" | "online">): ComputerChoice {
  const read = choiceOn(id);
  const { value, failed, askAgain } = useRead(online ? read : null);
  const saves = useChanges(read, "computer-permissions", t("error.plain.generic"));
  return {
    value: online ? value : OFFLINE,
    failed: online && failed,
    askAgain,
    change: (may) => saves.save({ of: id, path: read.path, method: "PUT", body: { may }, undoable: true, applied: (kept) => ({ ...kept, may }) }),
    notChanged: saves.failed(id),
  };
}
