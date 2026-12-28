import { t } from "@/lib/i18n";
import { useMainBot } from "@/lib/main-bot";
import { friendlyError } from "@/lib/plain-error";
import { CHECK_IN_OFF, type CheckInChange, type CheckInStatus, type CheckInView, type ProactivePrefs, type QuietHours, type TellMeLine, type TellMeRemoval } from "../../../../../packages/shared/check-in";
import { snapshotArrays } from "../api";
import { useStore, type Bot } from "../store";
import { useChanges, type Change } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const PATH = "/api/check-in";
const CHANGED = "check-in";
const NOTES_FILE_ON_DISK_SENDS_NO_EVENT_MS = 60_000;

const checkInOf = (mainBot: Bot | undefined): Read<CheckInView> => ({
  path: PATH,
  due: { on: [CHANGED], afterMs: NOTES_FILE_ON_DISK_SENDS_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as CheckInView, "looks"),
  workedOutFrom: JSON.stringify([mainBot?.id, mainBot?.memoryEnabled]),
});

export function useCheckIn(): Shown<CheckInView> & { status: CheckInStatus } {
  const { state } = useStore();
  const shown = useRead(checkInOf(useMainBot()));
  return { ...shown, status: shown.value?.status ?? state.config?.checkIn ?? CHECK_IN_OFF };
}

function notSaved(why: Error | null): string | undefined {
  if (!why) return undefined;
  const reason = friendlyError(why, "");
  return reason ? t("settings.devices.saveError", { error: reason }) : t("permissionMode.error");
}

export function useCheckInChange(): { error: string | undefined; change(wanted: CheckInChange): void } {
  const { whyFailed, save } = useChanges(checkInOf(useMainBot()), CHANGED);
  return {
    error: notSaved(whyFailed("status")),
    change: (wanted) => void save({
      of: "status", path: PATH, method: "PATCH", body: wanted, undoable: true,
      applied: ({ status: { pausedAt, ...status }, ...kept }) => ({ ...kept, status: { ...status, ...(wanted.enabled === undefined && pausedAt !== undefined ? { pausedAt } : {}), ...wanted } }),
    }),
  };
}

export interface TellMeSaves {
  busy: boolean;
  error: string | undefined;
  addLine(rule: "tell" | "never", text: string): Promise<boolean>;
  removeLine(rule: "tell" | "never", text: string): Promise<boolean>;
  setQuiet(hours: QuietHours | null): Promise<boolean>;
}

export function useTellMeSaves(): TellMeSaves {
  const { busy, whyFailed, save } = useChanges(checkInOf(useMainBot()), CHANGED);
  const sent = (method: "POST" | "DELETE", body: TellMeLine | TellMeRemoval) => ({ of: "tell-me", path: `${PATH}/tell-me`, method, body }) as const;
  const leaves = (change: (tellMe: ProactivePrefs) => Partial<ProactivePrefs>): Pick<Change<CheckInView>, "applied"> => ({ applied: (kept) => ({ ...kept, tellMe: { ...kept.tellMe, ...change(kept.tellMe) } }) });
  return {
    busy: busy("tell-me"),
    error: notSaved(whyFailed("tell-me")),
    addLine: (rule, text) => save(sent("POST", { rule, text })),
    removeLine: (rule, text) => save({ ...sent("DELETE", { rule, text }), ...leaves((tellMe) => ({ [rule]: tellMe[rule].filter((line) => line !== text) })) }),
    setQuiet: (hours) => save({
      ...(hours ? sent("POST", { rule: "quiet", text: `${hours.from} to ${hours.to}` }) : sent("DELETE", { rule: "quiet" })),
      ...leaves(() => ({ quiet: hours })),
      undoable: true,
    }),
  };
}
