import { cloudEngineOf } from "@/lib/remote-desktop";
import { canWorkOnCloud } from "../../../../../../packages/shared/cloud-computer";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveDesktop } from "./live-desktop-module";
import { lastScreen, rememberScreen, SteadyImage } from "./last-screen";
import { phoneApp } from "@/lib/store-app";
import { z } from "zod";
import { ApiError, currentTaskBot, useStore, type Bot } from "@/state/store";
import { pictureOfBotComputer, removeBotComputer, startsNow, useBotComputer, wakeBotComputer, type BotComputer } from "@/state/server-data/bot-computer";
import { AsleepMascot, COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT, COMPUTER_WAKE_BUTTON_CLASS, ComputerWaking } from "./ComputerScreenMascot";
import { takeQueuedComputerWake } from "./computer-wake-queue";
import { startComputerWake, useComputerWake } from "./computer-wake";
import { effectivePlace, personPin, type Place } from "@/lib/place";

import { usePageVisible } from "@/lib/page-visible";
import { listenLiveFrames } from "@/lib/live-events";
import { isRemoteScreenshotContention } from "@/lib/remote-desktop";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { parseComputerHelp, type ComputerControlAction } from "@/lib/computer-control";
import { askForComputerControl, readComputerControl, useComputerTakeover } from "./computer-takeover";
import { placeBlocked, placeFacts, placeViewFor, usePlaceSeat } from "@/lib/place-view";
import { t } from "@/lib/i18n";
import { LocalizedPanelError, panelErrorText } from "@/lib/computer-messages";
import { computerProblem, type ComputerFix } from "@/lib/computer-problem";
import type { LocaleKey } from "@/locales";
import { friendlyError } from "@/lib/plain-error";

type Phase =
  | "checking"
  | "starting"
  | "ready"
  | "vps-unconfigured"
  | "vps-incompatible"
  | "vps-stopped"
  | "local"
  | "auto-unavailable"
  | "browser"
  | "off"
  | "error";

const STARTS_WITHIN_MS = 31_000;
const LIVE_RETRY_MS = [1500, 4000, 10_000, 30_000];

interface Look { phase: Phase; error: Error | string | null }

function lookOf(place: Place | "off" | undefined, computer: BotComputer | null, { whyUnread, isDrawn, tookTooLong }: { whyUnread: Error | null; isDrawn: boolean; tookTooLong: boolean }): Look {
  if (place === "off" || place === "browser" || place === "local") return { phase: place, error: null };
  if (!computer) return whyUnread ? { phase: "error", error: whyUnread } : { phase: "checking", error: null };
  if (place === undefined) return { phase: "auto-unavailable", error: null };
  if (!computer.configured) return { phase: "vps-unconfigured", error: null };
  if (computer.ready) return { phase: "ready", error: null };
  if (computer.updating) return { phase: "starting", error: null };
  if (computer.outdated && computer.container !== "running") return { phase: "vps-stopped", error: null };
  if (computer.managed && computer.container !== "missing" && !computer.imageMatches && !computer.outdated) return { phase: "vps-incompatible", error: computer.problem };
  if (computer.state === "stopped") return { phase: "vps-stopped", error: null };
  if (isDrawn && computer.container === "running") return { phase: "ready", error: null };
  if (startsNow(computer) && !tookTooLong) return { phase: "starting", error: null };
  const canWake = computer.daemonUp && computer.container !== "running";
  return {
    phase: computer.container === "stopped" ? "vps-stopped" : "vps-unconfigured",
    error: canWake ? null : new LocalizedPanelError("computer.err.vpsProblem", computer.problem, "computer.err.vpsNoContainer"),
  };
}

const computerControlSnapshotSchema = z.object({
  held: z.boolean().optional().default(false),
  helpReason: z.string().nullable().optional().default(null),
  help: z.unknown().optional().transform(parseComputerHelp),
  owned: z.boolean().optional(),
}).passthrough();

export function ComputerPanel({
  bot: profileBot,
  visible = true,
  onReport,
}: {
  bot: Bot;
  visible?: boolean;
  onReport?: (report: InlineReport) => void;
}) {
  const { state, dispatch, flushBotPatches } = useStore();
  const liveTask = profileBot.tasks?.find((task) => task.threadId === profileBot.threadId);
  const livePin = personPin(liveTask);
  const livePlace = effectivePlace(livePin ? liveTask : null);
  const threadBot = currentTaskBot(profileBot);
  const connectionKey = `${profileBot.id}:${profileBot.threadId}:${livePlace}:vps:${threadBot.modelSelection.instanceId}:${profileBot.vpsAlias ?? ""}:${profileBot.section ?? ""}:${state.config?.vps?.sshAlias ?? ""}:${state.config?.vps?.mode ?? "shared"}:${state.config?.vps?.independentScreens ?? true}`;
  const bot = threadBot;
  const selectedInstance = state.instances.find(
    (instance) => instance.instanceId === bot.modelSelection.instanceId,
  );
  const enginesUnknown = state.instances.length === 0;
  const cloudSupported = enginesUnknown || canWorkOnCloud(cloudEngineOf(selectedInstance));
  const engineKnown = selectedInstance !== undefined || state.hydrated === true;
  const [savedEdits, setSavedEdits] = useState(0);
  const { computer: answered, isAsking, whyFailed, askAgain } = useBotComputer(livePlace === "auto" || (livePlace === "cloud" && cloudSupported && engineKnown)
    ? { botId: profileBot.id, threadId: profileBot.threadId, savedEdits } : null, connectionKey);
  const [woken, setWoken] = useState<{ insteadOf: BotComputer | null; computer: BotComputer } | null>(null);
  const newestAnswer = useRef(answered);
  newestAnswer.current = answered;
  const vpsStatus = woken && woken.insteadOf === answered ? woken.computer : answered;
  const place = livePlace === "auto" ? vpsStatus?.surface : livePlace;
  const { capabilities } = useDesktopCapabilities();
  const placeSeat = usePlaceSeat(capabilities.host.platform);
  const canManageCloud = placeSeat.role === "admin" && (livePlace === "cloud" || livePlace === "auto");
  const computerStatusCurrent = place === "local" || (place === "cloud" && vpsStatus !== null);
  useEffect(() => {
    let alive = true;
    void flushBotPatches(bot.id).then((saved) => { if (alive && saved) setSavedEdits((times) => times + 1); });
    return () => { alive = false; };
  }, [bot.id, bot.section, bot.vpsAlias, flushBotPatches]);
  const [polledFrame, setPolledFrame] = useState<{ of: string; png: string; mime: string } | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const viewerConnectionKey = `${bot.id}:${bot.threadId}:${place}:vps:${vpsStatus?.resourceKey ?? ""}:${vpsStatus?.viewerKey ?? ""}`;
  const [pending, setPending] = useState<"provision" | "replace" | null>(null);
  const [controlPending, setControlPending] = useState(false);
  const [wakeViewer, setWakeViewer] = useState<string | null>(null);
  const [error, setError] = useState<Error | string | null>(null);
  const [failedWake, setFailedWake] = useState<{ after: BotComputer | null; error: Error | string } | null>(null);
  const wakeKey = `${profileBot.id}:${profileBot.threadId}`;
  const [queuedWake, setQueuedWake] = useState<string | null>(() => takeQueuedComputerWake(profileBot.id) ? wakeKey : null);
  const refocusWake = useRef(false);
  const wakeButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !refocusWake.current) return;
    refocusWake.current = false;
    if (!document.activeElement || document.activeElement === document.body) node.focus({ preventScroll: true });
  }, []);
  const [livePreviewFailed, setLivePreviewFailed] = useState<string | null>(null);
  const [decodedDesktop, setDecodedDesktop] = useState<{ key: string; ready: boolean } | null>(null);
  const [screenAspect, setScreenAspect] = useState(COMPUTER_SCREEN_ASPECT);
  const desktopDecoded = decodedDesktop?.key === viewerConnectionKey && decodedDesktop.ready;
  const starts = vpsStatus !== null && startsNow(vpsStatus) && !vpsStatus.updating;
  const [tookTooLong, setTookTooLong] = useState(false);
  useEffect(() => {
    if (!starts) return setTookTooLong(false);
    const timer = setTimeout(() => setTookTooLong(true), STARTS_WITHIN_MS);
    return () => clearTimeout(timer);
  }, [starts]);
  const mayBeCloud = place === "cloud" || place === undefined;
  const look: Look = mayBeCloud && pending === "provision" ? { phase: "starting", error: null }
    : mayBeCloud && failedWake && failedWake.after === answered ? { phase: "error", error: failedWake.error }
    : place === "cloud" && !cloudSupported ? { phase: "error", error: null }
    : lookOf(place, vpsStatus, { whyUnread: whyFailed, isDrawn: desktopDecoded, tookTooLong });
  const { phase } = look;
  const errorText = panelErrorText(error ?? look.error ?? whyFailed);
  const cloudPreviewReady = computerStatusCurrent && place === "cloud" && phase === "ready";
  const liveRetries = useRef(0);
  useEffect(() => { if (desktopDecoded) { liveRetries.current = 0; setError(null); } }, [desktopDecoded]);
  useEffect(() => {
    if (livePreviewFailed === null || livePreviewFailed !== viewerConnectionKey) return;
    const wait = LIVE_RETRY_MS[Math.min(liveRetries.current, LIVE_RETRY_MS.length - 1)];
    liveRetries.current += 1;
    const timer = setTimeout(() => setLivePreviewFailed(null), wait);
    return () => clearTimeout(timer);
  }, [livePreviewFailed, viewerConnectionKey]);
  const computerAction = useRef<AbortController | null>(null);
  useEffect(() => () => computerAction.current?.abort(), [connectionKey]);
  useEffect(() => { setError(null); setFailedWake(null); }, [connectionKey]);
  const requestedSignIn = state.signInFocus?.botId === bot.id ? state.signInFocus : undefined;
  useEffect(() => {
    if (!requestedSignIn || requestedSignIn.consumed || requestedSignIn.place === "browser") return;
    dispatch({ type: "signInFocusConsumed", requestId: requestedSignIn.requestId });
  }, [dispatch, requestedSignIn]);

  const control = state.computerControl[bot.id] ?? { held: false, helpReason: null };
  const showControl = useCallback((raw: unknown) => {
    const snap = computerControlSnapshotSchema.parse(raw);
    dispatch({ type: "computerControl", botId: bot.id, held: snap.held, helpReason: snap.helpReason, help: snap.help });
    return snap;
  }, [bot.id, dispatch]);
  const requestControl = useCallback(async (action: ComputerControlAction, controlLeaseId?: string, cid?: string) => {
    return showControl(await askForComputerControl(bot.id, action, controlLeaseId, cid));
  }, [bot.id, showControl]);
  const wakingHere = wakeViewer === viewerConnectionKey && pending === "provision" && place === "cloud" && !vpsStatus?.sharedComputer;
  const liveTarget = !computerStatusCurrent ? null
    : cloudPreviewReady || wakingHere ? `vps/${bot.id}` : null;
  const windowVisible = usePageVisible();
  const pageVisible = windowVisible && visible;
  const viewerCode = useLiveDesktop(Boolean(liveTarget) || place === "cloud");
  const viewerLoads = viewerCode.kind !== "failed";
  const livePreview = Boolean(liveTarget) && viewerLoads && livePreviewFailed !== viewerConnectionKey && pageVisible;
  const takeover = useComputerTakeover({
    botId: bot.id, session: viewerConnectionKey, held: control.held, request: requestControl,
  });
  const liveHere = takeover.here && Boolean(liveTarget) && viewerLoads;

  const lastLiveAt = useRef(0);
  const previewBusy = useRef(bot.busy);
  useEffect(() => { previewBusy.current = bot.busy; }, [bot.busy]);
  useEffect(() => {
    lastLiveAt.current = 0;
    if (!cloudPreviewReady) return;
    return listenLiveFrames({ screens: true,
      onFrame: (frame) => {
        if (frame.kind !== "screen" || frame.botId !== bot.id || frame.threadId !== bot.threadId) return;
        lastLiveAt.current = Date.now();
        setPolledFrame({ of: connectionKey, png: frame.png, mime: frame.mime ?? "image/png" });
        setPreviewError(false);
      },
    });
  }, [cloudPreviewReady, bot.id, bot.threadId, connectionKey]);

  useEffect(() => {
    if (!cloudPreviewReady || liveHere || livePreview || !pageVisible || pending || controlPending) return;
    let inFlight = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let contentionSince: number | null = null;
    const controller = new AbortController();
    setPreviewError(false);
    const shoot = async () => {
      if (inFlight || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (previewBusy.current ? 4000 : 30_000))) return;
      if (previewBusy.current && Date.now() - lastLiveAt.current < 10_000) return;
      inFlight = true;
      retryDelay = null;
      const startedAt = Date.now();
      try {
        const { png, format } = await pictureOfBotComputer(bot.id, bot.threadId, controller.signal);
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (typeof png !== "string" || !png.trim()) throw new LocalizedPanelError("computer.err.emptyFrame");
          setPolledFrame({ of: connectionKey, png, mime: format === "jpeg" ? "image/jpeg" : "image/png" });
          setPreviewError(false);
          contentionSince = null;
        }
      } catch (e) {
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (e instanceof ApiError && isRemoteScreenshotContention(e)) {
            retryDelay = 1000;
            contentionSince ??= Date.now();
            setPreviewError(Date.now() - contentionSince >= 10_000);
          } else {
            contentionSince = null;
            setPreviewError(true);
          }
        }
      } finally {
        inFlight = false;
        lastAttemptAt = Date.now();
      }
    };
    void shoot();
    const timer = setInterval(shoot, 1000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [cloudPreviewReady, bot.id, bot.threadId, connectionKey, liveHere, livePreview, pageVisible, pending, controlPending]);

  const frameSrc = computerStatusCurrent && (cloudPreviewReady || (place === "cloud" && phase === "starting"))
    ? polledFrame?.of === connectionKey && `data:${polledFrame.mime};base64,${polledFrame.png}` || null
    : null;
  const phone = phoneApp();
  useEffect(() => { if (phone) rememberScreen(bot.id, bot.threadId, frameSrc); }, [phone, bot.id, bot.threadId, frameSrc]);
  const picture = frameSrc ?? (phone && computerStatusCurrent && cloudPreviewReady ? lastScreen(bot.id, bot.threadId) : null);

  useEffect(() => {
    let alive = true;
    readComputerControl(bot.id)
      .then((raw) => { if (alive) showControl(raw); })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id]);

  const takeControl = async () => {
    if (!liveTarget) return;
    if (!desktopDecoded) { setLivePreviewFailed(null); return; }
    if (takeover.here) return takeover.setExpanded(true);
    setLivePreviewFailed(null);
    setControlPending(true);
    setError(null);
    try {
      await takeover.take(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause : String(cause));
    } finally {
      setControlPending(false);
    }
  };

  const desktopUnreachable = () => {
    setDecodedDesktop(null);
    setLivePreviewFailed(viewerConnectionKey);
    void askAgain();
    if (takeover.here) {
      takeover.leave();
      setError(new LocalizedPanelError("computer.err.openDesktop"));
    }
  };

  const handBack = async (keepExpanded = false) => {
    setError(null);
    await takeover.handBack(keepExpanded).catch((cause) => setError(cause instanceof Error ? cause : String(cause)));
  };

  const wakeCloudComputer = () => {
    if (computerAction.current) return;
    void follow(startComputerWake(wakeKey, viewerConnectionKey, () => wakeBotComputer(bot.id, bot.threadId)), new AbortController(), viewerConnectionKey);
  };

  const follow = (request: Promise<BotComputer>, controller: AbortController, viewer: string) => {
    computerAction.current = controller;
    setWakeViewer(viewer);
    setFailedWake(null);
    setLivePreviewFailed(null);
    setPending("provision");
    setError(null);
    return request
      .then((result) => {
        if (controller.signal.aborted) return;
        setWoken({ insteadOf: newestAnswer.current, computer: result });
        if (result.ready) return;
        setFailedWake({ after: newestAnswer.current, error: result.problem ?? new LocalizedPanelError("computer.err.vpsNotReady") });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setFailedWake({ after: newestAnswer.current, error: e.message });
      })
      .finally(() => {
        if (computerAction.current === controller) { computerAction.current = null; setPending(null); }
      });
  };

  const replaceComputer = async () => {
    if (computerAction.current) return;
    const controller = new AbortController();
    computerAction.current = controller;
    setPending("replace");
    setError(null);
    try {
      await removeBotComputer(bot.id, bot.threadId);
    } catch (e) {
      if (!controller.signal.aborted) setFailedWake({ after: newestAnswer.current, error: friendlyError(e) });
      return;
    } finally {
      if (computerAction.current === controller) { computerAction.current = null; setPending(null); }
    }
    if (!controller.signal.aborted) wakeCloudComputer();
  };

  const openConnectionSettings = () => dispatch({ type: "toggleAppSettings", open: true, section: "computer" });

  const cloudView = placeViewFor({
    ...placeFacts({
      bot, place: "cloud", seat: placeSeat, config: state.config, instances: state.instances,
      computer: !computerStatusCurrent ? undefined
        : phase === "starting" ? "starting" : phase === "ready" ? "on"
          : phase === "vps-stopped" ? "asleep" : vpsStatus?.container === "missing" ? "none" : undefined,
    }),
    ...(vpsStatus ? { vpsConfigured: vpsStatus.configured } : {}),
  });
  const screenLine = phase === "ready" ? t("computer.waitingFrame")
    : phase === "vps-incompatible" ? t("computer.phase.vpsIncompatible")
    : phase === "vps-unconfigured" || (place === "cloud" && placeBlocked(cloudView)) ? cloudView.line
    : phase === "off" ? t("botPanel.ui.placeViewOffShort")
    : t("computer.phase.error");

  const wakeOnWay = useComputerWake(wakeKey);
  useEffect(() => {
    if (!wakeOnWay || wakeOnWay.settled) return;
    if (computerAction.current && !computerAction.current.signal.aborted) return;
    void follow(wakeOnWay.promise as Promise<BotComputer>, new AbortController(), wakeOnWay.viewer);
  }, [wakeOnWay, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const wakeCloud = canManageCloud && vpsStatus?.configured && (phase === "vps-stopped" || phase === "vps-unconfigured" || phase === "error");
  useEffect(() => {
    if (queuedWake === null) return;
    if (queuedWake !== wakeKey) return setQueuedWake(null);
    if (phase === "checking" || isAsking || pending !== null) return;
    setQueuedWake(null);
    if (wakeCloud) wakeCloudComputer();
  });

  const updatingComputer = Boolean(vpsStatus?.updating);
  const wakingView = (cover = false) => <ComputerWaking bot={bot} cover={cover} updating={updatingComputer} />;
  const LiveDesktop = viewerCode.kind === "ready" ? viewerCode.LiveDesktop : null;
  const remoteFrame = (liveHere || livePreview) && liveTarget ? !LiveDesktop ? <span data-live-desktop-loading="" /> : (
        <LiveDesktop key={viewerConnectionKey} waking={(expanded) => (expanded ? wakingView(true) : null)} onScreenSize={(width, height) => setScreenAspect(width / height)}
          target={liveTarget} threadId={bot.threadId} botId={bot.id} bot={profileBot} name={bot.name} poster={picture} viewOnly={!liveHere} wake={wakingHere} taking={controlPending} asked={Boolean(control.helpReason)}
          expanded={takeover.expanded} onExpandedChange={(expanded) => {
            if (!expanded && takeover.here) void handBack(); else takeover.setExpanded(expanded);
          }}
          onOpenPreview={() => takeover.setExpanded(true)}
          onHandBack={() => void handBack(true)} handingBack={takeover.handingBack}
          onUnreachable={desktopUnreachable}
          onReadyChange={(ready) => setDecodedDesktop({ key: viewerConnectionKey, ready })}
          onTakeControl={() => void takeControl()}
        />
  ) : null;

  const lookAgain = () => { setError(null); setFailedWake(null); void askAgain(); };
  const wakeQueued = queuedWake === wakeKey;
  const checking = phase === "checking" && pending === null;
  const waking = pending === "provision" || pending === "replace" || phase === "starting" || wakeQueued;
  const problem = phase === "vps-stopped" || phase === "vps-unconfigured" || waking ? null
    : computerProblem({ phase, failed: Boolean(errorText), vps: vpsStatus })
      ?? (errorText ? { line: "computer.problem.failed" as const, fix: "retry" as const } : null);
  const fix = (kind: ComputerFix) => {
    if (kind === "replace") void replaceComputer();
    else if (kind === "settings") openConnectionSettings();
    else if (wakeCloud) wakeCloudComputer();
    else lookAgain();
  };
  const noComputer = phase === "browser" || phase === "local" || phase === "auto-unavailable" || phase === "off";
  if (noComputer && !remoteFrame) {
    return onReport ? <InlineReporter stage="asleep" detail={null} noComputer onReport={onReport} /> : null;
  }
  const needsAdmin = placeSeat.role !== "admin" && (phase === "vps-stopped" || phase === "vps-unconfigured" || phase === "vps-incompatible");
  const wake = () => {
    if (checking) setQueuedWake(wakeKey);
    else if (wakeCloud) wakeCloudComputer();
    else if (phase === "vps-incompatible" && problem) fix(problem.fix);
    else if (phase === "vps-unconfigured") openConnectionSettings();
    else lookAgain();
  };
  const frameActionLabel = waking ? t("computer.wakingUp") : checking || wakeCloud ? t("botPanel.screen.wake")
    : needsAdmin ? t("place.askAdmin")
    : phase === "vps-incompatible" && problem ? t(problem.line, { name: bot.name }) : screenLine;
  const frame = remoteFrame ?? (!waking && picture ? phone
      ? <SteadyImage src={picture} alt={t("computer.screenOf", { name: bot.name })} className="absolute inset-0 size-full object-contain" />
      : <img src={picture} alt={t("computer.screenOf", { name: bot.name })} className="absolute inset-0 size-full object-contain" /> : null);
  const pictureOnWay = !frame && !waking && cloudPreviewReady && !previewError;
  const stage = remoteFrame ? desktopDecoded ? "screen" : "loading" : frame ? "screen" : waking || pictureOnWay ? "loading" : phase === "off" ? "off" : "asleep";
  const wakeRequested = !frame && (waking || pictureOnWay);
  const wakingShown = wakeRequested || Boolean(remoteFrame && !desktopDecoded && !takeover.expanded && !(phone && picture));
  return (
    <div data-inline-computer="" data-stage={stage}>
      <div data-panel-screen="" aria-busy={stage === "loading" || undefined} className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(screenAspect) }}>
        {wakeRequested ? null : frame ?? (
          <Pressable ref={wakeButton} data-panel-action="open-computer" data-stage={stage} onClick={(event) => { refocusWake.current = document.activeElement === event.currentTarget; wake(); }} disabled={waking || phase === "off" || needsAdmin || (phase === "error" && !vpsStatus?.configured)}
            aria-label={frameActionLabel}
            className={COMPUTER_WAKE_BUTTON_CLASS}>
            <AsleepMascot bot={bot} />
            <span className="max-w-[80%] font-medium text-ink">{needsAdmin ? frameActionLabel : checking || phase === "vps-stopped" ? t("botPanel.screen.resting") : frameActionLabel}</span>
          </Pressable>
        )}
        {wakingShown ? wakingView() : null}
      </div>
      {problem && <ProblemLine problem={problem} name={bot.name} lineShown={phase === "vps-incompatible" && !frame} disabled={needsAdmin} onFix={() => fix(problem.fix)} />}
      {onReport && <InlineReporter stage={stage} detail={phase === "vps-incompatible" ? null : errorText || null} noComputer={false} onReport={onReport} />}
    </div>
  );
}

export interface InlineReport { stage: "screen" | "loading" | "asleep" | "off"; detail: string | null; noComputer: boolean }

function InlineReporter({ stage, detail, noComputer, onReport }: InlineReport & { onReport: (report: InlineReport) => void }) {
  useEffect(() => { onReport({ stage, detail, noComputer }); }, [stage, detail, noComputer, onReport]);
  return null;
}

const FIX_LABEL: Record<ComputerFix, LocaleKey> = { replace: "computer.problem.update", retry: "botPanel.ui.commonTryAgain", settings: "computer.problem.openSettings" };

function ProblemLine({ problem, name, lineShown, disabled, onFix }: {
  problem: NonNullable<ReturnType<typeof computerProblem>>; name: string; lineShown: boolean; disabled: boolean; onFix: () => void;
}) {
  return (
    <div role="alert" data-panel-problem={problem.fix} className="mt-1.5 flex min-h-7 items-center gap-2 px-1">
      <span className="min-w-0 flex-1 text-[12px] leading-4 text-ink/[0.68]">
        {lineShown ? null : t(problem.line, { name })}
      </span>
      <Button size="row" data-panel-action="fix" disabled={disabled} onClick={onFix}>{t(FIX_LABEL[problem.fix])}</Button>
    </div>
  );
}
