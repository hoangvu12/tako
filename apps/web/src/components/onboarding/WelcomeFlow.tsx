import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { setEmailGateDone } from "@/lib/email-gate";
import { cn } from "@/lib/cn";
import { chiefFor, chiefStepFits, createChiefPatch, myDefaultBot, stageIntro } from "@/lib/default-bot";
import { completionPatch, firstRunPatch, markWelcomeFinished, resumeBeat, showWelcome, type BeatId } from "@/lib/onboarding";
import { clearWelcomeDraft, readWelcomeDraft, saveWelcomeDraft } from "@/lib/welcome-draft";
import { looksLikeNotes } from "@/lib/assistant-notes";
import { freeFallback } from "../../../../../packages/shared/ai-ranking";
import { usePlaceSetupOpen } from "@/lib/place-setup";
import { api, useStore } from "@/state/store";
import { engineReady } from "@/components/EngineLibrary";
import { trapTab } from "./trap-tab";
import { useNotesIntake } from "../NotesWaiting";
import { WindowDragStrip } from "../DesktopCapabilities";
import { AiStep } from "./AiStep";
import { BringStatus } from "./BringStep";
import { autoConnects, funnelSteps, nextStep, previousStep, type FunnelStep } from "./funnel";
import { useFreeWarmup } from "./free-warmup";
import { FunnelBar, WelcomeStep } from "./FunnelSteps";
import { SkillsStep, useSkillsHere } from "./SkillsStep";
import { VoiceStep } from "./VoiceStep";
import { useWelcomeAi } from "./welcome-ai";
import { localDesktopPage } from "./WelcomeGate";
import "../../styles/onboarding.css";
import "../../styles/place-setup.css";

type Config = ReturnType<typeof useStore>["state"]["config"];

async function nameFromComputer(config: Config, done: (config: NonNullable<Config>) => void): Promise<void> {
  const bridge = window.takoDesktop;
  if (!config || config.onboarding?.completedAt || config.profile?.name?.trim()) return;
  if (!localDesktopPage()) return;
  const name = await bridge?.desktopProfile?.systemName().catch(() => null);
  if (!name) return;
  try {
    done(await api<NonNullable<Config>>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { name } }), signal: AbortSignal.timeout(10_000) }));
  } catch {
  }
}

export function WelcomeFlow({
  onDone,
  replay = false,
  initialBeat,
  embedded = false,
}: {
  onDone: (botId: string | null) => void;
  replay?: boolean;
  initialBeat?: BeatId;
  embedded?: boolean;
}) {
  const { state, dispatch, refreshInstances } = useStore();
  const tako = myDefaultBot(state.bots);
  const keepsDraft = !replay && !embedded;
  const root = useRef<HTMLDivElement>(null);
  const finishing = useRef(false);
  const record = useRef(state.config?.onboarding);
  record.current = state.config?.onboarding;

  const atNow = useRef<FunnelStep>("welcome");
  const desktop = !embedded && localDesktopPage();
  const draft = useMemo(() => (keepsDraft ? readWelcomeDraft() : null), [keepsDraft]);
  useFreeWarmup(state.instances, desktop && !replay);
  const [notesLine, setNotesLine] = useState<string | null>(null);

  const saved = initialBeat ?? draft?.beat;
  const tested = useWelcomeAi(state.instances);
  const aiFound = useRef(false);
  const resumedPast = useRef(Boolean(saved && saved !== "welcome"));
  if (!resumedPast.current && atNow.current === "welcome") aiFound.current = Boolean(tested && tested.state !== "failed") && !replay;
  const { skills, looked } = useSkillsHere();
  const voice = state.config?.voice;
  const voiceMissing = useRef(voice !== undefined && !voice.callService && !voice.dictationService);
  const stepsWith = (found: typeof skills) => funnelSteps({ aiFound: aiFound.current, voiceMissing: voiceMissing.current, skillsFound: found.length > 0 });
  const steps = stepsWith(skills);

  const [at, setAt] = useState<FunnelStep>(() => resumeBeat(steps, saved));
  atNow.current = at;
  // the second click of a double click lands on the step it opened: it must not choose there
  const stepShownAt = useRef(0);
  useEffect(() => { stepShownAt.current = Date.now(); }, [at]);
  const swallowDoubleClick = (event: { detail: number; preventDefault(): void; stopPropagation(): void }) => {
    if (event.detail < 2 || Date.now() - stepShownAt.current > 600) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const [from, setFrom] = useState<"next" | "back">("next");

  useEffect(() => {
    if (keepsDraft && !finishing.current) saveWelcomeDraft({ beat: at });
  }, [at, keepsDraft]);

  useEffect(() => (embedded ? undefined : showWelcome()), [embedded]);
  useEffect(() => {
    if (!replay && !embedded) void nameFromComputer(state.config, (config) => dispatch({ type: "configStatus", config }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // each step's title takes focus, so a screen reader hears where it is
  useEffect(() => {
    const title = root.current?.querySelector<HTMLElement>("#welcome-title");
    const stepTookFocus = root.current?.querySelector(".place-step")?.contains(document.activeElement);
    if (title && !stepTookFocus) title.focus({ preventScroll: true });
    else if (!title) root.current?.focus({ preventScroll: true });
  }, [at]);

  const finish = useCallback(
    async (botId: string | null) => {
      if (finishing.current) return;
      finishing.current = true;
      setEmailGateDone("submitted");
      if (!replay && !embedded) markWelcomeFinished();
      if (keepsDraft) clearWelcomeDraft();
      onDone(botId);
      try {
        const run = replay ? completionPatch() : firstRunPatch(record.current, new Date());
        const config = await api("/api/config", { method: "PUT", body: JSON.stringify(run), signal: AbortSignal.timeout(10_000) });
        dispatch({ type: "configStatus", config });
      } catch {
      }
    },
    [dispatch, onDone, replay, embedded, keepsDraft],
  );

  // where it fits, Tako becomes the Chief of Staff and greets in its chat, with no screen to ask
  const toChat = useCallback(() => {
    if (finishing.current) return;
    const chief = Boolean(tako && chiefStepFits(state.bots, tako));
    if (chief && tako) dispatch({ type: "updateBot", botId: tako.id, patch: createChiefPatch(tako, chiefFor(state.bots)) });
    // Tako's first chat runs on the AI found here, where it would otherwise start on the free model
    const own = tested && tested.state !== "failed" ? tested.instance : null;
    const onFree = !tako?.modelSelection.instanceId || state.instances.some((instance) => instance.instanceId === tako.modelSelection.instanceId && freeFallback(instance));
    if (tako && own && onFree && !replay) dispatch({ type: "updateBot", botId: tako.id, patch: { modelSelection: { instanceId: own.instanceId, model: own.models.default } } });
    const botId = chief ? tako!.id : null;
    if (botId && !replay) stageIntro(botId);
    void finish(botId);
  }, [tako, state.bots, state.instances, tested, dispatch, finish, replay]);

  // the AIs found here are marked as the person's own before the chat opens (in the background when the AI step was
  // skipped), so the first send has an AI
  const markFound = useCallback(async () => {
    const picks = autoConnects(state.instances, engineReady, tested?.state === "failed" ? [tested.instance.instanceId] : []);
    if (!picks.length) return;
    await Promise.allSettled(picks.map((instance) => api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ chosen: true }), signal: AbortSignal.timeout(10_000) })));
    await refreshInstances().catch(() => {});
  }, [state.instances, tested, refreshInstances]);

  const go = useCallback((step: FunnelStep | null, direction: "next" | "back") => {
    if (!step) { if (direction === "next") void markFound().finally(toChat); return; }
    setFrom(direction);
    setAt(step);
  }, [toChat, markFound]);
  const next = async () => go(nextStep(stepsWith(await looked), at), "next");
  const back = previousStep(steps, at);

  const placeSheet = usePlaceSetupOpen();

  // notes from another AI pasted on any step come in from here too (the bring step takes them itself, and says so there)
  const takeNotes = useNotesIntake();
  const onPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const pasted = event.clipboardData.getData("text/plain");
    if (!looksLikeNotes(pasted)) return;
    event.preventDefault();
    takeNotes(pasted, setNotesLine);
  };

  const overlayOpen = Boolean(placeSheet);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (event.defaultPrevented || overlayOpen) return;
      event.preventDefault();
      if (at === "welcome") return;
      void next();
      return;
    }
    trapTab(event, root.current);
  };

  let body: ReactNode;
  switch (at) {
    case "welcome":
      body = <WelcomeStep onStart={() => void next()} />;
      break;
    case "ai":
      body = <AiStep tested={tested} onNext={() => void next()} />;
      break;
    case "voice":
      body = <VoiceStep onNext={() => void next()} />;
      break;
    case "skills":
      body = <SkillsStep skills={skills} botId={(chiefFor(state.bots) ?? tako ?? state.bots.find((bot) => !bot.hidden))?.id} onNext={() => void next()} />;
      break;
  }

  const index = steps.indexOf(at);
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal
      aria-labelledby="welcome-title"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onClickCapture={swallowDoubleClick}
      onPaste={onPaste}
      data-welcome={at}
      data-screen=""
      className={cn("welcome-screen flex overflow-y-auto bg-app outline-none", embedded ? "relative h-full w-full" : "fixed inset-y-0 left-[var(--rail-beside,0px)] right-0 z-50")}
    >
      {/* first, so the back button and every control after it stay clickable (styles.css) */}
      {!embedded && <WindowDragStrip />}
      {at !== "welcome" && steps.length > 1 && <FunnelBar at={index} count={steps.length} onBack={back ? () => go(back, "back") : null} />}
      <div key={at} data-from={from} className="place-step relative flex min-h-full w-full flex-col">
        {body}
      </div>
      {/* notes pasted from another AI say how they came in */}
      <BringStatus line={notesLine} />
    </div>
  );
}
