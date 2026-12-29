import { useState } from "react";

import { useAppListings } from "@/state/server-data/app-catalog";
import { appLabel } from "@/lib/app-tools";
import { isDone, plainWhen } from "@/lib/automations";
import { dayName } from "@/lib/schedule-label";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { lowerFirst, upperFirst } from "@/lib/lower-first";
import { clockText, probeLine } from "@/lib/routine-display";
import { scheduleFromDraft, whenDraftFor, type WhenDraft, type WhenPreset } from "@/lib/routine-when";
import type { Routine, RoutineIntervalWindow, RoutineProbe } from "@/lib/routines";
import { phoneApp } from "@/lib/store-app";
import { useOtherDevice } from "@/lib/other-device";
import { useDevices } from "@/state/server-data/devices";
import { useRoutineCost, useWeeklyCap } from "@/state/server-data/routine-cost";
import type { Bot } from "@/state/store";
import { appsInCode, computersInCode } from "../../../../../../packages/shared/routines";
import { useOptimisticPick, type RowSaves, type ShownRoutine } from "./routine-saves";
import { Button } from "@/components/atoms/Button";
import { SteadyLabel } from "@/components/atoms/SteadyLabel";
import { BackupPill, MainAiPill } from "@/components/organisms/bot-panel/OwnModelPills";
import { Check, Copy } from "@/icons";
import type { useAutomationActions } from "./actions";
import { CodeBlock } from "@/components/organisms/chat/CodeBlock";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { Dropdown } from "@/components/molecules/Dropdown";
import { EventLabel, EventRows } from "./EventRows";
import { Rows } from "@/components/molecules/RowGroup";
import { ItemRow } from "@/components/molecules/Row";
import { FoldRow } from "@/components/molecules/Fold";
import { SavedDate, SavedField, SavedTime } from "@/components/molecules/SavedFields";
import { Problem } from "@/components/molecules/Problem";

const PRESETS: readonly Exclude<WhenPreset, "keep">[] = ["daily", "weekdays", "weekly", "hourly", "once"];
const PROBE_KINDS = ["page", "feed", "price"] as const;
const HALF_HOURS = Array.from({ length: 48 }, (_, half) => `${String(Math.floor(half / 2)).padStart(2, "0")}:${half % 2 ? "30" : "00"}`);
const LATEST_START = "23:00";
const ALL_DAY = "all-day";

const times = (from: readonly string[], kept?: string) => [...new Set(kept ? [...from, kept] : from)].sort().map((time) => ({ value: time, label: clockText(time) }));

type Schedule = Routine["schedule"];
type IntervalSchedule = Extract<Schedule, { type: "interval" }>;
const hasClockTime = ({ preset }: WhenDraft) => preset !== "hourly" && preset !== "keep";

export function RoutineSettings({ bot, shown: { automation, routine }, saves, actions }: {
  bot: Bot;
  shown: ShownRoutine & { routine: Routine };
  saves: RowSaves;
  actions: ReturnType<typeof useAutomationActions>;
}) {
  const [draft, setDraft] = useState<WhenDraft | null>(null);
  const event = draft ? undefined : routine.probe?.event;
  const when = draft ?? whenDraftFor(routine.schedule);
  const changeWhen = (change: Partial<WhenDraft>) => {
    const next = { ...when, ...change };
    setDraft(next);
    const { schedule, error } = scheduleFromDraft(next);
    if (!schedule) return saves.fail("when", error && t(error));
    void saves.routine("when", routine.id, { schedule, ...(event ? { probe: null } : {}), ...(!routine.enabled && !bot.hidden && isDone(routine) ? { enabled: true } : {}) })
      .then(() => setDraft((current) => (current === next ? null : current)));
  };
  const onlyOnce = when.preset === "once";
  const runsByInterval = when.preset === "hourly" || routine.schedule.type === "interval" && when.preset === "keep";
  return (
    <Rows look="page" data-routine-card="settings" className="mt-4">
      <ItemRow data-routine-row="runs" title={t("routines.page.runs")} error={hasClockTime(when) && !event ? undefined : saves.errors.when}>
        <Dropdown data-panel-select="routine-when" label={t("routines.page.runs")} value={event ? "event" : when.preset}
          options={[
            ...(event ? [{ value: "event" as const, label: <EventLabel event={event} /> }] : []),
            ...(!event && when.preset === "keep" ? [{ value: "keep" as const, label: upperFirst(plainWhen(withoutHours(routine.schedule))) }] : []),
            ...PRESETS.map((preset) => ({ value: preset, label: t(`routines.inline.preset.${preset}`) })),
          ]}
          onValueChange={(preset) => { if (preset !== "event") changeWhen({ preset }); }} />
      </ItemRow>
      {event && <EventRows routine={routine} event={event} saves={saves} />}
      {!event && hasClockTime(when) && (
        <ItemRow data-routine-row="time" title={t("routines.inline.time")} error={saves.errors.when}>
          {when.preset === "weekly" && (
            <Dropdown label={t("routines.inline.day")} value={String(when.day)}
              options={[0, 1, 2, 3, 4, 5, 6].map((day) => ({ value: String(day), label: dayName(day, "long") }))} onValueChange={(day) => changeWhen({ day: Number(day) })} />
          )}
          {onlyOnce && <SavedDate label={t("routines.inline.date")} value={when.date} onSave={(date) => changeWhen({ date })} />}
          <SavedTime key={when.time} value={when.time} onSave={(time) => (time ? changeWhen({ time }) : saves.fail("when", t("routines.inline.error.time")))} />
        </ItemRow>
      )}
      {!event && runsByInterval && <OnlyBetween routine={routine} saves={saves} />}
      {event && routine.probe?.code && <RoutineScript routine={routine} code={routine.probe.code} saves={saves} />}
      {!event && !onlyOnce && <ChecksFirst routine={routine} saves={saves} />}
      <FoldRow data-routine-row="more" title={t("automations.more")} value={<MoreNames routine={routine} once={onlyOnce} />}>
        <More bot={bot} routine={routine} saves={saves} when={when} />
        <ItemRow data-routine-row="address" title={t("routines.address.term")} hint={t("routines.address.hint")} error={actions.addressError}>
          <AddressButton actions={actions} disabled={bot.hidden && automation.addressId === undefined} offers={t(automation.addressId === undefined ? "routines.address.get" : "automations.address.copy")} onClick={() => void actions.copyRoutineAddress(automation)} />
        </ItemRow>
      </FoldRow>
    </Rows>
  );
}

export function AddressButton({ actions, offers, disabled = false, onClick }: { actions: ReturnType<typeof useAutomationActions>; offers: string; disabled?: boolean; onClick: () => void }) {
  const isCopied = actions.copied !== null;
  const copied = t("automations.address.copied");
  return (
    <Button size="row" icon={isCopied ? <Check /> : <Copy />} data-routine-action="address" disabled={disabled || Boolean(actions.busy)} onClick={onClick}>
      <SteadyLabel words={[offers, copied]}>{isCopied ? copied : offers}</SteadyLabel>
    </Button>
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
    <ItemRow data-routine-row="hours" title={t("routines.hours.between")} error={saves.errors.hours}>
      <Dropdown label={t(hours ? "routines.hours.start" : "routines.hours.between")} disabled={!schedule} value={hours?.start ?? ALL_DAY}
        options={[{ value: ALL_DAY, label: t("routines.hours.anyTime") }, ...times(starts, hours?.start)]}
        onValueChange={(start) => pick(start === ALL_DAY ? null : { start, end: hours?.end ?? (start < LATEST_START ? LATEST_START : "23:30") })} />
      {hours && (
        <>
          <span>{lowerFirst(t("routines.hours.to"))}</span>
          <Dropdown label={t("routines.hours.end")} value={hours.end}
            options={times(HALF_HOURS.filter((time) => time > hours.start), hours.end)} onValueChange={(end) => pick({ ...hours, end })} />
        </>
      )}
    </ItemRow>
  );
}

function useComputersIn(code: string): string[] {
  const devices = useDevices().value?.devices ?? [], botDevice = useOtherDevice();
  const { named, own } = computersInCode(code);
  const ownName = botDevice?.name ?? devices.find((device) => device.self)?.name;
  return [...new Set([...(own && ownName ? [ownName] : []), ...named.map((name) => devices.find(({ id }) => id === name)?.name ?? name)])];
}

function RoutineScript({ routine, code, saves }: { routine: Routine; code: string; saves: RowSaves }) {
  useAppListings();
  const computers = useComputersIn(code);
  return (
    <FoldRow data-routine-row="checks" title={t("routines.probe.first")} hint={routine.probe?.says} value={(
      <span className="inline-flex max-w-full items-center gap-2 align-top">
        {appsInCode(code).map((app) => {
          const logo = appLogo(app);
          return <ServiceTile key={app} size={18} card={{ label: appLabel(app), image: logo?.src, padded: logo?.padded }} />;
        })}
        <span className="truncate">{probeLine({ ...routine.probe, kind: "script", url: "", code }, computers)}</span>
      </span>
    )}>
      <div data-routine-script="" className="px-3.5 pb-2">
        <CodeBlock code={code} lang="js" />
        <Problem at="inline">{saves.errors.checks}</Problem>
        {!routine.probe?.event && <Button size="row" look="quiet" data-routine-action="remove-script" onClick={() => void saves.routine("checks", routine.id, { probe: null })} className="-ms-3">
          {t("routines.probe.removeScript")}
        </Button>}
      </div>
    </FoldRow>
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
    if (probe) save(next === "none" ? null : { kind: next, url: probe.url });
  };
  if (probe?.kind === "script") return <RoutineScript routine={routine} code={probe.code ?? ""} saves={saves} />;
  const looksAt = [
    ...(routine.checks ?? []).filter((check) => check !== "probe").map((check) => t(`routines.inline.check.${check}`)),
    ...(probe ? [probeLine(probe)] : []),
  ];
  return (
    <FoldRow data-routine-row="checks" title={t("routines.probe.first")} value={looksAt.join(", ") || t("routines.probe.nothing")}>
      <ItemRow data-routine-row="probe" title={t("routines.probe.kind")} hint={t("routines.probe.hint")} error={saves.errors.checks}>
        <Dropdown label={t("routines.probe.kind")} value={kind}
          options={[
            { value: "none", label: t("routines.probe.nothing") },
            ...PROBE_KINDS.map((one) => ({ value: one, label: t(`routines.probe.kind.${one}`) })),
          ]}
          onValueChange={pick} />
      </ItemRow>
      {kind !== "none" && (
        <ItemRow data-routine-row="probe-url" title={t("routines.address.term")}>
          <SavedField type="url" inputMode="url" aria-label={t("routines.probe.url")} placeholder="https://" value={probe?.url ?? ""}
            onSave={(url) => (url ? save({ kind, url }) : probe && save(null))} className="w-[min(320px,50cqw)]" />
        </ItemRow>
      )}
    </FoldRow>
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

function More({ bot, routine, saves, when }: { bot: Bot; routine: Routine; saves: RowSaves; when: WhenDraft }) {
  const cost = useRoutineCost(routine.id), cap = useWeeklyCap(routine.id), capUnknown = !cost.value && cost.failed;
  const [main, pickMain] = useOptimisticPick(routine.modelSelection, (next) => saves.routine("ai", routine.id, { modelSelection: next ?? null }));
  const [backups, pickBackups] = useOptimisticPick(routine.fallback, (next) => saves.routine("backup", routine.id, { fallback: next ?? null }));
  const saveWeekly = (text: string) => {
    const usd = text ? Number(text) : null;
    if (usd !== null && !(Number.isFinite(usd) && usd > 0)) return saves.fail("cap", t("usage.cap.invalid"));
    saves.fail("cap", undefined);
    void cap.save(usd);
  };
  return (
    <>
      {ownsModels(routine) && (
        <>
          <ItemRow data-routine-row="ai" title={t("routines.inline.ai")} error={saves.errors.ai}><MainAiPill bot={bot} value={main} onChange={pickMain} /></ItemRow>
          <ItemRow data-routine-row="backup" title={t("model.backup.row")} error={saves.errors.backup}><BackupPill bot={bot} main={main} value={backups} onChange={pickBackups} /></ItemRow>
        </>
      )}
      <ItemRow data-routine-row="cap" title={t("usage.cap.label")} hint={t("usage.cap.routineHint")} error={capUnknown ? t("common.loadFailed") : saves.errors.cap ?? cap.error}>
        <span aria-hidden="true" className={cn(capUnknown && "invisible")}>$</span>
        {capUnknown ? <Button size="row" onClick={() => void cost.askAgain()}>{t("usage.graph.retry")}</Button> : (
          <SavedField inputMode="decimal" aria-label={t("usage.cap.label")} disabled={!cost.value} placeholder={cost.value ? t("usage.cap.none") : undefined}
            value={cost.value?.capUsd ? String(cost.value.capUsd) : ""} onSave={saveWeekly} className="w-20" />
        )}
      </ItemRow>
      {mayStartLate(routine, when.preset === "once") && (
        <ItemRow data-routine-row="late" title={t("routines.catchUp.label")} hint={t("routines.catchUp.hint")} error={saves.errors.late}>
          <SavedField type="number" inputMode="numeric" min={0} step={1} aria-label={t("routines.catchUp.label")} placeholder={t("routines.catchUp.placeholder")}
            value={routine.catchUpMinutes === undefined ? "" : String(routine.catchUpMinutes)}
            onSave={(minutes) => void saves.routine("late", routine.id, { catchUpMinutes: minutes ? Number(minutes) : null })} className="w-20" />
        </ItemRow>
      )}
      {phoneApp() && (
        <ItemRow data-routine-row="name" title={t("routines.inline.name")} error={saves.errors.name}>
          <SavedField aria-label={t("routines.inline.name")} value={routine.name} maxLength={80} onSave={(name) => { if (name) void saves.routine("name", routine.id, { name }); }} className="w-[min(320px,50cqw)]" />
        </ItemRow>
      )}
      {routine.runOn === "cloud" && <ItemRow data-routine-row="runs-on" title={t("routines.inline.runsOn")}>{t("routines.runsOn.cloudDesktop")}</ItemRow>}
      {routine.access === "read-and-draft" && <ItemRow data-routine-row="access" title={t("routines.inline.uses")}>{t("automations.readsAndDrafts")}</ItemRow>}
      {routine.attachments?.length ? <ItemRow data-routine-row="files" title={t("routines.inline.files")}><span className="min-w-0 wrap-anywhere text-end">{routine.attachments.map((file) => file.name).join(", ")}</span></ItemRow> : null}
    </>
  );
}
