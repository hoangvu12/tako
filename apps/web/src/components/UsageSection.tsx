import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "../icons";
import { cn } from "@/lib/cn";
import { isAsking, readPath, useDeviceParts } from "@/lib/device-parts";
import { useHeldList, useKeptOrder } from "@/lib/kept-rows";
import { activeLocale, documentLanguage, t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { formatTokens, hasFiniteCost, headlineTokens } from "@/lib/usage";
import { formatCost, formatDuration, tracesPath, traceRootTitle, USAGE_PERIODS, usageExportHref, usagePeriodRange, type UsagePeriod } from "@/lib/usage-trace";
import { api } from "@/state/api";
import { useStore } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { TraceList, TraceRootSummary } from "../../../../packages/shared/usage-trace";
import { BotAvatar } from "./Avatar";
import type { DeviceName, MissingDevices } from "../../../../packages/shared/device-link";
import { MissingDevicesRow } from "./MissingDevicesLine";
import { DevicesHeard } from "./DevicesHeard";
import { HeldPlaces } from "./HeldPlaces";
import { DeviceSplit, devicesInSplit } from "./usage/DeviceSplit";
import { SettingsSelect } from "./SettingsSelect";
import { Card as RowsCard, ItemRow, NavRow, NoteRow, RowText, rowCls } from "./ListRows";
import { TraceView } from "./usage/TraceView";
import { LiveBadge, modelName, totalsStats } from "./usage/TraceWaterfall";
import { friendlyError } from "@/lib/plain-error";
import { LoadFailedRow } from "./usage/LoadFailedRow";
import { EmptyNote } from "./ui/TakoPicture";

export type UsageGroupBy = "bot" | "model" | "day" | "engine" | "routine";
const OTHER_GROUPINGS: readonly UsageGroupBy[] = ["model", "day", "engine", "routine"];

export interface UsageGroup {
  key: string;
  label: string;
  turns: number;
  input: number;
  output: number;
  cachedInput: number;
  costUsd: number | null;
}

interface UsageSummary extends MissingDevices {
  groupBy: UsageGroupBy;
  groups: UsageGroup[];
  total: UsageGroup;
  devices?: Array<DeviceName & { total: UsageGroup }>;
}

const GROUP_LABEL_KEYS: Record<UsageGroupBy, LocaleKey> = {
  bot: "usage.history.byBot",
  model: "usage.history.byModel",
  day: "usage.history.byDay",
  engine: "usage.history.byEngine",
  routine: "usage.history.byRoutine",
};

const PERIOD_LABEL_KEYS: Record<UsagePeriod, LocaleKey> = {
  today: "usage.page.today",
  week: "usage.page.week",
  month: "usage.history.thisMonth",
  lastMonth: "usage.history.lastMonth",
  days30: "usage.history.last30Days",
};

const LIVE_REFRESH_MS = 2_000;

export function usageGroupLabel(groupBy: UsageGroupBy, group: Pick<UsageGroup, "key" | "label">): string {
  return groupBy === "routine" && group.key === "manual" ? t("usage.history.notRoutine") : group.label;
}

function useUsageGroups(range: { from: string; to: string }, groupBy: UsageGroupBy, version: number) {
  return useDeviceParts<UsageSummary>(`/api/usage?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}&groupBy=${groupBy}`, version);
}

function usageAmount(group: UsageGroup): string {
  const tokens = formatTokens(headlineTokens(group));
  return hasFiniteCost(group.costUsd) && group.costUsd > 0 ? `${tokens} · ${formatCost(group.costUsd)}` : tokens;
}

function topGroups(groups: readonly UsageGroup[]): UsageGroup[] {
  const top = [...groups].sort((a, b) => headlineTokens(b) - headlineTokens(a)).slice(0, 6);
  return top.some((group) => headlineTokens(group) > 0) ? top : [];
}

export function GroupBars({ groupBy, groups }: { groupBy: UsageGroupBy; groups: readonly UsageGroup[] }) {
  const { state } = useStore();
  const top = useKeptOrder(topGroups(groups), (group) => group.key);
  const max = Math.max(...top.map(headlineTokens));
  return (
    <ul className="contents">
      {top.map((group) => {
        const bot = groupBy === "bot" ? state.bots.find((item) => `bot:${item.id}` === group.key) : undefined;
        return (
          <li key={group.key} className={cn(rowCls, "grid grid-cols-[minmax(0,9rem)_1fr_auto] text-[13px] leading-[18px]")} title={t("usage.page.turns", { count: String(group.turns) })}>
            <span className="flex min-w-0 items-center gap-2 text-ink">
              {bot && <BotAvatar bot={bot} state="idle" size={18} animated={false} />}
              <span className="truncate">{groupBy === "model" ? modelName(group.label, state.instances) : usageGroupLabel(groupBy, group)}</span>
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-ink/[0.06]">
              <span className="block h-full rounded-full bg-ink/40" style={{ width: `${Math.max(2, (headlineTokens(group) / max) * 100)}%` }} />
            </span>
            <span className="min-w-[4.5rem] text-end tabular-nums text-ink-secondary">
              {usageAmount(group)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function GroupRows({ period, range, groupBy, version, split }: { period: UsagePeriod; range: { from: string; to: string }; groupBy: UsageGroupBy; version: number; split: boolean }) {
  const { value: usage, failed, retry } = useUsageGroups(range, groupBy, version);
  const asking = isAsking(usage);
  const { shows, places } = useHeldList(`tako-usage-rows-${groupBy}-${period}`, {
    known: usage !== null, asking, rows: usage ? topGroups(usage.groups).length : 0, fixedRows: usage && split ? devicesInSplit(usage.devices, usage) : 0,
  });
  if (failed) return <LoadFailedRow text={t("common.loadFailed")} onRetry={retry} />;
  if (shows === "list") {
    return (
      <>
        {usage && split && <ul className="contents"><DeviceSplit total={usageAmount(usage.total)} devices={usage.devices?.map((device) => ({ ...device, amount: usageAmount(device.total) }))} heard={usage} /></ul>}
        {usage && <GroupBars groupBy={groupBy} groups={usage.groups} />}
        <ul className="contents"><HeldPlaces count={places} coming={!usage || asking} /></ul>
      </>
    );
  }
  if (!usage || shows === "checking") return <NoteRow>{t("common.checking")}</NoteRow>;
  if (usage.missingDevices?.length) return <MissingDevicesRow devices={usage.missingDevices} />;
  return <EmptyNote tako={groupBy === "bot" ? { look: "suit" } : undefined} title={t("empty.where.title")} className="py-6">{t("empty.where.hint")}</EmptyNote>;
}

function WhereItWent({ period, range, version }: { period: UsagePeriod; range: { from: string; to: string }; version: number }) {
  const [other, setOther] = useState<UsageGroupBy>("model");
  const rowsOf = (groupBy: UsageGroupBy, split = false) => <GroupRows key={`${groupBy} ${range.from} ${range.to}`} period={period} range={range} groupBy={groupBy} version={version} split={split} />;
  return (
    <>
      <RowsCard label={t("usage.page.where")}>
        {rowsOf("bot", true)}
      </RowsCard>
      <RowsCard label={t(GROUP_LABEL_KEYS[other])} action={(
        <div role="tablist" aria-label={t("usage.history.groupBy")} className="flex flex-wrap justify-end gap-0.5">
          {OTHER_GROUPINGS.map((option) => (
            <button key={option} type="button" role="tab" aria-selected={other === option} onClick={() => setOther(option)}
              className="cursor-pointer rounded-md px-1.5 py-px text-[12px] leading-4 text-ink-secondary hover:text-ink aria-selected:bg-ink/[0.06] aria-selected:text-ink focus-visible:outline-2 focus-visible:outline-focus">
              {t(GROUP_LABEL_KEYS[option])}
            </button>
          ))}
        </div>
      )}>
        {rowsOf(other)}
      </RowsCard>
    </>
  );
}

function startedLabel(at: number): string {
  return new Date(at).toLocaleString(documentLanguage(activeLocale()), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function RunRow({ root, onOpen }: { root: TraceRootSummary; onOpen: () => void }) {
  const { state } = useStore();
  const title = traceRootTitle(root);
  const lead = root.bots[0];
  const bot = state.bots.find((item) => item.id === lead?.id);
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(rowCls, "grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] text-start hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")} data-testid="usage-run">
        <span className="flex min-w-0 items-center gap-2">
          {lead && (bot ? <BotAvatar bot={bot} state="idle" size={18} animated={false} />
            : <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-raised text-[10px] font-semibold text-ink-secondary">{lead.name.slice(0, 1).toUpperCase()}</span>)}
          <span className="min-w-0">
            <span data-row-title="" className="block truncate text-[13px] leading-[18px] text-ink">{title}</span>
            <span data-row-hint="" className="block truncate text-[12px] leading-4 text-ink-secondary">{startedLabel(root.startedAt)} · {root.bots.map((entry) => entry.name).join(", ")}</span>
          </span>
        </span>
        <span className="flex items-center gap-3 text-[13px] leading-[18px] tabular-nums text-ink-secondary">
          {root.running && <LiveBadge />}
          {root.errors > 0 && <span className="rounded-md bg-danger/12 px-1.5 py-0.5 text-[12px] font-medium text-danger">{t("trace.groupErrors", { count: String(root.errors) })}</span>}
          {root.timed ? <span className="hidden min-w-[3.5rem] text-right sm:inline">{formatDuration(root.durationMs)}</span>
            : <span className="hidden rounded bg-raised px-1.5 text-[11px] sm:inline">{t("trace.notTimed")}</span>}
          <span className="min-w-[3.5rem] text-end text-ink-secondary">{formatCost(root.costUsd)}</span>
          <ChevronRight size={14} className="-me-0.5 text-ink-tertiary" />
        </span>
      </button>
    </li>
  );
}

/** The Usage page: a period's totals, where the money went, and every run as a trace. */
export function UsageSection() {
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const range = useMemo(() => usagePeriodRange(period), [period]);
  const [version, setVersion] = useState(0);
  const { value: first, failed, retry } = useDeviceParts<TraceList>(tracesPath(range, 0), version);
  const [longer, setLonger] = useState<{ startsWith: TraceList; list: TraceList } | null>(null);
  const [moreError, setMoreError] = useState<{ range: typeof range; text: string } | null>(null);
  const [open, setOpen] = useState<{ id: string; at: number } | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const list = longer?.startsWith === first ? longer.list : first;

  useEffect(() => listenLiveFrames({
    onFrame: (frame) => {
      if (frame.kind !== "runtime" || pending.current) return;
      const type = (frame.event as { type?: string } | undefined)?.type;
      if (type !== "turn.started" && type !== "turn.completed") return;
      pending.current = setTimeout(() => { pending.current = null; setVersion((value) => value + 1); }, LIVE_REFRESH_MS);
    },
    onMissedFrames: () => setVersion((value) => value + 1),
  }), []);
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current); }, []);

  const more = () => {
    if (!first || !list?.next) return;
    setMoreError(null);
    void api<TraceList>(readPath(tracesPath(range, list.next), "now"))
      .then((page) => setLonger({ startsWith: first, list: { ...page, roots: [...list.roots, ...page.roots] } }))
      .catch((cause) => setMoreError({ range, text: friendlyError(cause) }));
  };
  const runsUnknown = list?.notAskedYet?.some(({ partFrom }) => partFrom === undefined);
  const untimed = list?.roots.some((root) => !root.timed);

  return (
    <div className="flex flex-col gap-5" data-testid="usage-page">
      <RowsCard>
        <div className={cn(rowCls, "flex-wrap")}>
          <RowText title={t("usage.history.period")} />
          <SettingsSelect data-settings-select="usage-period" value={period} onChange={(event) => { setPeriod(event.target.value as UsagePeriod); setOpen(null); }} aria-label={t("usage.history.period")}>
            {USAGE_PERIODS.map((option) => <option key={option} value={option}>{t(PERIOD_LABEL_KEYS[option])}</option>)}
          </SettingsSelect>
          <a href={usageExportHref(range)} download className="ui-button">{t("usage.history.export")}</a>
        </div>
        {failed && list && <NoteRow tone="danger">{t("common.loadFailed")}</NoteRow>}
      </RowsCard>
      {open ? (
        <TraceView id={open.id} at={open.at} actions={(
          <button type="button" onClick={() => setOpen(null)} className="ui-button">{t("trace.back")}</button>
        )} />
      ) : (
        <>
          <section data-testid="usage-totals" className="contents">
            <RowsCard label={t("settings.s2.usage.totals")} action={<DevicesHeard of={list} />}>
              {list ? totalsStats(list.totals, t("trace.stat.time")).map((item) => (
                <div key={item.label} title={item.hint} className="contents">
                  <ItemRow title={item.label} value={<span className={cn("tabular-nums", "tone" in item && item.tone === "danger" && "text-danger")}>{item.value}</span>} />
                </div>
              )) : failed ? <LoadFailedRow text={t("common.loadFailed")} onRetry={retry} /> : <NoteRow>{t("common.checking")}</NoteRow>}
            </RowsCard>
          </section>
          <WhereItWent period={period} range={range} version={version} />
          {list && <section aria-label={t("usage.page.runs")} className="contents">
            <RowsCard label={t("usage.page.runs")} footnote={untimed ? t("usage.page.untimedNote") : undefined}>
              {runsUnknown ? <NoteRow>{t("common.checking")}</NoteRow>
                : !list.roots.length ? list.missingDevices?.length ? <MissingDevicesRow devices={list.missingDevices} /> : <EmptyNote title={t("empty.runs.title")} className="py-6">{t("empty.runs.hint")}</EmptyNote>
                : (
                  <ul className="contents">
                    {list.roots.map((root) => <RunRow key={root.id} root={root} onOpen={() => setOpen({ id: root.id, at: root.startedAt })} />)}
                  </ul>
                )}
              {!isAsking(list) && list.next !== undefined && <NavRow drill={false} title={t("usage.page.more")} onClick={more} />}
              {moreError?.range === range && <NoteRow tone="danger">{moreError.text}</NoteRow>}
            </RowsCard>
          </section>}
        </>
      )}
    </div>
  );
}
