// What a person can do to an automation, the same from the page, its panel and the chat card.
import { useRef, useState } from "react";

import { runUnderway, runWaitingOnYou, type Automation } from "@/lib/automations";
import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import type { Routine, RoutineRun } from "@/lib/routines";
import { duplicateRoutineInput } from "@/lib/routine-duplicate";
import { useRoutineSends } from "@/state/server-data/routines";
import { openBot, openBotThread, useStore, type Bot } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";
import { apartThread } from "../../../../../../packages/shared/wire";

export function useAutomationActions() {
  const { state, dispatch } = useStore();
  const sends = useRoutineSends();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [errorFor, setErrorFor] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const inFlight = useRef(false);
  const attempt = async (key: string, work: () => Promise<unknown>) => {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(key);
    setError("");
    setErrorFor(null);
    try { await work(); }
    catch (failure) { setError(friendlyError(failure)); setErrorFor(key); }
    finally { inFlight.current = false; setBusy(null); }
  };

  const toggle = (automation: Automation) => attempt(`toggle:${automation.id}`, async () => {
    const enabled = !automation.enabled;
    if (automation.kind === "schedule") await sends.change(automation.id, { enabled });
    else await sends.changeWebhook(automation.id, { enabled, verificationPending: false });
  });

  const test = (automation: Automation) => attempt(`test:${automation.id}`, () =>
    new Promise<void>((resolve, reject) => dispatch({ type: "runRoutine", routineId: automation.id, test: true, onStarted: () => resolve(), onError: reject })));

  const runNow = (automation: Automation) => automation.kind === "schedule" && runUnderway(automation) ? Promise.resolve() : attempt(`run:${automation.id}`, () => automation.kind === "schedule"
    ? new Promise<void>((resolve, reject) => dispatch({ type: "runRoutine", routineId: automation.id, onStarted: () => resolve(), onError: reject }))
    : sends.testWebhook(automation.id));

  const remove = async (automation: Automation): Promise<boolean> => {
    let removed = false;
    await attempt(`delete:${automation.id}`, async () => {
      await (automation.kind === "schedule" ? sends.remove(automation.id) : sends.removeWebhook(automation.id));
      removed = true;
    });
    return removed;
  };

  /** Makes a paused copy of a routine; resolves to the copy, or null when it could not be made. */
  const duplicate = async (routine: Routine): Promise<Routine | null> => {
    let copy: Routine | null = null;
    await attempt(`duplicate:${routine.id}`, async () => { copy = await sends.add(duplicateRoutineInput(routine)); });
    return copy;
  };

  /** The address another app sends to, as the server keeps it: the owning bot may already have given it to an app, so
   * copying never replaces it. Only one from before addresses were kept, and not copied here before, gets a new one. */
  const copyAddress = (webhookId: string, replace = false) => attempt(`copy:${webhookId}`, async () => {
    const { url } = (replace ? undefined : await sends.keptAddress(webhookId)) ?? await sends.newAddress(webhookId);
    if (await copyText(url) !== "copied") throw new Error(t("common.copyFailed"));
    setCopied(webhookId);
    setTimeout(() => setCopied((current) => (current === webhookId ? null : current)), 1_800);
  });

  /** A routine's own address: the one it has, or a new one made now. */
  const copyRoutineAddress = (automation: Automation) => automation.addressId
    ? copyAddress(automation.addressId)
    : attempt(`copy:${automation.id}`, async () => {
      const { url } = await sends.addWebhook({ name: automation.name.slice(0, 80) || "Routine", prompt: "", botId: automation.botId, routineId: automation.id });
      if (await copyText(url) !== "copied") throw new Error(t("common.copyFailed"));
      setCopied(automation.id);
      setTimeout(() => setCopied((current) => (current === automation.id ? null : current)), 1_800);
    });

  /** The chat a run speaks in: the one it worked in, or for a run that worked apart, the chat it reported to. */
  const runChat = (bot: Bot | undefined, run: RoutineRun | null | undefined) => {
    const chat = (threadId: string | undefined) => threadId && bot?.tasks?.some((task) => task.threadId === threadId && !apartThread(task)) ? threadId : undefined;
    return chat(run?.threadId) ?? chat(run?.resultsThreadId);
  };

  const openRun = (automation: Automation, run: RoutineRun | undefined) => {
    const bot = state.bots.find((candidate) => candidate.id === automation.botId);
    const chat = runChat(bot, run);
    if (bot && chat) openBotThread(dispatch, bot, chat);
    else if (bot && run?.threadId) openBot(dispatch, bot);
  };

  /** Answer: the chat its waiting run asks in, or a plain word that nothing there waits on the person any more. */
  const answerRun = (automation: Automation) => {
    const run = runWaitingOnYou(automation);
    const bot = state.bots.find((candidate) => candidate.id === automation.botId);
    const thread = run?.threadId ? bot?.tasks?.find((task) => task.threadId === run.threadId) : undefined;
    const chat = runChat(bot, run);
    if (bot && thread && chat) openBotThread(dispatch, bot, chat);
    if (!thread || thread.activity !== "waiting-on-you") dispatch({ type: "notice", notice: { kind: "note", botName: bot?.name ?? null, text: t("automations.answer.nothingWaiting") } });
  };

  return { busy, error, addressError: errorFor?.startsWith("copy:") ? error : undefined, copied, toggle, runNow, test, remove, duplicate, copyAddress, copyRoutineAddress, openRun, answerRun };
}
