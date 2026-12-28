import type { StepQuiet } from "../../../../packages/shared/turn-progress";
import { t } from "./i18n";

const PROCESS_STATE = { network: "chat.liveness.network", busy: "chat.liveness.busy", idle: "chat.liveness.idle" } as const;

export function quietText(quiet: StepQuiet, now: number): string {
  if (quiet.kind !== "output") return t(PROCESS_STATE[quiet.kind]);
  const minutes = Math.floor(Math.max(0, now - quiet.at) / 60_000);
  if (minutes < 1) return t("chat.liveness.outputJustNow");
  if (minutes < 60) return t("chat.liveness.outputMinutes", { count: minutes });
  return t("chat.liveness.outputHours", { count: Math.floor(minutes / 60) });
}
