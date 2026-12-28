import { t } from "@/lib/i18n";
import { useServerCompat } from "@/lib/server-compat";
import { levelHas } from "../../../../../packages/shared/server-api";
import type { AllowanceReport } from "../../../../../packages/shared/spend";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const A_NEW_WEEK_SENDS_NO_EVENT_MS = 60_000;

interface Notice {
  notice: "near" | "over" | null;
}
const NOTICE: Read<Notice> = {
  path: "/api/usage/allowance/notice",
  due: { on: ["usage"], afterMs: A_NEW_WEEK_SENDS_NO_EVENT_MS },
  answer: (body) => body as Notice,
  whileRunning: { isRunning: ({ notice }) => notice !== null, askEveryMs: A_NEW_WEEK_SENDS_NO_EVENT_MS },
  alwaysOfThisServer: true,
};
const ALLOWANCE: Read<AllowanceReport> = {
  path: "/api/usage/allowance",
  due: { on: ["usage"], afterMs: A_NEW_WEEK_SENDS_NO_EVENT_MS },
  answer: (body) => body as AllowanceReport,
  whileRunning: { isRunning: ({ level }) => level === "over", askEveryMs: A_NEW_WEEK_SENDS_NO_EVENT_MS },
  alwaysOfThisServer: true,
};

const useServerHasAllowance = () => levelHas(useServerCompat().level, "allowance") !== false;

export function useAllowanceNotice(): { level: "near" | "over"; seen: () => void } | null {
  const notice = useRead(useServerHasAllowance() ? NOTICE : null).value?.notice;
  const { save } = useChanges(NOTICE, "usage", t("error.plain.generic"));
  return notice ? {
    level: notice,
    seen: () => void save({ of: "seen", path: `${NOTICE.path}/seen`, method: "POST", body: {}, applied: () => ({ notice: null }), undoable: true }),
  } : null;
}

export interface LimitReached {
  saver: boolean;
  resetAt: number;
  turnSaverOn(): void;
  isTurningOn: boolean;
  notTurnedOn: boolean;
}

export function useLimitReached(): LimitReached | null {
  const report = useRead(useServerHasAllowance() ? ALLOWANCE : null).value;
  const { save, busy, failed } = useChanges(ALLOWANCE, "usage", t("composer.limit.saverFailed"));
  if (report?.level !== "over") return null;
  const thisWeek = `saver until ${report.resetAt}`;
  return {
    saver: report.saver,
    resetAt: report.resetAt,
    turnSaverOn: () => void save({ of: thisWeek, path: `${ALLOWANCE.path}/saver`, method: "POST", body: { on: true }, applied: (kept) => ({ ...kept, saver: true }) }),
    isTurningOn: busy(thisWeek),
    notTurnedOn: failed(thisWeek) !== undefined,
  };
}
