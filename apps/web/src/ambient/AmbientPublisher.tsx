import { useCallback, useEffect, useRef, useState } from "react";
import { useStore, type AppState } from "@/state/store";
import { onAnyTurnLive, turnLive } from "@/state/turn-status";
import { activeLocale } from "@/lib/i18n";
import { openCreateBot } from "@/lib/create-bot-request";
import { pendingApprovals } from "@/components/organisms/message-cards/PendingApproval";
import { sidebarPreviewMessages } from "@/components/organisms/sidebar/sidebar-preview";
import { workingThreadId } from "@/components/organisms/sidebar/SidebarWorkingStep";
import { cardQuestions } from "@/components/organisms/message-cards/QuestionCard";
import { formatQuestionAnswers } from "../../../../packages/shared/ask-question";
import { VIEWED_MAX, ambientSnapshot, answerableInPlace, questionOf } from "./summary";
import { onAnyLiveReply } from "@/state/live-reply";
import { DesktopBots } from "./DesktopBots";
import { useAmbientAwayValue } from "./away";
import { sendPointed } from "./send-pointed";
import type { AmbientAct, AmbientViewing } from "./types";

export const PUBLISH_MS = 250;

type Dispatch = ReturnType<typeof useStore>["dispatch"];

/** Checked again here: the surfaces may only answer a plain approval, or a question with one of its own choices (or typed,
 * where it takes that), that the page itself still shows as open, and stop only a bot that is working. */
export function runAmbientAct(act: AmbientAct, state: AppState, dispatch: Dispatch): void {
  if (act.kind === "new-bot") return openCreateBot();
  const bot = state.bots.find((entry) => entry.id === act.botId);
  if (!bot) return;
  if (act.kind === "reply") {
    if (act.text.trim()) dispatch({ type: "send", botId: bot.id, threadId: act.threadId, text: act.text.trim() });
    return;
  }
  if (act.kind === "stop") {
    if (bot.busy) dispatch({ type: "interrupt", botId: bot.id, threadId: workingThreadId(bot) });
    return;
  }
  if (act.kind === "answer") {
    const open = questionOf(sidebarPreviewMessages(bot));
    if (!open || open.card.requestId !== act.requestId || act.threadId !== bot.threadId) return;
    if (!open.choices?.includes(act.text) && !open.custom) return;
    const message = open.card.questionRequest ? formatQuestionAnswers(cardQuestions(open.card), [[act.text]]) : act.text;
    dispatch({ type: "decideRequest", threadId: act.threadId, requestId: act.requestId, behavior: "answer", message });
    return;
  }
  const pending = pendingApprovals(sidebarPreviewMessages(bot)).find((entry) => entry.requestId === act.requestId);
  if (!pending || !answerableInPlace(pending) || act.threadId !== bot.threadId) return;
  dispatch({ type: "decideRequest", threadId: act.threadId, requestId: act.requestId, behavior: act.kind, message: act.kind === "deny" ? "Denied by the user." : undefined });
}

export function AmbientPublisher() {
  const { state, dispatch } = useStore();
  const bridge = typeof window === "undefined" ? undefined : window.takoDesktop?.ambient;
  const [wanted, setWanted] = useState(false);
  const away = useAmbientAwayValue();
  const awayNow = useRef(away);
  awayNow.current = away;
  const latest = useRef(state);
  latest.current = state;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sent = useRef("");
  const watched = useRef(new Map<string, string>());
  const viewing = useRef<AmbientViewing | null>(null);

  useEffect(() => {
    if (!bridge) return;
    let live = true;
    void bridge.wanted().then((next) => { if (live) setWanted(next); }, () => {});
    const off = bridge.onWanted(setWanted);
    return () => { live = false; off(); };
  }, [bridge]);

  const schedule = useCallback(() => {
    if (timer.current || !bridge) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const { bots, instances, selectedId, hydrated, config } = latest.current;
      if (!hydrated) return;
      const focused = document.hasFocus() && document.visibilityState === "visible";
      const snapshot = awayNow.current
        ? { bots: [], labels: {}, lang: activeLocale(), away: true as const }
        : ambientSnapshot(bots, instances, turnLive, activeLocale(), { selectedId, focused, watched: watched.current }, viewing.current, config?.mainBotId);
      const key = JSON.stringify(snapshot);
      if (key === sent.current) return;
      sent.current = key;
      bridge.publish(snapshot);
    }, PUBLISH_MS);
  }, [bridge]);

  useEffect(() => {
    if (!wanted) { sent.current = ""; return; }
    if (!state.hydrated) return;
    schedule();
  }, [wanted, away, state.hydrated, state.bots, state.instances, state.selectedId, state.config?.mainBotId, schedule]);
  useEffect(() => (wanted ? onAnyTurnLive(schedule) : undefined), [wanted, schedule]);
  useEffect(() => (wanted ? onAnyLiveReply(() => { if (viewing.current) schedule(); }) : undefined), [wanted, schedule]);
  const asked = useRef("");
  useEffect(() => bridge?.onViewing?.((next) => {
    viewing.current = next && typeof next.botId === "string" ? { botId: next.botId, limit: Math.max(1, Math.min(VIEWED_MAX, Math.floor(next.limit) || 0)), ...(next.written === true ? { written: true } : {}) } : null;
    const bot = viewing.current && latest.current.bots.find((entry) => entry.id === viewing.current!.botId);
    const key = bot ? `${bot.threadId}:${viewing.current!.limit}` : "";
    if (bot && bot.hasMore && viewing.current!.limit > sidebarPreviewMessages(bot).length && asked.current !== key) {
      asked.current = key;
      dispatch({ type: "loadOlderMessages", threadId: bot.threadId });
    }
    schedule();
  }), [bridge, dispatch, schedule]);
  useEffect(() => {
    if (!wanted) return;
    window.addEventListener("focus", schedule);
    window.addEventListener("blur", schedule);
    document.addEventListener("visibilitychange", schedule);
    return () => { window.removeEventListener("focus", schedule); window.removeEventListener("blur", schedule); document.removeEventListener("visibilitychange", schedule); };
  }, [wanted, schedule]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => bridge?.onAct((act) => (act.kind === "point" ? sendPointed(act, () => latest.current, dispatch) : runAmbientAct(act, latest.current, dispatch))), [bridge, dispatch]);
  return <DesktopBots />;
}
