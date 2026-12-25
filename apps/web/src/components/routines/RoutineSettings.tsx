import { useEffect, useState } from "react";

import { loadAppListings } from "@/lib/app-listings";
import { appLabel } from "@/lib/app-tools";
import { isDone, plainWhen } from "@/lib/automations";
import { activeLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { lowerFirst, upperFirst } from "@/lib/lower-first";
import { effectivePlace } from "@/lib/place";
import { clockText, probeLine, routineRunsOn } from "@/lib/routine-display";
import { scheduleFromDraft, whenDraftFor, type WhenDraft, type WhenPreset } from "@/lib/routine-when";
import type { Routine, RoutineIntervalWindow, RoutineProbe } from "@/lib/routines";
import { saveCap, type RoutineForecast } from "@/lib/spend";
import { phoneApp } from "@/lib/store-app";
import type { Bot } from "@/state/store";
import { appsInCode } from "../../../../../packages/shared/routines";
import { useOptimisticPick, type RowSaves, type ShownRoutine } from "./routine-saves";
import { BackupPill, MainAiPill } from "../bot-panel/OwnModelPills";
import { Check, Copy } from "../../icons";
import type { useAutomationActions } from "../automations/actions";
import { CodeBlock } from "../CodeBlock";
import { appLogo } from "../connect-apps/logos";
import { ServiceTile } from "../ServiceIcon";
import { SelectPill } from "../ui/SelectPill";
import { EventLabel, EventRows } from "./EventRows";
import { ExpandRow, pillCls, Row, SavedDate, SavedField, SavedTime, selectCls, Surface } from "./RoutineRows";

const PRESETS: readonly Exclude<WhenPreset, "keep">[] = ["daily", "weekdays", "weekly", "hourly", "once"];
const PROBE_KINDS = ["page", "feed", "price"] as const;
const HALF_HOURS = Array.from({ length: 48 }, (_, half) => `${String(Math.floor(half / 2)).padStart(2, "0")}:${half % 2 ? "30" : "00"}`);
const LATEST_START = "23:00";
const ALL_DAY = "all-day";

const dayName = (day: number) => new Date(2026, 0, 4 + day).toLocaleDateString(activeLocale(), { weekday: "long" });
const times = (from: readonly string[], kept?: string) => [...new Set(kept ? [...from, kept] : from)].sort().map((time) => ({ value: time, label: clockText(time) }));

type Schedule = Routine["schedule"];
type IntervalSchedule = Extract<Schedule, { type: "interval" }>;
const hasClockTime = ({ preset }: WhenDraft) => preset !== "hourly" && preset !== "keep";

export interface ForecastState { value: RoutineForecast | null; failed: boolean; reload: () => void }

export function RoutineSettings({ bot, shown: { automation, routine }, saves, actions, forecast }: {
  bot: Bot;
  shown: ShownRoutine & { routine: Routine };
  saves: RowSaves;
  actions: ReturnType<typeof useAutomationActions>;
  forecast: ForecastState;
}) {
  const [draft, setDraft] = useState<WhenDraft | null>(null);
  const event = draft ? undefined : routine.probe?.event;
  const when = draft ?? whenDraftFor(routine.schedule);
  const changeWhen = (change: Partial<WhenDraft>) => {
    const next = { ...when, ...change };
    setDraft(next);
    const { schedule, error } = scheduleFromDraft(next);
    if (!schedule) return saves.fail("when", error && t(error));
    void saves.routine("when", routine.id, { schedule, ...(event ? { probe: null } : {}), ...(!routine.enabled && isDone(routine) ? { enabled: true } : {}) })
      .then(() => setDraft((current) => (current === next ? null : current)));
  };
  const onlyOnce = when.preset === "once";
  const runsByInterval = when.preset === "hourly" || routine.schedule.type === "interval" && when.preset === "keep";
  return (
    <Surface data-routine-card="settings">
      <Row name="runs" label={t("routines.page.runs")} error={hasClockTime(when) && !event ? undefined : saves.errors.when}>
        <SelectPill data-panel-select="routine-when" aria-label={t("routines.page.runs")} value={event ? "event" : when.preset} className={selectCls}
          options={[
            ...(event ? [{ value: "event" as const, label: <EventLabel event={event} /> }] : []),
            ...(!event && when.preset === "keep" ? [{ value: "keep" as const, label: upperFirst(plainWhen(withoutHours(routine.schedule))) }] : []),
            ...PRESETS.map((preset) => ({ value: preset, label: t(`routines.inline.preset.${preset}`) })),
          ]}
          onChange={(preset) => { if (preset !== "event") changeWhen({ preset }); }} />
      </Row>
      {event && <EventRows routine={routine} event={event} saves={saves} />}
      {!event && hasClockTime(when) && (
        <Row name="time" label={t("routines.inline.time")} error={saves.errors.when} stacks>
          {when.preset === "weekly" && (
            <SelectPill aria-label={t("routines.inline.day")} value={String(when.day)} className={selectCls}
              options={[0, 1, 2, 3, 4, 5, 6].map((day) => ({ value: String(day), label: dayName(day) }))} onChange={(day) => changeWhen({ day: Number(day) })} />
          )}
          {onlyOnce && <SavedDate label={t("routines.inline.date")} value={when.date} onSave={(date) => changeWhen({ date })} />}
          <SavedTime key={when.time} value={when.time} onSave={(time) => (time ? changeWhen({ time }) : saves.fail("when", t("routines.inline.error.time")))} />
        </Row>
      )}
      {!event && runsByInterval && <OnlyBetween routine={routine} saves={saves} />}
      {event && routine.probe?.code && <AppScript routine={routine} code={routine.probe.code} saves={saves} />}
      {!event && !onlyOnce && <ChecksFirst routine={routine} saves={saves} />}
      <ExpandRow name="more" label={t("automations.more")} value={<MoreNames routine={routine} once={onlyOnce} />}>
        <More bot={bot} routine={routine} saves={saves} forecast={forecast} when={when} />
        <Row name="address" label={t("routines.address.term")} hint={t("routines.address.hint")} error={actions.addressError}>
          <button type="button" data-routine-action="address" disabled={Boolean(actions.busy)} onClick={() => void actions.copyRoutineAddress(automation)} className={pillCls}>
            <AddressLabel copied={actions.copied !== null} has={automation.addressId !== undefined} />
          </button>
        </Row>
      </ExpandRow>
    </Surface>
  );
}

const iconCls = "-translate-y-px in-[.tako-mobile]:translate-y-0";

export function AddressLabel({ copied, has }: { copied: boolean; has: boolean }) {
  return (
    <>
      {copied ? <Check size={14} aria-hidden="true" className={iconCls} /> : <Copy size={14} aria-hidden="true" className={iconCls} />}
      {t(copied ? "automations.address.copied" : has ? "automations.address.copy" : "routines.address.get")}
    </>
  );
}

function withoutHours(schedule: Schedule): Schedule {
  if (schedule.type !== "interval") return schedule;
  const { window: _, ...allDay } = schedule;
  return allDay;
}

function OnlyBetween({ routine, saves }: { routine: Routine; saves: RowSaves }) {
  const schedule: IntervalSchedule | null = routine.schedule.type === "interval" ? routine.schedule : null;
  const [hours, pick] = useOptimisticPick<RoutineIntervalWindow | null>(schedule?.window ?? null, (window) => saves.routine("hours", routine.id, { schedule: { ...schedule!, window } }));
  const starts = HALF_HOURS.filter((time) => time < (hours?.end ?? "23:30"));
  return (
    <Row name="hours" label={t("routines.hours.between")} error={saves.errors.hours} stacks={hours !== null}>
      <SelectPill aria-label={t(hours ? "routines.hours.start" : "routines.hours.between")} disabled={!schedule} value={hours?.start ?? ALL_DAY} className={selectCls}
        options={[{ value: ALL_DAY, label: t("routines.hours.anyTime") }, ...times(starts, hours?.start)]}
        onChange={(start) => pick(start === ALL_DAY ? null : { start, end: hours?.end ?? (start < LATEST_START ? LATEST_START : "23:30") })} />
      {hours && (
        <>
          <span>{lowerFirst(t("routines.hours.to"))}</span>
          <SelectPill aria-label={t("routines.hours.end")} value={hours.end} className={selectCls}
            options={times(HALF_HOURS.filter((time) => time > hours.start), hours.end)} onChange={(end) => pick({ ...hours, end })} />
        </>
      )}
    </Row>
  );
}

function AppScript({ routine, code, saves }: { routine: Routine; code: string; saves: RowSaves }) {
  const [, setNamed] = useState(false);
  useEffect(() => { loadAppListings().then(() => setNamed(true), () => {}); }, []);
  return (
    <ExpandRow name="checks" label={t("routines.probe.first")} value={(
      <span className="inline-flex max-w-full items-center gap-2 align-top">
        {appsInCode(code).map((app) => {
          const logo = appLogo(app);
          return <ServiceTile key={app} size={18} card={{ label: appLabel(app), image: logo?.src, padded: logo?.padded }} />;
        })}
        <span className="truncate">{probeLine({ kind: "apps", url: "", code })}</span>
      </span>
    )}>
      <div data-routine-script="" className="px-3.5 pb-2">
        <CodeBlock code={code} lang="js" />
        {saves.errors.checks && <p role="alert" className="m-0 text-[12px] leading-4 text-danger">{saves.errors.checks}</p>}
        {!routine.probe?.event && <button type="button" data-routine-action="remove-script" onClick={() => void saves.routine("checks", routine.id, { probe: null })} className={cn(pillCls, "-ml-3 bg-transparent text-ink-secondary")}>
          {t("routines.probe.removeScript")}
        </button>}
      </div>
    </ExpandRow>
  );
}

type ProbePick = RoutineProbe["kind"] | "none";

function ChecksFirst({ routine, saves }: { routine: Routine; saves: RowSaves }) {
  const { probe } = routine;
  const [picked, setPicked] = useState<ProbePick | null>(null);
  const kind = picked ?? probe?.kind ?? "none";
  const save = (next: RoutineProbe | null) => void saves.routine("checks", routine.id, { probe: next }).then(() => setPicked(null));
  const pick = (next: ProbePick) => {
    setPicked(next);
    if (next === "none" ? probe : probe && probe.kind !== "script") save(next === "none" ? null : { kind: next, url: probe!.url });
  };
  if (probe?.kind === "apps") return <AppScript routine={routine} code={probe.code ?? ""} saves={saves} />;
  const looksAt = [
    ...(routine.checks ?? []).filter((check) => check !== "probe").map((check) => t(`routines.inline.check.${check}`)),
    ...(probe ? [probeLine(probe)] : []),
  ];
  return (
    <ExpandRow name="checks" label={t("routines.probe.first")} value={looksAt.join(", ") || t("routines.probe.nothing")}>
      <Row name="probe" label={t("routines.probe.kind")} hint={t("routines.probe.hint")} error={saves.errors.checks}>
        <SelectPill aria-label={t("routines.probe.kind")} value={kind} className={selectCls}
          options={[
            { value: "none", label: t("routines.probe.nothing") },
            ...(probe?.kind === "script" ? [{ value: "script" as const, label: probeLine(probe) }] : []),
            ...PROBE_KINDS.map((one) => ({ value: one, label: t(`routines.probe.kind.${one}`) })),
          ]}
          onChange={pick} />
      </Row>
      {kind !== "none" && kind !== "script" && (
        <Row name="probe-url" label={t("routines.address.term")}>
          <SavedField type="url" inputMode="url" aria-label={t("routines.probe.url")} placeholder="https://" value={probe && probe.kind !== "script" ? probe.url : ""}
            onSave={(url) => (url ? save({ kind, url }) : probe && save(null))} className="w-[min(320px,50cqw)]" />
        </Row>
      )}
    </ExpandRow>
  );
}

const ownsModels = (routine: Routine) => (routine.target ?? "bot") === "bot";
const mayStartLate = (routine: Routine, once: boolean) => !once && !routine.probe?.event && routine.schedule.type !== "limit_reset";

function MoreNames({ routine, once }: { routine: Routine; once: boolean }) {
  const [first = "", ...rest] = [
    ...(ownsModels(routine) ? [t("routines.inline.ai")] : []),
    t("usage.cap.label"),
    ...(mayStartLate(routine, once) ? [t("routines.catchUp.short")] : []),
    t("routines.address.term"),
  ];
  const [second, ...others] = rest.map((name) => `, ${lowerFirst(name)}`);
  return <>{first}{second}<span className="@max-[420px]:hidden">{others}</span></>;
}

function More({ bot, routine, saves, forecast, when }: { bot: Bot; routine: Routine; saves: RowSaves; forecast: ForecastState; when: WhenDraft }) {
  const [main, pickMain] = useOptimisticPick(routine.modelSelection, (next) => saves.routine("ai", routine.id, { modelSelection: next ?? null }));
  const [backups, pickBackups] = useOptimisticPick(routine.fallback, (next) => saves.routine("backup", routine.id, { fallback: next ?? null }));
  const [timing, pickTiming] = useOptimisticPick<"exact" | "around">(routine.timing === "around" ? "around" : "exact", (next) => saves.routine("timing", routine.id, { timing: next === "around" ? next : null }));
  const worksOn = routineRunsOn({ runOn: routine.runOn, computer: effectivePlace(bot) });
  const saveWeekly = (text: string) => {
    const usd = text ? Number(text) : null;
    if (usd !== null && !(Number.isFinite(usd) && usd > 0)) return saves.fail("cap", t("usage.cap.invalid"));
    void saves.run("cap", () => saveCap({ kind: "routine", id: routine.id, usd })).then((saved) => { if (saved) forecast.reload(); });
  };
  return (
    <>
      {ownsModels(routine) && (
        <>
          <Row name="ai" label={t("routines.inline.ai")} error={saves.errors.ai}><MainAiPill bot={bot} value={main} onChange={pickMain} className={selectCls} /></Row>
          <Row name="backup" label={t("model.backup.row")} error={saves.errors.backup}><BackupPill bot={bot} main={main} value={backups} onChange={pickBackups} className={selectCls} /></Row>
        </>
      )}
      {!routine.probe?.event && hasClockTime(when) && (
        <Row name="timing" label={t("routines.timing.label")} hint={timing === "around" && routine.runOn === "cloud" ? t("routines.timing.aroundHint") : undefined} error={saves.errors.timing}>
          <SelectPill aria-label={t("routines.timing.label")} value={timing} className={selectCls} onChange={pickTiming}
            options={[{ value: "exact", label: t("routines.timing.exact") }, { value: "around", label: t("routines.timing.around") }]} />
        </Row>
      )}
      <Row name="cap" label={t("usage.cap.label")} hint={t("usage.cap.routineHint")} error={saves.errors.cap}>
        <span aria-hidden="true">$</span>
        <SavedField inputMode="decimal" aria-label={t("usage.cap.label")} disabled={!forecast.value && !forecast.failed} placeholder={t("usage.cap.none")}
          value={forecast.value?.capUsd ? String(forecast.value.capUsd) : ""} onSave={saveWeekly} className="w-20" />
      </Row>
      {mayStartLate(routine, when.preset === "once") && (
        <Row name="late" label={t("routines.catchUp.label")} hint={t("routines.catchUp.hint")} error={saves.errors.late}>
          <SavedField type="number" inputMode="numeric" min={0} step={1} aria-label={t("routines.catchUp.label")} placeholder={t("routines.catchUp.placeholder")}
            value={routine.catchUpMinutes === undefined ? "" : String(routine.catchUpMinutes)}
            onSave={(minutes) => void saves.routine("late", routine.id, { catchUpMinutes: minutes ? Number(minutes) : null })} className="w-20" />
        </Row>
      )}
      {phoneApp() && (
        <Row name="name" label={t("routines.inline.name")} error={saves.errors.name}>
          <SavedField aria-label={t("routines.inline.name")} value={routine.name} maxLength={80} onSave={(name) => { if (name) void saves.routine("name", routine.id, { name }); }} className="w-[min(320px,50cqw)]" />
        </Row>
      )}
      {worksOn.label !== t("routines.runsOn.local") && <Row name="works-on" label={t("routines.inline.worksOn")}>{worksOn.label}</Row>}
      {routine.access === "read-and-draft" && <Row name="access" label={t("routines.inline.uses")}>{t("automations.readsAndDrafts")}</Row>}
      {routine.attachments?.length ? <Row name="files" label={t("routines.inline.files")}><span className="min-w-0 wrap-anywhere text-end">{routine.attachments.map((file) => file.name).join(", ")}</span></Row> : null}
    </>
  );
}
