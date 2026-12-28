// The chat gallery: the real ChatView, against the disposable fixture server, showing one scenario's transcript
// (?scenario=, ?skin=). Served only by scripts/testing/chat-gallery.e2e.test.ts; window.__galleryAudit runs the check.
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChatView } from "../../apps/web/src/components/organisms/chat/ChatView";
import { ConnectAppsHost, useConnectApps } from "../../apps/web/src/components/organisms/connect-apps";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/organisms/app-frame/DesktopCapabilities";
import { StoreProvider, useStore, type Bot } from "../../apps/web/src/state/store";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { cancelAppSignIn } from "../../apps/web/src/lib/app-sign-in";
import { SCENARIOS } from "./chat-gallery/fixtures";
import { liveEvents } from "./chat-gallery/advanced-fixtures";
import { noteTurnEvent } from "../../apps/web/src/state/turn-status";
import { auditLayout } from "./chat-gallery/layout-audit";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

const params = new URLSearchParams(location.search);
const scenario = SCENARIOS.find((one) => one.id === params.get("scenario")) ?? SCENARIOS[0]!;
const skin = SKINS.find((one) => one.id === params.get("skin"))?.id ?? "grok";
setEmailGateDone("skipped");
cancelAppSignIn();
applySkin(skin);
Object.assign(window, { __galleryAudit: auditLayout });

/** A running turn, on the bot and on its open thread's task, which is what the chat reads. */
function busyTurn(bot: Bot, turnStartedAt: number): Partial<Bot> {
  return { turnStartedAt, tasks: bot.tasks?.map((task) => task.threadId === bot.threadId ? { ...task, busy: true, activity: "working" as const, turnStartedAt } : task) };
}

function Gallery() {
  const { state } = useStore();
  const base = state.bots.find((one) => one.name === "Pepper") ?? state.bots[0];
  // ?churn=1: the same transcript handed over again with new ids a few times, as a reload that re-keys every row would
  const [round, setRound] = useState(0);
  const churn = params.has("churn");
  useEffect(() => {
    if (!churn || round >= 3) return;
    const timer = setTimeout(() => setRound((value) => value + 1), 400);
    return () => clearTimeout(timer);
  }, [churn, round]);
  const all = useMemo(() => {
    const messages = base ? scenario.messages(base.id, base.threadId) : [];
    return messages;
  }, [base?.id, round]);
  // ?arrive=1: the chat opens on the first rows, then the rest land one by one while it follows, as a live turn's do
  const live = params.has("arrive") || Boolean(scenario.stream);
  const [count, setCount] = useState(live ? 2 : Infinity);
  useEffect(() => {
    if (!live || !all.length || count >= all.length) return;
    const timer = setTimeout(() => setCount((value) => value + 1), scenario.stream ? Number(params.get("arriveMs") ?? 900) : 350);
    return () => clearTimeout(timer);
  }, [live, all.length, count]);
  const streaming = Boolean(scenario.stream) && count < all.length;
  const messages = useMemo(() => all.slice(0, count).map((one, index, shown) =>
    streaming && index === shown.length - 1 && one.tool ? { ...one, tool: { name: one.tool.name, input: one.tool.input } } : one), [all, count, streaming]);
  const busy = (scenario.busy ?? false) || streaming;
  const bot = useMemo(() => base && { ...base, messages, hasMore: false, transcriptLoaded: true, busy,
    ...(busy ? busyTurn(base, messages.findLast((one) => one.role === "user")?.at ?? Date.now()) : {}) }, [base, messages, busy]);
  useEffect(() => {
    if (!scenario.live || !base) return;
    for (const event of liveEvents(base.threadId)) noteTurnEvent(event);
  }, [base?.threadId]);
  const [opened, setOpened] = useState(!scenario.unfolded);
  useEffect(() => {
    if (opened || !all.length) return;
    const timer = setTimeout(() => {
      for (const chip of document.querySelectorAll<HTMLButtonElement>('[data-event-line] button[aria-expanded="false"], [data-ask-card="settled"] button[aria-expanded="false"]')) chip.click();
      setOpened(true);
    }, 200);
    return () => clearTimeout(timer);
  }, [opened, all.length]);
  if (!bot) return <p data-gallery-waiting="">Waiting for the fixture's bot</p>;
  const done = count >= all.length && (!churn || round >= 3) && opened;
  return <div data-gallery-ready={done ? scenario.id : undefined} className="flex h-dvh flex-col bg-app text-ink"><div className="min-h-0 flex-1"><ChatView bot={bot} /></div></div>;
}

function AppsWindow() {
  return useConnectApps().open ? <ConnectAppsHost /> : null;
}

function SettingsOpenings() {
  const { state, dispatch } = useStore();
  const [openings, setOpenings] = useState(0);
  useEffect(() => {
    if (!state.appSettingsOpen) return;
    setOpenings((before) => before + 1);
    dispatch({ type: "toggleAppSettings", open: false });
  }, [state.appSettingsOpen, dispatch]);
  return <output hidden data-settings-openings={openings} />;
}

createRoot(document.getElementById("root")!).render(<DesktopCapabilitiesProvider><StoreProvider><Gallery /><AppsWindow /><SettingsOpenings /></StoreProvider></DesktopCapabilitiesProvider>);
