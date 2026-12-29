import { useEffect, useMemo, useState } from "react";

import { followUpWhen, useBotFollowUps, useCancelFollowUp, type FollowUp } from "@/lib/bot-follow-ups";
import { automationSentence, automationsFrom, automationStatus, plainWhen, type Automation } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { t } from "@/lib/i18n";
import { lowerFirst, upperFirst } from "@/lib/lower-first";
import { phoneApp } from "@/lib/store-app";
import { pausedLabel } from "@/lib/routine-display";
import { isPassedOnceRoutine } from "@/lib/routines";
import { FollowUpPage } from "@/mobile/FollowUpPage";
import { RoutinePage } from "@/mobile/RoutinePage";
import { useAskForRoutines } from "@/state/server-data/routines";
import { useStore, type Bot } from "@/state/store";
import { useAutomationActions } from "./actions";
import { Pressable } from "@/components/atoms/Pressable";
import { Card } from "@/components/molecules/RowGroup";
import { NoteRow, RowText, rowCls } from "@/components/molecules/Row";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { MissingDevicesLine } from "@/components/molecules/MissingDevicesLine";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { BotSwitch } from "@/components/molecules/BotSwitch";
import { Problem } from "@/components/molecules/Problem";
import { PageNotLoaded } from "@/components/molecules/LoadFailed";

let lastFocusActedOn = 0;

function whenLine(automation: Automation): string {
  if (automation.startsWhen) return automation.startsWhen;
  return automation.schedule ? plainWhen(automation.schedule) : t("automations.newBox.whenApp");
}

export function BotRoutines({ bot, label = true }: { bot: Bot; label?: boolean }) {
  const { state, dispatch } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [openWaitId, setOpenWaitId] = useState<string | null>(null);
  const automations = useMemo(() => automationsFrom({
    routines: state.routines.filter((routine) => routine.botId === bot.id && !isPassedOnceRoutine(routine, state.routineRuns, Date.now())).sort((a, b) => a.createdAt - b.createdAt),
    webhooks: state.webhooks.filter((webhook) => webhook.botId === bot.id),
    runs: state.routineRuns,
  }), [state.routines, state.webhooks, state.routineRuns, bot.id]);
  const { followUps, missing: missingFollowUps, failed: followUpsFailed, retry: readFollowUps } = useBotFollowUps(bot.id, state.routineRuns);
  const missing = !bot.deviceOffline && bot.device && [...state.routinesMissing, ...missingFollowUps].some((device) => device.id === bot.device!.id) ? [bot.device] : [];

  const focus = state.phoneRoutineFocus;
  useEffect(() => {
    if (focus.nonce <= lastFocusActedOn || !focus.routineId) return;
    if (!automations.some((automation) => automation.id === focus.routineId)) return;
    lastFocusActedOn = focus.nonce;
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
  const loadFailed = state.routinesLoadState === "error" || (followUpsFailed && !bot.deviceOffline);
  if (automations.length === 0 && followUps.length === 0) {
    return (
      <>
        {loadFailed
          ? <RoutinesLoadFailed readFollowUps={readFollowUps} />
          : state.routinesLoadState === "ready"
            ? bot.deviceOffline ? null : missing.length ? <Card><MissingDevicesLine devices={missing} /></Card> : <Card label={heading} anchor="routines"><NoteRow>{t("botPanel.routines.none", { name: bot.name })}</NoteRow></Card>
            : <EmptyNote data-panel-empty="routines-loading">{t("botPanel.routines.loading")}</EmptyNote>}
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
        <MissingDevicesLine devices={missing} />
      </Card>
      {page}
    </>
  );
}

const openRowCls = cn(rowCls, "relative transition-colors duration-100 hover:bg-ink/[0.035]");

function OpenButton({ name, hint, tone, onOpen }: { name: string; hint: string; tone?: string; onOpen: () => void }) {
  return (
    <Pressable
      onClick={onOpen}
      aria-label={`${name}, ${hint}`} className="min-w-0 flex-1 text-start after:absolute after:inset-0 after:rounded-square">
      <RowText title={<span className="block truncate">{name}</span>} hint={<span className={cn("block truncate", tone)}>{hint}</span>} />
    </Pressable>
  );
}

function FollowUpRow({ item, color, onOpen }: { item: FollowUp; color: Bot["color"]; onOpen: () => void }) {
  const cancelFollowUp = useCancelFollowUp();
  const [error, setError] = useState<string | null>(null);
  const cancel = () => {
    setError(null);
    return cancelFollowUp(item).catch((cause: unknown) => setError(friendlyError(cause)));
  };
  return (
    <div data-panel-follow-up={item.id} className="rounded-(--row-radius,8px) bg-(--row-fill,transparent)">
      <div className={openRowCls}>
        <OpenButton name={item.name} hint={followUpWhen(item)} onOpen={onOpen} />
        <OffWhileOffline>
          <BotSwitch color={color} checked aria-label={t("botPanel.followUp.cancel", { name: item.name })} onClick={cancel} className="relative z-[1]" />
        </OffWhileOffline>
      </div>
      <Problem at="row">{error}</Problem>
    </div>
  );
}

function RoutinesLoadFailed({ readFollowUps }: { readFollowUps: () => Promise<void> }) {
  const { ask } = useAskForRoutines();
  return (
    <PageNotLoaded data-panel-empty="routines-error" askAgain={() => Promise.all([ask(), readFollowUps()])}>{t("botPanel.routines.loadError")}</PageNotLoaded>
  );
}

function AutomationRow({ bot, automation, onOpen }: { bot: Bot; automation: Automation; onOpen: () => void }) {
  const actions = useAutomationActions();
  const status = automationStatus(automation);
  const done = status.state === "done";
  const when = whenLine(automation);
  const hint = upperFirst(status.state === "needs-you" ? t("automations.needsYou", { reason: status.reason ?? "" }) : automation.enabled || done ? when : pausedLabel(automation.id, bot));
  const name = automation.name.trim() || automationSentence(automation, bot.name);

  return (
    <div data-panel-routine={automation.id} className="rounded-(--row-radius,8px) bg-(--row-fill,transparent)">
      <div className={openRowCls}>
        <OpenButton name={name} hint={hint} tone={status.state === "needs-you" ? "text-warning" : undefined} onOpen={onOpen} />
        <OffWhileOffline>
          <BotSwitch
            color={bot.color}
            checked={automation.enabled}
            disabled={bot.hidden}
            aria-label={t(automation.enabled ? "botPanel.routine.pause" : "botPanel.routine.resume", { name, schedule: lowerFirst(when) })}
            onClick={() => actions.toggle(automation)}
            className="relative z-[1]"
          />
        </OffWhileOffline>
      </div>
      <Problem at="row">{actions.error}</Problem>
    </div>
  );
}
