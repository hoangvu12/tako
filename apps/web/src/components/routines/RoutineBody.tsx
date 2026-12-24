import { useEffect, useState, type ReactNode } from "react";

import { AUTOMATION_FIX_LABEL, automationStatus, lastWhen, nextWhen, runLine, runUnderway, type Automation, type AutomationFix } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { isRoutineProblemRun, type RoutineRun } from "@/lib/routines";
import { fetchForecast, forecastWarning, lessOften, pauseLine, useLoadedState } from "@/lib/spend";
import { formatTokens } from "@/lib/usage";
import { formatCost } from "@/lib/usage-trace";
import { recentDeliveries } from "@/lib/webhooks";
import { useStore, type Bot } from "@/state/store";
import type { UsagePeriod } from "../../../../../packages/shared/spend";
import { AlertTriangle, Copy, FlaskConical, Trash2 } from "../../icons";
import { useAutomationActions } from "../automations/actions";
import { rowCls } from "../bot-panel/rows";
import type { SidebarMenuItem } from "../SidebarPopoverMenu";
import { RoutineSettings } from "./RoutineSettings";
import { WebhookSettings } from "./WebhookSettings";
import { pillCls, primaryPillCls, Surface } from "./RoutineRows";
import type { RoutineDraft } from "./routine-drafts";
import { useRowSaves, type ShownRoutine } from "./routine-saves";

type Actions = ReturnType<typeof useAutomationActions>;
const RECENT_RUNS = 4;

export function whenNext(automation: Automation): string {
  const { state } = automationStatus(automation);
  if (state === "done") return t("automations.status.done");
  if (!automation.enabled) return t("automations.status.paused");
  if (automation.runs.some((run) => run.status === "running")) return t("automations.runningNow");
  if (automation.kind === "webhook") return t("automations.newBox.whenApp");
  if (automation.nextRunAt !== null) return t("automations.next", { when: nextWhen(automation.nextRunAt) });
  return t(automation.schedule?.type === "limit_reset" ? "automations.limit.timeUnknown" : "routines.noNextRun");
}

export const mayRunNow = (automation: Automation, actions: Actions): boolean => !actions.busy && !(automation.kind === "schedule" && runUnderway(automation));

/** What went wrong with a button of the page itself; the address says it in its own row. */
export const pageError = ({ error, errorFor }: Actions): string | undefined => (error && !errorFor?.startsWith("copy:") ? error : undefined);

export function routineMenu({ automation, routine }: ShownRoutine, actions: Actions, onCopy: (id: string) => void, onDelete: () => void): SidebarMenuItem[] {
  const disabled = Boolean(actions.busy);
  return [
    ...(routine ? [
      { key: "test", label: t("automations.test"), title: t("automations.testHint"), icon: <FlaskConical size={14} aria-hidden="true" />, disabled, onSelect: () => void actions.test(automation) },
      { key: "duplicate", label: t("automations.duplicate"), icon: <Copy size={14} aria-hidden="true" />, disabled, onSelect: () => void actions.duplicate(routine).then((copy) => { if (copy) onCopy(copy.id); }) },
    ] : []),
    { key: "delete", label: t("common.delete"), icon: <Trash2 size={14} aria-hidden="true" />, separatorBefore: Boolean(routine), disabled, onSelect: onDelete },
  ];
}

export function RoutineBody({ bot, shown, draft, actions, onMoved, onOpenRun }: {
  bot: Bot;
  shown: ShownRoutine;
  draft: RoutineDraft;
  actions: Actions;
  onMoved: (botId: string) => void;
  onOpenRun?: () => void;
}) {
  const { dispatch } = useStore();
  const { automation, routine, webhook } = shown;
  const saves = useRowSaves();
  const [reloads, setReloads] = useState(0);
  const { value, failed } = useLoadedState(() => (routine ? fetchForecast(routine.id) : Promise.resolve(null)), `${routine?.id}:${routine?.updatedAt}:${reloads}:${automation.runs[0]?.status}`);
  const forecast = { value, failed, reload: () => setReloads((count) => count + 1) };

  useEffect(() => {
    for (const run of automation.runs) if (isRoutineProblemRun(run) && !run.seenAt) dispatch({ type: "markRoutineRunSeen", runId: run.id });
  }, [automation.runs, dispatch]);

  const openRun = (run: RoutineRun | undefined) => {
    onOpenRun?.();
    actions.openRun(automation, run);
  };
  const saveWords = async () => {
    const name = draft.name.trim() || automation.name, prompt = draft.prompt.trim();
    if (!prompt) return saves.fail("words", t("routines.inline.error.what"));
    const words = { name, prompt };
    if (await (routine ? saves.routine("words", routine.id, words) : saves.webhook("words", automation.id, words))) draft.drop();
  };
  const slower = routine && value?.warnings.some((warning) => warning === "frequent" || warning === "spike") ? lessOften(routine.schedule) : null;
  return (
    <>
      <Attention shown={shown} warning={value && forecastWarning(value)} openRun={openRun} actions={actions}
        slower={slower && <button type="button" data-routine-action="less-often" onClick={() => void saves.routine("slower", automation.id, { schedule: slower })} className={pillCls}>{t("routines.lessOften")}</button>}
        slowerError={saves.errors.slower} />
      <Words draft={draft} error={saves.errors.words} onSave={saveWords} onCancel={() => { saves.fail("words", undefined); draft.drop(); }} />
      {routine && <RoutineSettings bot={bot} shown={{ automation, routine }} saves={saves} actions={actions} forecast={forecast} />}
      {webhook && <WebhookSettings bot={bot} webhook={webhook} saves={saves} actions={actions} onMoved={onMoved} />}
      <Runs runs={automation.runs} usage={value?.usage} costs={value?.runCosts} onOpen={openRun} />
      {webhook && <Deliveries webhookId={webhook.id} />}
    </>
  );
}

function Attention({ shown: { automation, routine }, warning, slower, slowerError, openRun, actions }: {
  shown: ShownRoutine;
  warning: string | null;
  slower: ReactNode;
  slowerError?: string;
  openRun: (run: RoutineRun | undefined) => void;
  actions: Actions;
}) {
  const { dispatch } = useStore();
  const status = automationStatus(automation);
  const fixes: Partial<Record<AutomationFix, () => void>> = {
    usage: () => dispatch({ type: "toggleAppSettings", open: true, section: "usage" }),
    reconnect: () => dispatch({ type: "togglePlugins", open: true, surface: "apps" }),
    answer: () => actions.answerRun(automation),
    "sign-in": () => openRun(automation.runs.find((run) => run.status !== "queued")),
  };
  const fix = status.fix && fixes[status.fix];
  const notes: Array<{ text?: string | null; action?: ReactNode }> = [
    { text: status.reason, action: fix && <button type="button" data-routine-action="fix" onClick={fix} className={primaryPillCls}>{t(AUTOMATION_FIX_LABEL[status.fix!])}</button> },
    { text: routine?.warning },
    { text: routine && !routine.enabled && routine.pausedFor ? pauseLine(routine.pausedFor) : null },
    { text: warning, action: slower },
    { text: slowerError },
  ].filter(({ text }) => text);
  if (!notes.length) return null;
  return (
    <Surface data-routine-card="attention" className="bg-warning/10 [--row-gap:12px]">
      {notes.map(({ text, action }) => (
        <div key={text} role="status" className={cn(rowCls, "in-[.dusk-mobile]:bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-menu))]!")}>
          <AlertTriangle size={18} aria-hidden="true" className="shrink-0 text-warning" />
          <span className="min-w-0 flex-1 text-pretty wrap-anywhere text-[13px] font-medium leading-[18px] text-ink in-[.dusk-mobile]:text-[15px]">{text}</span>
          {action}
        </div>
      ))}
    </Surface>
  );
}

function Words({ draft, error, onSave, onCancel }: { draft: RoutineDraft; error?: string; onSave: () => Promise<void>; onCancel: () => void }) {
  const [saving, setSaving] = useState(false);
  const save = () => {
    if (saving) return;
    setSaving(true);
    void onSave().finally(() => setSaving(false));
  };
  return (
    <Surface data-routine-card="words" className={cn("py-0 focus-within:inset-ring focus-within:inset-ring-ink/25", draft.isChanged && "inset-ring inset-ring-ink/25")}>
      <div className="content-center px-3.5 py-3">
        <textarea
          rows={1}
          aria-label={t("routines.inline.what")}
          placeholder={t("routines.inline.whatPlaceholder")}
          value={draft.prompt}
          onChange={(event) => draft.change({ prompt: event.target.value })}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && draft.isChanged) save(); }}
          className="m-0 block w-full resize-none border-0 bg-transparent p-0 text-[14px] leading-[21px] text-ink outline-none [field-sizing:content] placeholder:text-ink/40 in-[.dusk-mobile]:text-[16px] in-[.dusk-mobile]:leading-[22px]"
        />
        {draft.isChanged && (
          <div className="mt-2.5 flex items-center justify-end gap-2">
            {error && <p role="alert" className="m-0 min-w-0 flex-1 text-[12px] leading-4 text-danger">{error}</p>}
            <button type="button" onClick={onCancel} disabled={saving} className={pillCls}>{t("common.cancel")}</button>
            <button type="button" data-routine-action="save" onClick={save} disabled={saving} className={primaryPillCls}>{t("common.save")}</button>
          </div>
        )}
      </div>
    </Surface>
  );
}

const spent = ({ usd, tokens }: UsagePeriod) => (usd > 0 ? formatCost(usd) : tokens > 0 ? t("routines.usage.tokens", { count: formatTokens(tokens) }) : null);

function Heading({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 flex justify-between gap-3 px-3.5 text-[12px] leading-4 text-ink-tertiary in-[.dusk-mobile]:px-4 in-[.dusk-mobile]:text-[14px] in-[.dusk-mobile]:leading-5">
      <h3 className="m-0 text-[length:inherit] font-normal leading-[inherit]">{children}</h3>
      <span className="tabular-nums">{end}</span>
    </div>
  );
}

const quietRowCls = cn(rowCls, "text-[13px] leading-[18px] text-ink-secondary in-[.dusk-mobile]:text-[15px]");

function Runs({ runs, usage, costs, onOpen }: { runs: readonly RoutineRun[]; usage?: { week: UsagePeriod; month: UsagePeriod }; costs?: Record<string, number>; onOpen: (run: RoutineRun) => void }) {
  const [all, setAll] = useState(false);
  const started = runs.filter((run) => run.status !== "queued" || Boolean(run.attention?.trim()));
  const week = usage && spent(usage.week), month = usage && spent(usage.month);
  return (
    <section data-routine-runs="">
      <Heading end={<>{week && <span data-routine-usage="">{t("routines.usage.inWeek", { amount: week })}</span>}{month && <span className="@max-[420px]:hidden">{week && " · "}{t("routines.usage.inMonth", { amount: month })}</span>}</>}>
        {t("automations.panel.recent")}
      </Heading>
      <Surface className="mt-0 [--row-min:40px]">
        {started.length === 0 && <div className={quietRowCls}>{t("automations.panel.noRuns")}</div>}
        {(all ? started : started.slice(0, RECENT_RUNS)).map((run) => <Run key={run.id} run={run} cost={costs?.[run.id]} onOpen={() => onOpen(run)} />)}
        {!all && started.length > RECENT_RUNS && <button type="button" data-routine-action="all-runs" onClick={() => setAll(true)} className={cn(quietRowCls, "cursor-pointer text-start hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>{t("routines.runs.all")}</button>}
      </Surface>
    </section>
  );
}

const lineCls = cn(
  rowCls,
  "grid w-full grid-cols-[minmax(0,1fr)_auto_44px] gap-x-4 text-start text-[13px] leading-[18px] text-ink @max-[420px]:grid-cols-[minmax(0,1fr)_auto] @max-[420px]:gap-y-0",
  "in-[.dusk-mobile]:text-[16px] in-[.dusk-mobile]:leading-[22px]",
);
const whenCls = "tabular-nums text-ink-tertiary @max-[420px]:col-start-1 @max-[420px]:row-start-2 @max-[420px]:text-[12px] @max-[420px]:leading-4 in-[.dusk-mobile]:text-[14px]! in-[.dusk-mobile]:leading-5!";

function Run({ run, cost, onOpen }: { run: RoutineRun; cost?: number; onOpen: () => void }) {
  const { when, mark, text, detail } = runLine(run);
  return (
    <button type="button" data-routine-run={run.id} disabled={!run.threadId} onClick={onOpen} title={detail}
      className={cn(lineCls, "enabled:cursor-pointer enabled:hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus")}>
      <span className="flex min-w-0 items-center gap-2">
        {mark === "✗" && <span className="sr-only">{t("routines.strip.failed")}</span>}
        <span className={cn("min-w-0 truncate", mark === "✗" ? "text-danger" : mark === "!" && "text-warning")}>{text}</span>
        {run.dryRun && <span className="shrink-0 rounded bg-ink/6 px-1 text-[11px] leading-4 text-ink-secondary">{t("automations.run.test")}</span>}
      </span>
      <span className={whenCls}>{upperFirst(when)}</span>
      <span className="text-end tabular-nums text-ink-tertiary @max-[420px]:col-start-2 @max-[420px]:row-start-1">{cost ? formatCost(cost) : null}</span>
    </button>
  );
}

function Deliveries({ webhookId }: { webhookId: string }) {
  const { state } = useStore();
  const deliveries = recentDeliveries(state.webhookAttempts, webhookId);
  return (
    <section data-webhook-deliveries="">
      <Heading>{t("automations.panel.deliveries")}</Heading>
      <Surface className="mt-0 [--row-min:40px]">
        {deliveries.length === 0 && <div className={quietRowCls}>{t("automations.panel.noDeliveries")}</div>}
        {deliveries.map((delivery) => (
          <div key={delivery.id} data-webhook-delivery={delivery.ok ? "ok" : "refused"} className={lineCls}>
            <span className={cn("min-w-0 truncate", !delivery.ok && "text-danger")}>{t(delivery.key)}{delivery.count ? ` · ${t("automations.delivery.count", { count: delivery.count })}` : null}</span>
            <span className={whenCls}>{upperFirst(lastWhen(delivery.at))}</span>
          </div>
        ))}
      </Surface>
    </section>
  );
}
