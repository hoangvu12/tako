import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { isAsking } from "@/lib/device-parts";
import { useHeldList, useKeptOrder } from "@/lib/kept-rows";
import { activeLocale, documentLanguage, t } from "@/lib/i18n";
import { formatTokens, hasFiniteCost, headlineTokens } from "@/lib/usage";
import { formatCost, formatDuration, traceRootTitle, USAGE_PERIODS, usageExportHref, usagePeriodRange, type UsagePeriod } from "@/lib/usage-trace";
import { useRuns, useUsageBy, type UsageGroup, type UsageGroupBy, type UsageRange } from "@/state/server-data/usage";
import { useStore } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { TraceList, TraceRootSummary } from "../../../../../../packages/shared/usage-trace";
import { BotAvatar } from "@/components/atoms/Avatar";
import { NotRefreshed } from "@/components/molecules/NotRefreshed";
import { MissingDevicesRow } from "@/components/molecules/MissingDevicesLine";
import { DevicesHeard } from "@/components/organisms/computers/DevicesHeard";
import { HeldPlaces } from "@/components/molecules/HeldPlaces";
import { DeviceSplit, likelyRowsInSplit, rowsInSplit } from "./DeviceSplit";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { Card as RowsCard, ItemRow, NavRow, NoteRow, RowText, rowCls } from "@/components/molecules/ListRows";
import { TraceView } from "./TraceView";
import { modelName } from "@/lib/model-label";
import { LiveBadge, totalsComing, totalsStats } from "./TraceWaterfall";
import { friendlyError } from "@/lib/plain-error";
import { botsAskedSince } from "@/lib/spend";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";
import { EmptyNote } from "@/components/molecules/TakoPicture";

const OTHER_GROUPINGS: readonly UsageGroupBy[] = ["model", "day", "engine", "routine"];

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

export function usageGroupLabel(groupBy: UsageGroupBy, group: Pick<UsageGroup, "key" | "label">): string {
  return groupBy === "routine" && group.key === "manual" ? t("usage.history.notRoutine") : group.label;
}

function usageAmount(group: UsageGroup): string {
  const tokens = formatTokens(headlineTokens(group));
  return hasFiniteCost(group.costUsd) && group.costUsd > 0 ? `${tokens} · ${formatCost(group.costUsd)}` : tokens;
}

const GROUPS_SHOWN = 6;

function topGroups(groups: readonly UsageGroup[]): UsageGroup[] {
  const top = [...groups].sort((a, b) => headlineTokens(b) - headlineTokens(a)).slice(0, GROUPS_SHOWN);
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
              <span className="truncate">{bot?.name ?? (groupBy === "model" ? modelName(group.label, state.instances) : usageGroupLabel(groupBy, group))}</span>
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

function GroupsCard({ period, range, groupBy, label, tabs, split = false }: { period: UsagePeriod; range: UsageRange; groupBy: UsageGroupBy; label: string; tabs?: ReactNode; split?: boolean }) {
  const answer = useUsageBy(range, groupBy);
  return <RowsCard label={label} action={<><NotRefreshed of={answer} />{tabs}</>}><GroupRows key={`${groupBy} ${range.from} ${range.to}`} period={period} range={range} groupBy={groupBy} answer={answer} split={split} /></RowsCard>;
}

function GroupRows({ period, range, groupBy, answer: { value: usage, failed, askAgain }, split }: { period: UsagePeriod; range: UsageRange; groupBy: UsageGroupBy; answer: ReturnType<typeof useUsageBy>; split: boolean }) {
  const { state } = useStore();
  const asking = isAsking(usage);
  const { shows, places } = useHeldList(`tako-usage-rows-${groupBy}-${period}`, {
    known: usage !== null, asking, rows: usage ? topGroups(usage.groups).length : 0, fixedRows: usage && split ? rowsInSplit(usage.devices, usage) : 0,
    firstGuess: (split ? likelyRowsInSplit(state.bots) : 0) + Math.min(groupBy === "bot" ? GROUPS_SHOWN : 1, botsAskedSince(state.bots, Date.parse(`${range.from}T00:00`))),
  });
  if (!usage && failed) return <LoadFailedRow text={t("common.loadFailed")} onRetry={() => void askAgain()} />;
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

function WhereItWent({ period, range }: { period: UsagePeriod; range: UsageRange }) {
  const [other, setOther] = useState<UsageGroupBy>("model");
  return (
    <>
      <GroupsCard period={period} range={range} groupBy="bot" label={t("usage.page.where")} split />
      <GroupsCard period={period} range={range} groupBy={other} label={t(GROUP_LABEL_KEYS[other])} tabs={(
        <div role="tablist" aria-label={t("usage.history.groupBy")} className="flex flex-wrap justify-end gap-0.5">
          {OTHER_GROUPINGS.map((option) => (
            <button key={option} type="button" role="tab" aria-selected={other === option} onClick={() => setOther(option)}
              className="cursor-pointer rounded-md px-1.5 py-px text-[12px] leading-4 text-ink-secondary hover:text-ink aria-selected:bg-ink/[0.06] aria-selected:text-ink focus-visible:outline-2 focus-visible:outline-focus">
              {t(GROUP_LABEL_KEYS[option])}
            </button>
          ))}
        </div>
      )} />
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

interface Runs { range: UsageRange; pages: number; onMore: () => void; onOpen: (run: TraceRootSummary) => void }

function LaterRuns({ offset, ...runs }: Runs & { offset: number }) {
  const later = useRuns(runs.range, offset);
  return (
    <>
      {later.value && <RunRows list={later.value} {...runs} />}
      {later.whyFailed ? <LoadFailedRow text={friendlyError(later.whyFailed)} onRetry={() => void later.askAgain()} /> : !later.value && <NoteRow>{t("common.checking")}</NoteRow>}
    </>
  );
}

function RunRows({ list, pages, ...runs }: Runs & { list: TraceList }) {
  return (
    <>
      <ul className="contents">
        {list.roots.map((root) => <RunRow key={root.id} root={root} onOpen={() => runs.onOpen(root)} />)}
      </ul>
      {list.next !== undefined && (pages > 1 ? <LaterRuns offset={list.next} pages={pages - 1} {...runs} />
        : !isAsking(list) && <NavRow drill={false} title={t("usage.page.more")} onClick={runs.onMore} />)}
    </>
  );
}

export function UsageSection() {
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const range = useMemo(() => usagePeriodRange(period), [period]);
  const runs = useRuns(range, 0), list = runs.value;
  const [open, setOpen] = useState<{ id: string; at: number } | null>(null);
  const [longer, setLonger] = useState({ range, pages: 1 });
  const pages = longer.range === range ? longer.pages : 1;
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
      </RowsCard>
      {open ? (
        <TraceView id={open.id} at={open.at} actions={(
          <button type="button" onClick={() => setOpen(null)} className="ui-button">{t("trace.back")}</button>
        )} />
      ) : (
        <>
          <section data-testid="usage-totals" className="contents">
            <RowsCard label={t("settings.s2.usage.totals")} action={<><DevicesHeard of={list} /><NotRefreshed of={runs} /></>}>
              {!list && runs.failed ? <LoadFailedRow text={t("common.loadFailed")} onRetry={() => void runs.askAgain()} />
                : (list ? totalsStats(list.totals, t("trace.stat.time")) : totalsComing(t("trace.stat.time"))).map((item) => (
                  <div key={item.label} title={item.hint} className="contents">
                    <ItemRow title={item.label} value={list && <span className={cn("tabular-nums", item.tone === "danger" && "text-danger")}>{item.value}</span>} />
                  </div>
                ))}
            </RowsCard>
          </section>
          <WhereItWent period={period} range={range} />
          {(list || !runs.failed) && <section aria-label={t("usage.page.runs")} aria-busy={!list} className="contents">
            <RowsCard label={t("usage.page.runs")} footnote={untimed ? t("usage.page.untimedNote") : undefined}>
              {!list || runsUnknown ? <NoteRow>{t("common.checking")}</NoteRow>
                : list.roots.length === 0 ? list.missingDevices?.length ? <MissingDevicesRow devices={list.missingDevices} /> : <EmptyNote title={t("empty.runs.title")} className="py-6">{t("empty.runs.hint")}</EmptyNote>
                : <RunRows list={list} pages={pages} range={range} onMore={() => setLonger({ range, pages: pages + 1 })} onOpen={({ id, startedAt }) => setOpen({ id, at: startedAt })} />}
            </RowsCard>
          </section>}
        </>
      )}
    </div>
  );
}
