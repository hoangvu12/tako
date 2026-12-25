import type { Routine, RoutineRun } from "./routines";
import { appsInCode } from "../../../../packages/shared/routines";
import { appLabel } from "./app-tools";
import en from "@/locales/en.json";
import { activeLocale, t } from "./i18n";
import { deviceHourCycle } from "@/lib/format-time";

export function partlyDone(run: RoutineRun): boolean {
  return run.status === "failed" && run.partial === true && !run.goalStatus;
}

export function routineDateTime(at: number): string {
  return new Date(at).toLocaleString(activeLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: deviceHourCycle() });
}

export function routineFinished(routine: Routine): boolean {
  return routine.schedule.type === "once" && routine.nextRunAt == null && routine.schedule.at <= Date.now();
}

export function routineNextLabel(routine: Routine): string {
  if (!routine.enabled) return t(routineFinished(routine) ? "routines.finishedSchedule" : "routines.pausedSchedule");
  return routine.nextRunAt == null ? t("routines.noNextRun") : t("routines.nextRun", { time: routineDateTime(routine.nextRunAt) });
}

export function routineRunsOn({ runOn, computer }: {
  runOn?: string; computer?: string | null;
}): { label: string; hint: string } {
  const hint = t("routines.runsOn.localHint");
  if (runOn === "cloud") return { label: t("routines.runsOn.cloudDesktop"), hint: t("routines.runsOn.cloudDesktopHint") };
  if (computer === "cloud") return { label: t("routines.runsOn.botCloud"), hint };
  if (computer === "vm") return { label: t("routines.runsOn.botVm"), hint };
  return { label: t("routines.runsOn.local"), hint };
}

export const clockText = (time: string) => {
  const [hour, minute] = time.split(":").map(Number);
  return new Date(2026, 0, 1, hour ?? 0, minute ?? 0).toLocaleTimeString(activeLocale(), { hour: "numeric", minute: "2-digit", hourCycle: deviceHourCycle() });
};

export function probeLine(probe: NonNullable<Routine["probe"]>): string {
  if (probe.kind === "apps") {
    const apps = appsInCode(probe.code ?? "").map(appLabel).join(", ");
    return apps ? t("routines.probe.apps", { apps }) : t("routines.probe.appsUnnamed");
  }
  if (probe.event) return probe.event.says;
  if (probe.kind === "script") {
    const line = probe.post ? t("routines.probe.scriptPost", { place: probe.command ?? "" }) : t("routines.probe.script", { place: probe.command ?? "" });
    return probe.access === "full" ? `${line}. ${t("routines.probe.scriptFullAccess")}` : line;
  }
  let place = probe.url;
  try { const url = new URL(probe.url); place = url.hostname + (url.pathname.length > 1 ? url.pathname : ""); } catch { /* as given */ }
  return t(`routines.probe.${probe.kind as "feed" | "page" | "price"}`, { place });
}

const templatePattern = (template: string) =>
  new RegExp(`^${template.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")).join("[\\s\\S]+")}$`);

export function isLimitSkip(run: Pick<RoutineRun, "status" | "error">): boolean {
  if (run.status !== "missed" || !run.error) return false;
  return [t("server.allowance.held"), en["server.allowance.held"]].some((template) => templatePattern(template).test(run.error!));
}
