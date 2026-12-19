import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { setEmailGateDone } from "@/lib/email-gate";
import { cn } from "@/lib/cn";
import { chiefFor, chiefStepFits, createChiefPatch, myDefaultBot, stageIntro, useViewerEmail } from "@/lib/default-bot";
import { completionPatch, firstRunPatch, markWelcomeFinished, resumeBeat, showWelcome, type BeatId } from "@/lib/onboarding";
import { clearWelcomeDraft, readWelcomeDraft, saveWelcomeDraft } from "@/lib/welcome-draft";
import { looksLikeNotes } from "@/lib/assistant-notes";
import { freeFallback } from "../../../shared/ai-ranking";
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
import { useWelcomeAi } from "./welcome-ai";
import { localDesktopPage } from "./WelcomeGate";
import "../../styles/onboarding.css";
import "../../styles/place-setup.css";

type Config = ReturnType<typeof useStore>["state"]["config"];

/** A genuine first run on this computer's own page names the person after its system account, where their profile has none
 * (never on a Cloud, a Team Cloud or a remote page). The name stays theirs to change in Settings. */
async function nameFromComputer(config: Config, done: (config: NonNullable<Config>) => void): Promise<void> {
  const bridge = window.duskDesktop;
  if (!config || config.onboarding?.completedAt || config.profile?.name?.trim() || config.cloudHome || config.team) return;
  if (!localDesktopPage() || bridge?.remoteClient?.active) return;
  const name = await bridge?.desktopProfile?.systemName().catch(() => null);
  if (!name) return;
  try {
    done(await api<NonNullable<Config>>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { name } }), signal: AbortSignal.timeout(10_000) }));
  } catch {
  }
}

/** The first run, two calm screens: the hello (the free model gets ready meanwhile), then connecting an AI: whatever
 * this computer is already signed in to connects by itself, any other in one tap, and Continue goes on with it, or on the free model. It ends in Dusk's chat (Dusk made the Chief of Staff
 * where no other bot is one), where Dusk speaks first with three first jobs, and raises anything else (the phone, the
 * Mac's permissions, apps) when a job needs it. */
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
  const maus = myDefaultBot(state.bots, useViewerEmail());
  const keepsDraft = !replay && !embedded;
  const root = useRef<HTMLDivElement>(null);
  const finishing = useRef(false);
  const record = useRef(state.config?.onboarding);
  record.current = state.config?.onboarding;

  const atNow = useRef<FunnelStep>("welcome");
  const desktop = !embedded && localDesktopPage() && window.duskDesktop?.remoteClient?.active !== true;
  const draft = useMemo(() => (keepsDraft ? readWelcomeDraft() : null), [keepsDraft]);
  useFreeWarmup(state.instances, desktop && !replay);
  const [notesLine, setNotesLine] = useState<string | null>(null);

  const saved = initialBeat ?? draft?.beat;
  // an AI of the person's own signed in here (the best one by the shared ranking, unless its test went unanswered): the
  // run goes from the hello straight to the chat on it. Read while the hello shows, then held
  const tested = useWelcomeAi(state.instances);
  const aiFound = useRef(false);
  // a run resumed past the hello keeps the screens it had
  const resumedPast = useRef(Boolean(saved && saved !== "welcome"));
  if (!resumedPast.current && atNow.current === "welcome") aiFound.current = Boolean(tested && tested.state !== "failed") && !replay;
  const steps = funnelSteps({ hello: window.duskDesktop?.remoteClient?.active !== true, aiFound: aiFound.current });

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
    if (title && !root.current?.querySelector("[autofocus]")) title.focus({ preventScroll: true });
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

  // where it fits, Dusk becomes the Chief of Staff and greets in its chat, with no screen to ask
  const toChat = useCallback(() => {
    if (finishing.current) return;
    const chief = Boolean(maus && chiefStepFits(state.bots, maus));
    if (chief && maus) dispatch({ type: "updateBot", botId: maus.id, patch: createChiefPatch(maus, chiefFor(state.bots, maus)) });
    // Dusk's first chat runs on the AI found here, where it would otherwise start on the free model
    const own = tested && tested.state !== "failed" ? tested.instance : null;
    const onFree = !maus?.modelSelection.instanceId || state.instances.some((instance) => instance.instanceId === maus.modelSelection.instanceId && freeFallback(instance));
    if (maus && own && onFree && !replay) dispatch({ type: "updateBot", botId: maus.id, patch: { modelSelection: { instanceId: own.instanceId, model: own.models.default } } });
    const botId = chief ? maus!.id : null;
    if (botId && !replay) stageIntro(botId);
    void finish(botId);
  }, [maus, state.bots, state.instances, tested, dispatch, finish, replay]);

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
  const next = useCallback(() => go(nextStep(steps, at), "next"), [go, steps, at]);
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
      // Escape is "not now": past an optional step
      if (at === "welcome") return;
      next();
      return;
    }
    trapTab(event, root.current);
  };

  let body: ReactNode;
  switch (at) {
    case "welcome":
      body = <WelcomeStep onStart={next} />;
      break;
    case "ai":
      body = <AiStep tested={tested} onNext={next} />;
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
