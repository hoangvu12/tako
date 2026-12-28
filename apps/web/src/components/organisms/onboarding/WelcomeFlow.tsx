import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type ReactNode } from "react";
import { setEmailGateDone } from "@/lib/email-gate";
import { chiefFor, chiefStepFits, createChiefPatch, myDefaultBot, stageIntro } from "@/lib/default-bot";
import { completionPatch, firstRunPatch, markWelcomeFinished, resumeBeat, showWelcome, type BeatId } from "@/lib/onboarding";
import { clearWelcomeDraft, readWelcomeDraft, saveWelcomeDraft } from "@/lib/welcome-draft";
import { looksLikeNotes } from "@/lib/assistant-notes";
import { freeFallback } from "../../../../../../packages/shared/ai-ranking";
import { api, useStore } from "@/state/store";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { Window } from "@/components/molecules/Window";
import { useNotesIntake } from "@/components/organisms/composer/NotesWaiting";
import { WindowDragStrip } from "@/components/organisms/app-frame/DesktopCapabilities";
import { AiStep } from "./AiStep";
import { autoConnects, funnelSteps, nextStep, previousStep } from "./funnel";
import { useFreeWarmup } from "./free-warmup";
import { FunnelBar, WelcomeStep } from "./FunnelSteps";
import { VoiceStep } from "./VoiceStep";
import { useWelcomeAi } from "./welcome-ai";
import { localDesktopPage } from "./WelcomeGate";
import "@/styles/place-setup.css";

type Config = ReturnType<typeof useStore>["state"]["config"];

async function nameFromComputer(config: Config, done: (config: NonNullable<Config>) => void): Promise<void> {
  const bridge = window.takoDesktop;
  if (!config || config.onboarding?.completedAt || config.profile?.name?.trim()) return;
  if (!localDesktopPage()) return;
  const name = await bridge?.desktopProfile?.systemName().catch(() => null);
  if (!name) return;
  try {
    done(await api<NonNullable<Config>>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { name } }), signal: AbortSignal.timeout(10_000) }));
  } catch {}
}

export function WelcomeFlow({
  onDone,
  replay = false,
  initialBeat,
}: {
  onDone: (botId: string | null) => void;
  replay?: boolean;
  initialBeat?: BeatId;
}) {
  const { state, dispatch, refreshInstances } = useStore();
  const tako = myDefaultBot(state.bots);
  const keepsDraft = !replay;
  const root = useRef<HTMLDivElement>(null);
  const finishing = useRef(false);
  const record = useRef(state.config?.onboarding);
  record.current = state.config?.onboarding;

  const atNow = useRef<BeatId>("welcome");
  const desktop = localDesktopPage();
  const draft = useMemo(() => (keepsDraft ? readWelcomeDraft() : null), [keepsDraft]);
  useFreeWarmup(state.instances, desktop && !replay);
  const [notesLine, setNotesLine] = useState<string | null>(null);

  const saved = initialBeat ?? draft?.beat;
  const tested = useWelcomeAi(state.instances);
  const aiFound = useRef(false);
  const resumedPast = useRef(Boolean(saved && saved !== "welcome"));
  if (!resumedPast.current && atNow.current === "welcome") aiFound.current = Boolean(tested && tested.state !== "failed") && !replay;
  const voice = state.config?.voice;
  const voiceMissing = useRef(voice !== undefined && !voice.callService && !voice.dictationThrough);
  const steps = funnelSteps({ aiFound: aiFound.current, voiceMissing: voiceMissing.current });

  const [at, setAt] = useState<BeatId>(() => resumeBeat(steps, saved));
  atNow.current = at;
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

  useEffect(() => showWelcome(), []);
  useEffect(() => {
    if (!replay) void nameFromComputer(state.config, (config) => dispatch({ type: "configStatus", config }));
  }, []);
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
      if (!replay) markWelcomeFinished();
      if (keepsDraft) clearWelcomeDraft();
      onDone(botId);
      try {
        const run = replay ? completionPatch() : firstRunPatch(record.current, new Date());
        const config = await api("/api/config", { method: "PUT", body: JSON.stringify(run), signal: AbortSignal.timeout(10_000) });
        dispatch({ type: "configStatus", config });
      } catch {}
    },
    [dispatch, onDone, replay, keepsDraft],
  );

  const toChat = useCallback(() => {
    if (finishing.current) return;
    const chief = Boolean(tako && chiefStepFits(state.bots, tako));
    if (chief && tako) dispatch({ type: "updateBot", botId: tako.id, patch: createChiefPatch(tako, chiefFor(state.bots)) });
    const own = tested && tested.state !== "failed" ? tested.instance : null;
    const onFree = !tako?.modelSelection.instanceId || state.instances.some((instance) => instance.instanceId === tako.modelSelection.instanceId && freeFallback(instance));
    if (tako && own && onFree && !replay) dispatch({ type: "updateBot", botId: tako.id, patch: { modelSelection: { instanceId: own.instanceId, model: own.models.default } } });
    const botId = chief ? tako!.id : null;
    if (botId && !replay) stageIntro(botId);
    void finish(botId);
  }, [tako, state.bots, state.instances, tested, dispatch, finish, replay]);

  const markFound = useCallback(async () => {
    const picks = autoConnects(state.instances, engineReady, tested?.state === "failed" ? [tested.instance.instanceId] : []);
    if (!picks.length) return;
    await Promise.allSettled(picks.map((instance) => api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ chosen: true }), signal: AbortSignal.timeout(10_000) })));
    await refreshInstances().catch(() => {});
  }, [state.instances, tested, refreshInstances]);

  const go = useCallback((step: BeatId | null, direction: "next" | "back") => {
    if (!step) { if (direction === "next") void markFound().finally(toChat); return; }
    setFrom(direction);
    setAt(step);
  }, [toChat, markFound]);
  const next = () => go(nextStep(steps, at), "next");
  const back = previousStep(steps, at);

  const takeNotes = useNotesIntake();
  const onPaste = (event: ReactClipboardEvent<HTMLDivElement>) => {
    const pasted = event.clipboardData.getData("text/plain");
    if (!looksLikeNotes(pasted)) return;
    event.preventDefault();
    takeNotes(pasted, setNotesLine);
  };

  let body: ReactNode;
  switch (at) {
    case "welcome":
      body = <WelcomeStep onStart={() => next()} />;
      break;
    case "ai":
      body = <AiStep tested={tested} onNext={() => next()} />;
      break;
    case "voice":
      body = <VoiceStep onNext={() => next()} />;
      break;
  }

  const index = steps.indexOf(at);
  return (
    <Window
      ref={root}
      size="screen"
      aria-labelledby="welcome-title"
      data-welcome={at}
      entrance={false}
      onClose={() => {}}
      onEscape={() => { if (at !== "welcome") next(); }}
      onClickCapture={swallowDoubleClick}
      onPaste={onPaste}
      className="welcome-screen left-[var(--rail-beside,0px)] w-auto flex-row overflow-y-auto"
    >
      <WindowDragStrip />
      {at !== "welcome" && steps.length > 1 && <FunnelBar at={index} count={steps.length} onBack={back ? () => go(back, "back") : null} />}
      <div key={at} data-from={from} className="place-step relative flex min-h-full w-full flex-col">
        {body}
      </div>
      <BringStatus line={notesLine} />
    </Window>
  );
}

function BringStatus({ line }: { line: string | null }) {
  if (!line) return null;
  return (
    <p role="status" aria-live="polite" data-bring-status="done"
      className="pointer-events-none fixed right-0 bottom-4 left-[var(--rail-beside,0px)] z-10 mx-auto flex w-fit max-w-[min(520px,calc(100%-32px))] items-center gap-2 rounded-window bg-ink/[0.05] px-3 py-1.5 text-small text-ink-secondary">
      <span className="text-pretty">{line}</span>
    </p>
  );
}
