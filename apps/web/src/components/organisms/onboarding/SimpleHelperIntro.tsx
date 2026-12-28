import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { phoneAppPrompted } from "@/lib/feature-flags";
import { DEFAULT_BOT_NAME, introAsks, introAsksOffered, introChips, introStaged, stageIntro, type IntroAsk } from "@/lib/default-bot";
import { activeLocale, t } from "@/lib/i18n";
import { localSetupImport } from "@/lib/setup-import";
import { useSetupFound } from "@/state/server-data/setup-import";
import { useStore, type Bot, type InstanceInfo, type Message } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { greetingName } from "../../../../../../packages/shared/greeting-name";
import { detectionCount } from "../../../../../../packages/shared/setup-import";
import { followupText, type HelperFollowupFacts } from "../../../../../../packages/shared/helper-followup";
import { joinedCorners, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX } from "@/components/organisms/chat/chat-bubble";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { AskCard, AskChoices, AskReply, choiceLetter, returnFocusToComposer } from "@/components/organisms/message-cards/AskCard";
import { IntroChips, withVoiceChipShown } from "./HelperSetup";
import { usePrefersReducedMotion } from "@/components/atoms/tako/mascot-clock";
import { connectedAppIds, useConnectedApps } from "@/state/server-data/connected-apps";

export const INTRO_TIMING = { first: 300, card: 700 } as const;
const LOOK_MS = 3_000;
const ALL = 2;
const DELAYS = [INTRO_TIMING.first, INTRO_TIMING.card];

const ASK_LABEL: Record<IntroAsk, LocaleKey> = {
  inboxSummary: "helperIntro.ask.inboxSummary",
  today: "helperIntro.ask.today",
  week: "helperIntro.ask.week",
  price: "helperIntro.ask.price",
  research: "helperIntro.ask.research",
};

export function introLine(input: { name: string; chief: boolean; person?: string }): string {
  if (input.chief) return t("helperIntro.single", { name: input.name });
  const [hello, lead] = introLines(input);
  return `${hello} ${lead}`;
}

export function introLines(input: { name: string; chief: boolean; person?: string }): string[] {
  const lead = input.chief ? t("helperIntro.lead.chiefOfStaff") : t("helperIntro.lead.notChief");
  const hello = input.chief ? t("helperIntro.hello", { name: input.name })
    : input.person ? t("helperIntro.hi.helperNamed", { name: input.name, person: input.person }) : t("helperIntro.hi.helper", { name: input.name });
  return [hello, lead, t("helperIntro.lookingAround")];
}

export function followupLine(facts: HelperFollowupFacts): string {
  return followupText(facts, (key, params) => t(key, params), (items) => new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(items));
}

function thinksWith(bot: Bot | undefined, instances: readonly InstanceInfo[]): HelperFollowupFacts["ai"] {
  const works = (instance: InstanceInfo) => engineReady(instance) && !freeFallback(instance);
  if (instances.some((instance) => instance.instanceId === bot?.modelSelection.instanceId && works(instance)) || instances.some(works)) return "own";
  return instances.some((instance) => engineReady(instance) && freeFallback(instance)) ? "backup" : "none";
}

interface Look {
  slugs?: string[];
  importFound?: boolean;
  settled: boolean;
}

function useLookAround(deep: boolean): Look {
  const { accounts, known, state } = useConnectedApps();
  const [isLate, setIsLate] = useState(false);
  const looksForSetup = deep && localSetupImport();
  const { value: setup, failed } = useSetupFound(looksForSetup);
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), LOOK_MS);
    return () => clearTimeout(timer);
  }, [deep]);
  const isLookOver = isLate || (state !== "unread" && (!looksForSetup || setup !== null || failed));
  const [importFound, setImportFound] = useState<boolean>();
  if (isLookOver && importFound === undefined) setImportFound(detectionCount(setup) > 0);
  return { slugs: known ? connectedAppIds(accounts) : undefined, importFound, settled: importFound !== undefined };
}

function useArrival(first: boolean, ready: boolean): { shown: number; staged: boolean } {
  const reduced = usePrefersReducedMotion();
  const animate = first && !reduced;
  const [run, setRun] = useState<number | null>(null);
  useEffect(() => {
    if (animate) setRun(0);
  }, [animate]);
  useEffect(() => {
    if (run === null || run >= ALL || (run === 1 && !ready)) return;
    const timer = setTimeout(() => setRun(run + 1), DELAYS[run]!);
    return () => clearTimeout(timer);
  }, [run, ready]);
  return { shown: run ?? (animate ? 0 : ALL), staged: run !== null };
}

function StarterCard({ asks, color, onSend }: { asks: readonly IntroAsk[]; color: Bot["color"] | undefined; onSend: (text: string) => void }) {
  const [own, setOwn] = useState("");
  const title = t("helperIntro.start");
  return (
    <div data-helper-start="" className="animate-msg-in mt-1.5 w-full">
      <AskCard title={title} ariaLabel={title}>
        <AskChoices choices={asks.map((ask) => ({ label: t(ASK_LABEL[ask]) }))} label={title} tag="data-helper-ask"
          onPick={onSend} />
        <AskReply label={t("helperIntro.startOther")} placeholder={t("helperIntro.startOther")} color={color} value={own} onChange={setOwn}
          letter={choiceLetter(asks.length)} onSend={onSend} />
      </AskCard>
    </div>
  );
}

export function SimpleHelperIntro({ botId, threadId, message, answered, followup }: {
  botId: string; threadId: string; message: Message; answered: boolean; followup?: Message;
}) {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const person = greetingName(state.config?.profile?.name) || undefined;
  const line = introLine({ name: bot?.name ?? DEFAULT_BOT_NAME, chief: Boolean(bot?.chiefOfStaff), person });
  const look = useLookAround(!answered);
  const ai = thinksWith(bot, state.instances);

  const [first, setFirst] = useState(false);
  const due = introStaged(botId);
  useEffect(() => {
    if (!due) return;
    stageIntro(null);
    setFirst(true);
  }, [due]);
  const { shown, staged } = useArrival(first || due, look.settled);

  const saved = followup?.helperFollowup;
  const after = saved ? saved : ai === "none" && look.settled ? { ai, apps: [], bots: 0, routines: 0 } : null;
  const bubbles = shown >= 1 ? [line, ...(after ? [followupLine(after)] : [])] : [];
  const onScreen = state.connected && bot?.transcriptLoaded !== false && bubbles.length > 0;
  const open = !answered && onScreen && shown >= ALL && look.settled;
  const ownBots = state.bots.filter((candidate) => !candidate.hidden && !candidate.defaultBot).length;
  const voice = state.config?.voice;
  const chips = !open ? [] : withVoiceChipShown(introChips({
    aiReady: ai === "own",
    ownBots,
    appsConnected: Boolean(look.slugs?.length),
    phoneApp: phoneAppPrompted(),
    importFound: look.importFound,
  }), ownBots === 0 && voice !== undefined && !voice.callService && !voice.dictationThrough);
  const send = (text: string) => {
    dispatch({ type: "answerCard", botId, threadId, messageId: message.id, answer: text });
    returnFocusToComposer();
  };
  return (
    <div data-helper-intro={message.id} className="flex w-full flex-col items-start gap-1">
      {bubbles.map((text, index) => (
        <div
          key={index}
          data-chat-bubble="simple"
          data-helper-line={index}
          {...(index === 1 ? { "data-helper-followup": "" } : {})}
          className={cn("w-fit", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE, joinedCorners({ above: index > 0, below: index < bubbles.length - 1 }),
            staged && "animate-msg-in")}
        >
          {text}
        </div>
      ))}
      {open && introAsksOffered(ai) && <StarterCard asks={introAsks(look.slugs ?? [])} color={bot?.color} onSend={send} />}
      <IntroChips chips={chips} />
    </div>
  );
}
