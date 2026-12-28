import { createContext, useMemo, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { t } from "@/lib/i18n";
import { botEngine, claudeUpdateTarget, signedInChatGpt } from "@/lib/failed-turn";
import { modelSelectionForPick } from "@/lib/model-choices";
import { blockerDetail, canOfferSignIn, engineRefusal, ownAiInstead, currentFailureWords, failedReplyDetail, failedReplyKind, ownKeyCommand, restartAlreadyDid, trailingRows, type EngineRefusal } from "@/lib/failed-reply";
import { statusActivity } from "@/lib/activity-runs";
import { resetTime } from "@/lib/limit-resets";
import { providerName } from "@/lib/simple-model-menu";
import { useOtherDevice } from "@/lib/other-device";
import { openPlaceAction, placeRowViewFor, usePlaceSeat } from "@/lib/place-view";
import { useStore, type Bot, type InstanceInfo, type Message, type ModelSelection } from "@/state/store";
import { failedTurnCause } from "../../../../../../packages/shared/failed-turn";
import { failurePlan, type FailureAction } from "../../../../../../packages/shared/failure-plan";
import { openExternalLink } from "@/lib/app-links";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { ConnectAiDialog } from "@/components/organisms/onboarding/ConnectAi";
import { aiTileOf, type AiTileId } from "@/components/organisms/onboarding/funnel";
import { CARD_ACTION, ChatErrorCard } from "./ChatErrorBanner";

const QUIET_CARD_ACTION = "ui-button ui-button-sm ui-button-pill border-transparent bg-transparent text-ink-secondary hover:bg-ink/[0.06] hover:text-ink";
import { ClaudeUpdatePrompt } from "@/components/organisms/message-cards/ClaudeUpdatePrompt";
import { aiRunsOnServer } from "@/components/organisms/composer/ComposerSignInNotice";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { useLimitResetContinue } from "@/components/organisms/usage/EngineUsage";
import { openBotSettings } from "@/components/organisms/bot-panel/panel-link";
import type { RoutineRetry } from "@/lib/routine-retry";

const dismissed = new Set<string>();
const aiWhenFirstShown = new Map<string, FirstShown>();

interface FirstShown { model: string; ownAi?: boolean }

export function aiChangedSince(seen: Map<string, FirstShown>, messageId: string, selection: ModelSelection | undefined, ownAi: boolean | undefined): boolean {
  const model = `${selection?.instanceId ?? ""}/${selection?.model ?? ""}`;
  const first = seen.get(messageId);
  if (!first) { seen.set(messageId, { model, ownAi }); return false; }
  first.ownAi ??= ownAi;
  return first.model !== model || ownAi !== undefined && first.ownAi !== ownAi;
}

export const FoldedNoticesContext = createContext<ReadonlySet<string>>(new Set());

export type TrailingRows = ReturnType<typeof trailingRows>;

export function useTrailingRows(messages: readonly Message[], live: boolean): TrailingRows | null {
  return useMemo(() => live ? trailingRows(messages) : null, [messages, live]);
}

function modelLabel(engine: { models: { options: readonly { id: string; label?: string }[] } } | undefined, model: string | undefined): string {
  return engine?.models.options.find((option) => option.id === model)?.label || model || t("failedReply.yourAi");
}

function refusalLine(refusal: EngineRefusal, engine: InstanceInfo | undefined, engineName: string, model: string | undefined): string {
  if (refusal.setting === "model" && model) return t("failedReply.refusedModel", { model: modelLabel(engine, model), words: refusal.words });
  if (refusal.setting === "sign_in") return t("failedReply.refusedSignIn", { engine: engineName, words: refusal.words });
  return t("failedReply.refusedSaid", { words: refusal.words });
}

export function foldedNoticeIds(rows: TrailingRows | null): ReadonlySet<string> {
  return new Set(rows?.notices.map((m) => m.id) ?? []);
}

const noticeText = (m: Message) => statusActivity(m)?.text ?? "";
const openEngines = { type: "toggleAppSettings", open: true, section: "engines" } as const;
const ANTIGRAVITY_HOME = "https://antigravity.google";
/** Google's page from the server's row, or Antigravity's own site; any other address is never opened. */
export const verifyPage = (url: string | undefined): string => url?.startsWith("https://accounts.google.com/") ? url : ANTIGRAVITY_HOME;
const openKeys = { type: "toggleAppSettings", open: true, section: "connections" } as const;

type CardAction = { label: string; onClick: () => void };

export function FailedReplyCard({ rows, botId: ownBotId, threadId, onRetry, routine }: {
  rows: TrailingRows | null;
  botId?: string;
  threadId?: string;
  onRetry?: () => void;
  routine?: RoutineRetry;
}) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const device = useOtherDevice();
  // a test or an older desktop may hand over no host facts
  const platform = capabilities.host?.platform;
  const seat = usePlaceSeat(platform);
  const [, setClosed] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<boolean | AiTileId>(false);
  const ownAi = state.instances.some((instance) => !freeFallback(instance) && engineReady(instance));
  const aisLoaded = state.instances.length > 0 || state.sync.peripherals === "idle";
  const failures = rows?.failures ?? [];
  const notices = (rows?.notices ?? []).filter((m) => !dismissed.has(m.id));
  const items = failures.filter((m) => !dismissed.has(m.id)).map((message) => {
    const id = message.from?.botId ?? ownBotId;
    const bot = state.bots.find((candidate) => candidate.id === id);
    const engine = botEngine(bot, state.instances);
    const answersOnOwnAiNow = message.tool?.reason === "no_ai" && engine !== undefined && !freeFallback(engine);
    if (answersOnOwnAiNow || aiChangedSince(aiWhenFirstShown, message.id, bot?.modelSelection, aisLoaded ? ownAi : undefined)) { dismissed.add(message.id); return null; }
    return { message, bot, engine, kind: failedReplyKind(message.tool!, engine, ownAi) };
  }).filter((item) => item !== null);
  const lead = items[0];
  const tool = lead?.message.tool;
  const leadBotId = lead?.bot?.id ?? ownBotId;
  const resume = useLimitResetContinue(leadBotId, threadId, lead?.kind === "usage_limit" ? tool?.limitResetsAt : undefined);
  const signInNotice = notices.find((m) => m.tool?.setup === true || m.tool?.signIn === true);
  const close = () => {
    for (const item of items) dismissed.add(item.message.id);
    for (const notice of notices) dismissed.add(notice.id);
    setClosed((n) => n + 1);
  };
  const held = lead?.kind === "usage_limit" ? tool?.limitHold : undefined;
  if (held) {
    const ai = lead?.engine ? providerName(lead.engine) : t("failedReply.limitHold.anAi");
    const title = held.retryAt ? t("failedReply.limitHold.retry", { ai, time: resetTime(held.retryAt) })
      : held.resetsAt ? t("failedReply.limitHold.paused", { ai, time: resetTime(held.resetsAt) })
      : t("failedReply.limitHold.pausedUnknown", { ai });
    return (
      <div className="mb-2 w-full px-5" data-failed-reply="" data-limit-hold="">
        <ChatErrorCard tone="info" icon="gauge" title={title} onDismiss={close}
          actions={leadBotId && threadId && (
            <button type="button" onClick={() => dispatch({ type: "interrupt", botId: leadBotId, threadId })} className={QUIET_CARD_ACTION}>{t("failedReply.stopWaiting")}</button>
          )} />
      </div>
    );
  }
  if (!lead || !tool) {
    const last = notices.at(-1);
    if (!last) return null;
    const notice = signInNotice ?? last;
    const signIn = signInNotice?.tool?.signIn ? () => setConnecting(true) : () => dispatch(openEngines);
    return (
      <div className="mb-2 w-full px-5" data-failed-reply="">
        <ChatErrorCard tone="info" icon={signInNotice ? "key" : undefined} title={noticeText(notice)} onDismiss={close}
          actions={signInNotice && <button type="button" onClick={signIn} className={CARD_ACTION}>{t("chat.notice.signIn")}</button>} />
        <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
      </div>
    );
  }

  const switchTo = (bot: Bot, instance: InstanceInfo, model: string) => {
    dispatch({ type: "setModel", botId: bot.id, threadId: threadId ?? bot.threadId, updateBotDefault: true, selection: modelSelectionForPick(bot.modelSelection, instance, model) });
    if (onRetry) setTimeout(onRetry, 0);
  };
  const instead = tool.reason === "no_ai" && lead.bot && (!lead.engine || freeFallback(lead.engine)) ? ownAiInstead(state.instances) : undefined;
  if (instead && lead.bot) {
    const bot = lead.bot;
    return (
      <div className="mb-2 w-full px-5" data-failed-reply="" data-free-limit-own-ai="">
        <ChatErrorCard tone="info" icon="key" title={t("failedReply.freeOut.title")} onDismiss={close}
          actions={<button type="button" onClick={() => { close(); switchTo(bot, instead, instead.models.default); }} className={CARD_ACTION}>{t("failedReply.freeOut.use", { ai: instead.displayName })}</button>}>
          <p dir="auto" className="text-ink-secondary">{t("failedReply.freeOut", { bot: bot.name, ai: instead.displayName })}</p>
        </ChatErrorCard>
      </div>
    );
  }

  if (lead.kind === "no_ai") {
    return (
      <div className="mb-2 w-full px-5" data-failed-reply="" data-connect-ai-card="">
        <ChatErrorCard tone="info" icon="key" title={t("failedReply.noAi.title")} onDismiss={close}
          actions={<>
            <button type="button" onClick={() => setConnecting(true)} className={CARD_ACTION}>{t("composer.freeBackup.connect")}</button>
            {onRetry && <button type="button" onClick={onRetry} className={QUIET_CARD_ACTION}>{t("failedReply.tryAgain")}</button>}
          </>}>
          <p dir="auto" className="text-ink-secondary">{t("failedReply.noAi")}</p>
        </ChatErrorCard>
        <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} onClose={() => setConnecting(false)} />}</WindowPresence>
      </div>
    );
  }

  const onServer = aiRunsOnServer(capabilities);
  const engineName = lead.engine?.displayName ?? t("failedReply.yourAi");
  const cause = failedTurnCause(tool.name) ?? "";
  const ownKeys = ownKeyCommand(lead.engine);
  const shownKind = lead.kind === "other" && signInNotice ? "signed_out" : lead.kind;
  let detail: string | null = device && shownKind === "signed_out"
    ? t("failedReply.signedOutDevice", { engine: engineName, device: device.name }) : failedReplyDetail(shownKind, engineName, onServer, ownKeys);
  let did: string | null = null;
  const actions: CardAction[] = [];
  let update = null;
  const chatGpt = lead.bot && signedInChatGpt(lead.engine, state.instances, lead.bot.modelSelection.model);
  const switchChatGpt = chatGpt && lead.bot ? () => switchTo(lead.bot!, chatGpt.instance, chatGpt.model) : null;
  const signInAction = (here: boolean): CardAction => {
    const tile = here && lead.engine && aiTileOf(lead.engine);
    return { label: t("chat.notice.signIn"), onClick: switchChatGpt ?? (() => tile ? setConnecting(tile) : dispatch(openEngines)) };
  };
  if (lead.kind === "place" && tool.place && leadBotId) {
    const view = placeRowViewFor(tool.place, seat);
    detail = currentFailureWords(view.line);
    const id = view.action?.id;
    if (id === "try-again") { if (onRetry) actions.push({ label: t("failedReply.tryAgain"), onClick: onRetry }); }
    else if (id && view.action) actions.push({ label: id === "open-computer-panel" ? t("chat.error.openScreen") : view.action.label, onClick: () => { openPlaceAction(id, { botId: leadBotId, threadId }, dispatch); } });
  } else if (lead.kind === "blocker" && tool.blocker) {
    const botId = leadBotId;
    detail = blockerDetail(tool.blocker);
    if (botId && tool.blocker.kind === "loop") actions.push({ label: t("chat.blocker.takeOver"), onClick: () => { openPlaceAction("turn-on-browser", { botId, threadId }, dispatch); } });
    if (botId) actions.push({ label: t("chat.blocker.skip"), onClick: () => { close(); dispatch({ type: "send", botId, threadId, text: t("chat.blocker.skipText") }); } });
    actions.push({ label: t("chat.blocker.stop"), onClick: close });
  } else if (lead.kind === "claude_update") {
    const target = claudeUpdateTarget(lead.engine);
    if (target) { detail = null; update = <ClaudeUpdatePrompt instance={target} onRetry={onRetry} />; }
  } else if (lead.kind === "restart_interrupted") {
    did = restartAlreadyDid(cause);
    if (onRetry && confirming === lead.message.id) {
      detail = t("failedReply.retryRepeats");
      actions.push({ label: t("failedReply.retryAnyway"), onClick: () => { setConfirming(null); onRetry(); } });
      actions.push({ label: t("failedReply.retryCancel"), onClick: () => setConfirming(null) });
    } else if (onRetry) actions.push({ label: t("failedReply.tryAgain"), onClick: () => setConfirming(lead.message.id) });
  } else if (lead.kind === "no_answer" && tool.rescue) {
    const { rescue } = tool;
    const ai = state.instances.find((instance) => instance.instanceId === rescue.instanceId)?.displayName || rescue.ai;
    detail = t("chat.rescue.over", { bot: lead.bot?.name ?? "", ai });
    actions.push({ label: t("chat.rescue.switchAi"), onClick: () => openBotSettings(dispatch, "model", { botId: rescue.botId }) });
    actions.push({ label: t("chat.rescue.connect"), onClick: () => dispatch(openEngines) });
  } else {
    const refusal = engineRefusal(lead.kind, cause);
    const kind = refusal?.setting === "sign_in" ? "signed_out" : refusal?.setting === "model" ? "model_not_found" : lead.kind;
    if (refusal) detail = refusalLine(refusal, lead.engine, engineName, lead.bot?.modelSelection.model || lead.engine?.models.default);
    const offer = (action: FailureAction | undefined): CardAction | null => {
      if (action === "retry") return onRetry ? { label: t("failedReply.tryAgain"), onClick: onRetry } : null;
      if (action === "continue_after_reset") return resume ?? null;
      if (action === "sign_in") {
        return signInAction(canOfferSignIn(kind, lead.engine) || signInNotice !== undefined);
      }
      if (action === "verify_account") return { label: t("failedReply.verifyAccount"), onClick: () => void openExternalLink(verifyPage(tool.verifyUrl)) };
      // a key saved in Settings never reaches an AI that keeps its own: its setup shows the command that changes it
      if (action === "update_key") return ownKeys ? { label: t("failedReply.setUp", { engine: engineName }), onClick: () => dispatch(openEngines) }
        : { label: t("failedReply.updateKey"), onClick: () => dispatch(lead.engine?.addedConnection ? openEngines : openKeys) };
      if (action === "open_folder") return leadBotId ? { label: t("botPanel.page.folder"), onClick: () => openBotSettings(dispatch, "access", { botId: leadBotId, page: "folder" }) } : null;
      if (action === "set_up_engine") return { label: t("failedReply.setUp", { engine: engineName }), onClick: () => dispatch(openEngines) };
      if (action === "new_chat") return leadBotId ? { label: t("failedReply.newChat"), onClick: () => { close(); dispatch({ type: "newTask", botId: leadBotId }); } } : null;
      if (action === "switch_ai") return leadBotId ? { label: t(lead.kind === "region_blocked" || refusal?.setting === "model" ? "failedReply.chooseModel" : "chat.rescue.switchAi"), onClick: () => openBotSettings(dispatch, "model", { botId: leadBotId }) } : null;
      return null;
    };
    const plan = failurePlan(kind);
    const first = offer(plan.action) ?? offer(plan.instead);
    const after = !refusal && first && offer(plan.after);
    if (first) actions.push(first);
    if (after) actions.push(after);
  }
  if (routine?.state === "paused") actions.splice(1, 0, { label: t("routines.inline.open"), onClick: () => dispatch({ type: "openRoutine", routineId: routine.routineId, botId: leadBotId }) });
  if (actions.length === 0 && !update && lead.kind !== "place" && leadBotId) actions.push({ label: t("chat.rescue.switchAi"), onClick: () => openBotSettings(dispatch, "model", { botId: leadBotId }) });
  if (signInNotice && !actions.some((action) => action.label === t("chat.notice.signIn"))) actions.unshift(signInAction(true));
  const limited = lead.kind === "usage_limit";
  const limitAi = lead.engine ? providerName(lead.engine) : t("failedReply.limitHold.anAi");
  const title = limited ? (tool.limitResetsAt ? t("failedReply.limitHit", { ai: limitAi, time: resetTime(tool.limitResetsAt) }) : t("failedReply.limitHitUnknown", { ai: limitAi }))
    : lead.kind === "blocker" ? t("chat.blocker.title")
    : lead.kind === "region_blocked" ? t(onServer ? "failedReply.regionTitleServer" : "failedReply.regionTitle", { model: modelLabel(lead.engine, lead.bot?.modelSelection.model) })
    : t("failedReply.title");
  return (
    <div className="mb-2 w-full px-5" data-failed-reply="" {...(limited ? { "data-limit-notice": "" } : {})}>
      <ChatErrorCard
        tone={limited ? "info" : undefined}
        icon={limited ? "gauge" : signInNotice ? "key" : lead.kind === "place" ? "display-x" : undefined}
        title={title}
        onDismiss={close}
        actions={actions.length > 0 && actions.slice(0, lead.kind === "blocker" ? 3 : 2).map((action, index) => (
          <button key={action.label} type="button" onClick={action.onClick} className={index > 0 && lead.kind !== "blocker" ? QUIET_CARD_ACTION : CARD_ACTION}>{action.label}</button>
        ))}
      >
        {detail && (
          <p dir="auto" className="text-ink-secondary">
            {detail}
            {tool.errorRef && !limited && <span data-error-ref="" title={t("failedReply.refTitle")} className="ms-1.5 whitespace-nowrap text-[12px] text-ink-tertiary tabular-nums">{t("failedReply.ref", { ref: tool.errorRef })}</span>}
          </p>
        )}
        {did && <p dir="auto" className="text-ink-secondary">{t("failedReply.restartedDid", { done: did })}</p>}
        {routine && (routine.state === "paused" || routine.state === "gone") && <p dir="auto" className="text-ink-secondary" data-routine-retry={routine.state}>{t(`failedReply.routine.${routine.state}`, { name: routine.name })}</p>}
        {update}
      </ChatErrorCard>
      <WindowPresence>{connecting && <ConnectAiDialog key="connect-ai" tested={null} start={typeof connecting === "string" ? connecting : undefined} onClose={() => setConnecting(false)} />}</WindowPresence>
    </div>
  );
}
