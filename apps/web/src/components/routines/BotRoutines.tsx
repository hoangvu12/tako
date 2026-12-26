import { useEffect, useId, useMemo, useState } from "react";

import { cancelFollowUp, followUpWhen, useBotFollowUps, type FollowUp } from "@/lib/bot-follow-ups";
import { automationSentence, automationsFrom, automationStatus, plainWhen, type Automation } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { composerField } from "@/lib/composer-focus";
import { fillEmptyComposerDraft } from "@/lib/drafts";
import { friendlyError } from "@/lib/plain-error";
import { t } from "@/lib/i18n";
import { lowerFirst, upperFirst } from "@/lib/lower-first";
import { phoneApp } from "@/lib/store-app";
import { usePhoneLayout } from "@/lib/use-media-query";
import { isPassedOnceRoutine, type RoutinesAnswer } from "@/lib/routines";
import { FollowUpPage } from "@/mobile/FollowUpPage";
import { RoutinePage } from "@/mobile/RoutinePage";
import { api, useStore, type Action, type Bot } from "@/state/store";
import { MessageSquare, Plus } from "../../icons";
import { ROUTINE_RUNS_WINDOW_MS } from "@/state/routine-runs";
import { useAutomationActions } from "../automations/actions";
import { BotSwitch, buttonCls, Card, NavRow, PanelEmpty, rowCls, RowText } from "../bot-panel/rows";
import { MissingDevicesLine } from "../MissingDevicesLine";
import { OffWhileOffline } from "../OfflineDevice";

/** The last phoneRoutineFocus a list acted on: the panel mounts its list after the request, and acts on each one once. */
let handledFocus = 0;

function whenLine(automation: Automation): string {
  if (automation.startsWhen) return automation.startsWhen;
  return automation.schedule ? plainWhen(automation.schedule) : t("automations.newBox.whenApp");
}

const EXAMPLES = ["botPanel.routines.example.inbox", "botPanel.routines.example.email", "botPanel.routines.example.reminder"] as const;

function startInChat(bot: Bot, text: string, chatIsCovered: boolean, dispatch: (action: Action) => void) {
  fillEmptyComposerDraft(`bot:${bot.id}:${bot.threadId}`, text);
  dispatch(chatIsCovered ? { type: "toggleSettings", open: false } : { type: "expandSide", expanded: false });
  const focusOnceShown = (framesLeft: number) => requestAnimationFrame(() => {
    const field = composerField();
    if (!field) return void (framesLeft > 0 && focusOnceShown(framesLeft - 1));
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  });
  focusOnceShown(60);
}

export function BotRoutines({ bot, label = true }: { bot: Bot; label?: boolean }) {
  const { state, dispatch } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [openWaitId, setOpenWaitId] = useState<string | null>(null);
  const examplesId = useId();
  const sideCoversChat = usePhoneLayout();
  const automations = useMemo(() => automationsFrom({
    routines: state.routines.filter((routine) => routine.botId === bot.id && !isPassedOnceRoutine(routine, state.routineRuns, Date.now())).sort((a, b) => a.createdAt - b.createdAt),
    webhooks: state.webhooks.filter((webhook) => webhook.botId === bot.id),
    runs: state.routineRuns,
  }), [state.routines, state.webhooks, state.routineRuns, bot.id]);
  const { followUps, missing: missingFollowUps, failed: followUpsFailed, retry: readFollowUps } = useBotFollowUps(bot.id, state.routineRuns);
  const missing = !bot.deviceOffline && bot.device && [...state.routinesMissing, ...missingFollowUps].some((device) => device.id === bot.device!.id) ? [bot.device] : [];

  const focus = state.phoneRoutineFocus;
  useEffect(() => {
    if (focus.nonce <= handledFocus || !focus.routineId) return;
    if (!automations.some((automation) => automation.id === focus.routineId)) return;
    handledFocus = focus.nonce;
    setOpenId(focus.routineId);
  }, [focus, automations]);

  const open = (routineId: string) => (phoneApp() ? setOpenId(routineId) : dispatch({ type: "openRoutine", routineId, botId: bot.id }));
  const openFollowUp = (item: FollowUp) => {
    if (item.kind === "again") open(item.routineId);
    else if (phoneApp()) setOpenWaitId(item.id);
    else dispatch({ type: "openTab", tab: { kind: "followUp", botId: bot.id, waitId: item.id, name: item.name } });
  };
  const page = phoneApp() && (
    <>
      <RoutinePage id={openId} onClose={() => setOpenId(null)} onOpenCopy={setOpenId} />
      <FollowUpPage id={openWaitId} onClose={() => setOpenWaitId(null)} />
    </>
  );

  const heading = label ? t("botPanel.ui.botSettingsSimpleRoutines") : undefined;
  const addRow = (hint?: string) => (
    <NavRow data-panel-row="add-routine" icon={Plus} drill={false} title={t("botPanel.routines.add")} hint={hint} onClick={() => startInChat(bot, `${t("botPanel.routines.start")} `, sideCoversChat, dispatch)} />
  );
  const loadFailed = state.routinesLoadState === "error" || (followUpsFailed && !bot.deviceOffline);
  if (automations.length === 0 && followUps.length === 0) {
    return (
      <>
        {loadFailed
          ? <RoutinesLoadFailed readFollowUps={readFollowUps} />
          : state.routinesLoadState === "ready"
            ? bot.deviceOffline ? null : missing.length ? <Card><MissingDevicesLine devices={missing} /></Card> : (
              <div data-panel-empty="routines" className="flex flex-col gap-2">
                <Card label={heading} anchor="routines">{addRow(t("botPanel.routines.addHint"))}</Card>
                <div role="group" aria-labelledby={examplesId} className="flex flex-col px-[4.5px]">
                  <p id={examplesId} className="m-0 px-[var(--row-x,8px)] pb-1 text-[12px] leading-4 tracking-[0.015em] text-ink-tertiary">{t("botPanel.routines.examples")}</p>
                  {EXAMPLES.map((key) => (
                    <NavRow key={key} data-panel-row="routine-example" icon={MessageSquare} drill={false} title={<span className="text-ink-secondary">{t("botPanel.routines.quoted", { text: t(key) })}</span>} onClick={() => startInChat(bot, t(key), sideCoversChat, dispatch)} />
                  ))}
                </div>
              </div>
            )
            : <PanelEmpty data-panel-empty="routines-loading">{t("botPanel.routines.loading")}</PanelEmpty>}
        {page}
      </>
    );
  }
  return (
    <>
      <Card label={heading} anchor="routines">
        {loadFailed && <RoutinesLoadFailed readFollowUps={readFollowUps} />}
        {automations.map((automation) => (
          <AutomationRow
            key={automation.id}
            bot={bot}
            automation={automation}
            onOpen={() => open(automation.id)}
          />
        ))}
        {followUps.map((item) => <FollowUpRow key={`${item.kind}:${item.id}`} item={item} color={bot.color} onOpen={() => openFollowUp(item)} />)}
        {!bot.deviceOffline && addRow()}
        <MissingDevicesLine devices={missing} />
      </Card>
      {page}
    </>
  );
}

const openRowCls = cn(rowCls, "relative transition-colors duration-100 hover:bg-ink/[0.035]");

function OpenButton({ name, hint, tone, onOpen }: { name: string; hint: string; tone?: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${name}, ${hint}`}
      className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
    >
      <RowText title={<span className="block truncate">{name}</span>} hint={<span className={cn("block truncate", tone)}>{hint}</span>} />
    </button>
  );
}

function FollowUpRow({ item, color, onOpen }: { item: FollowUp; color: Bot["color"]; onOpen: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = () => {
    setBusy(true);
    setError(null);
    cancelFollowUp(item).catch((cause: unknown) => setError(friendlyError(cause))).finally(() => setBusy(false));
  };
  return (
    <div data-panel-follow-up={item.id} className="rounded-lg">
      <div className={openRowCls}>
        <OpenButton name={item.name} hint={followUpWhen(item)} onOpen={onOpen} />
        <OffWhileOffline>
          <BotSwitch color={color} checked={!busy} disabled={busy} aria-label={t("botPanel.followUp.cancel", { name: item.name })} onClick={cancel} className="relative z-[1]" />
        </OffWhileOffline>
      </div>
      {error && <p role="alert" className="m-0 px-[var(--row-x,8px)] pb-1.5 text-[12px] leading-4 text-danger">{error}</p>}
    </div>
  );
}

function RoutinesLoadFailed({ readFollowUps }: { readFollowUps: () => Promise<void> }) {
  const { dispatch } = useStore();
  const [trying, setTrying] = useState(false);
  const retry = () => {
    const since = Date.now() - ROUTINE_RUNS_WINDOW_MS;
    setTrying(true);
    const routines = api<RoutinesAnswer>(`/api/routines?since=${since}`)
      .then(({ routines, runs, missingDevices }) => dispatch({ type: "routinesHydrated", routines, runs, since, missingDevices }), () => {});
    void Promise.all([routines, readFollowUps()]).finally(() => setTrying(false));
  };
  return (
    <div role="alert" data-panel-empty="routines-error" className="flex flex-col items-center gap-2.5 px-4 py-4">
      <p className="text-pretty text-center text-[13px] leading-[18px] tracking-[0.015em] text-ink/[0.56]">{t("botPanel.routines.loadError")}</p>
      <button type="button" className={buttonCls} disabled={trying} onClick={retry}>{t("botPanel.routines.retry")}</button>
    </div>
  );
}

function AutomationRow({ bot, automation, onOpen }: { bot: Bot; automation: Automation; onOpen: () => void }) {
  const actions = useAutomationActions();
  const status = automationStatus(automation);
  const done = status.state === "done";
  const when = whenLine(automation);
  // the panel reads in sentence case; the routine words are shared lowercase fragments, so the row's line takes the capital
  const hint = upperFirst(status.state === "needs-you" ? t("automations.needsYou", { reason: status.reason ?? "" }) : automation.enabled || done ? when : t("automations.status.paused"));
  const name = automation.name.trim() || automationSentence(automation, bot.name);

  return (
    <div data-panel-routine={automation.id} className="rounded-lg">
      <div className={openRowCls}>
        <OpenButton name={name} hint={hint} tone={status.state === "needs-you" ? "text-warning" : undefined} onOpen={onOpen} />
        <OffWhileOffline>
          <BotSwitch
            color={bot.color}
            checked={automation.enabled}
            aria-label={t(automation.enabled ? "botPanel.routine.pause" : "botPanel.routine.resume", { name, schedule: lowerFirst(when) })}
            disabled={actions.busy === `toggle:${automation.id}`}
            onClick={() => void actions.toggle(automation)}
            className="relative z-[1]"
          />
        </OffWhileOffline>
      </div>
      {actions.error && <p role="alert" className="m-0 px-[var(--row-x,8px)] pb-1.5 text-[12px] leading-4 text-danger">{actions.error}</p>}
    </div>
  );
}
