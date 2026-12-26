import { useEffect, useState } from "react";
import { useAmbientAway } from "@/ambient/away";
import { emailGateDone } from "@/lib/email-gate";
import { clearWelcomeDraft } from "@/lib/welcome-draft";
import { LOCAL_VIEWER, useWelcomeOnScreen, welcomeDue, welcomeViewer, type WelcomeViewer } from "@/lib/onboarding";
import { ALL_COLUMNS_FIT } from "@/lib/column-widths";
import { PHONE_LAYOUT } from "@/lib/use-media-query";
import { api, useStore } from "@/state/store";
import { focusComposerWhenShown } from "../AskCard";
import { lazyScreen } from "../lazy-screen";
import { savedHere } from "@/lib/saved";

export const WelcomeFlowScreen = lazyScreen("WelcomeFlow", async () => (await import("./WelcomeFlow")).WelcomeFlow);

export function localDesktopPage(): boolean {
  return window.takoDesktop?.app?.ownPage === true;
}

export function useWelcomeViewer(): WelcomeViewer | null {
  const local = localDesktopPage();
  const [viewer, setViewer] = useState<WelcomeViewer | null>(local ? LOCAL_VIEWER : null);
  useEffect(() => {
    if (local) return;
    let active = true;
    void api("/api/auth/session", { timeoutMs: 10_000 })
      .then((session) => {
        if (active) setViewer(welcomeViewer(session));
      })
      .catch(() => {
        if (active) setViewer(LOCAL_VIEWER);
      });
    return () => {
      active = false;
    };
  }, [local]);
  return viewer;
}

const panelDocks = () => !window.matchMedia?.(PHONE_LAYOUT).matches && window.matchMedia?.(ALL_COLUMNS_FIT).matches === true;

const welcomeDueFor = (config: Parameters<typeof welcomeDue>[0], viewer: WelcomeViewer | null) => welcomeDue(config, {
  legacyDone: emailGateDone(),
  canSave: viewer?.canSave,
});

const WELCOME_HOLD_MS = 4000;

export function useWelcomeIncoming(viewer: WelcomeViewer | null): boolean {
  const { state } = useStore();
  const shown = useWelcomeOnScreen();
  const [expired, setExpired] = useState(false);
  const [settled] = useState(welcomeSettledHere);
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), WELCOME_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const due = viewer && state.config ? welcomeDueFor(state.config, viewer) : null;
  useEffect(() => { if (due !== null) noteWelcomeSettled(!due); }, [due]);
  if (expired || shown || !viewer) return false;
  return welcomeHoldsCover(due, settled);
}

export function welcomeHoldsCover(due: boolean | null, settledHere: boolean): boolean {
  return due === null ? !settledHere : due;
}

const WELCOME_SETTLED_KEY = "tako.welcomeSettled.v1";

export function welcomeSettledHere(): boolean {
  try { return savedHere().getItem(WELCOME_SETTLED_KEY) === "1"; } catch { return false; }
}

function noteWelcomeSettled(settled: boolean): void {
  try {
    if (settled) savedHere().setItem(WELCOME_SETTLED_KEY, "1");
    else savedHere().removeItem(WELCOME_SETTLED_KEY);
  } catch { /* storage blocked: every launch waits for the server, as before */ }
}

export function WelcomeGate({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state, dispatch } = useStore();
  const [dismissed, setDismissed] = useState(false);
  const finished = Boolean(viewer && state.config) && !welcomeDueFor(state.config, viewer);
  useEffect(() => {
    if (finished) clearWelcomeDraft();
  }, [finished]);
  const due = Boolean(viewer) && !dismissed && welcomeDueFor(state.config, viewer);
  useAmbientAway("welcome", Boolean(viewer) && (state.welcomeOpen || due));
  if (!viewer) return null;
  if (state.appSettingsOpen && ["desktopWorkspaces", "connections"].includes(state.appSettingsSection)) return null;
  if (!state.welcomeOpen && !due) return null;
  const fallback = state.bots.find((b) => !b.hidden && b.chiefOfStaff) ?? state.bots.find((b) => !b.hidden) ?? null;
  const replay = state.welcomeOpen && !due;
  return (
    <WelcomeFlowScreen
      replay={replay}
      onDone={(botId) => {
        setDismissed(true);
        dispatch({ type: "toggleWelcome", open: false });
        const target = botId ?? (replay ? null : fallback?.id);
        if (target) dispatch({ type: "select", id: target });
        if (target && !replay && panelDocks()) dispatch({ type: "toggleSettings", open: true });
        if (target) focusComposerWhenShown();
      }}
    />
  );
}
