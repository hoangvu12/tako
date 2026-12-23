import { trailHeaders } from "@/lib/trail";
import { cloudEngineOf } from "@/lib/remote-desktop";
import { canWorkOnCloud } from "../../../../packages/shared/cloud-computer";
import { viewerTargetId } from "../../../../packages/shared/desktop-viewer";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveDesktop } from "./live-desktop-module";
import { lastScreen, rememberScreen, SteadyImage } from "./bot-panel/last-screen";
import { phoneApp } from "@/lib/store-app";
import { confirmWithSystem } from "@/lib/system-dialog";
import { z } from "zod";
import { waitForLocalVmReady } from "@/lib/local-vm-readiness";
import { api, ApiError, currentTaskBot, useStore, type Bot } from "@/state/store";
import { AsleepMascot, COMPUTER_FRAME_CLASS, COMPUTER_SCREEN_ASPECT, COMPUTER_WAKE_BUTTON_CLASS, ComputerWaking } from "./bot-panel/ComputerScreenMascot";
import { takeQueuedComputerWake } from "./bot-panel/computer-wake-queue";
import { startComputerWake, useComputerWake } from "./bot-panel/computer-wake";
import { effectivePlace, personPin } from "@/lib/place";
import type { CloudBackend } from "../../../../packages/shared/wire";

import { usePageVisible } from "@/lib/page-visible";
import { listenLiveFrames } from "@/lib/live-events";
import { isRemoteScreenshotContention } from "@/lib/remote-desktop";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { parseComputerHelp, type ComputerControlAction } from "@/lib/computer-control";
import { useComputerTakeover } from "./computer-takeover";
import {
  persistedComputerSelectionMatches,
  shouldPollCloudPreview,
} from "@/lib/local-computer";
import { placeBlocked, placeFacts, placeViewFor, usePlaceSeat } from "@/lib/place-view";
import { t } from "@/lib/i18n";
import { LocalizedPanelError, panelErrorText } from "@/lib/computer-messages";
import { computerProblem, type ComputerFix } from "@/lib/computer-problem";
import type { LocaleKey } from "@/locales";
import { smallButtonCls } from "./ui/GrokDialog";
import { friendlyError } from "@/lib/plain-error";

interface VpsComputerStatus {
  configured: boolean;
  daemonUp?: boolean;
  desktop?: "cua" | "bot-desktop";
  imageMatches: boolean;
  managed: boolean;
  container: "running" | "stopped" | "missing";
  ready: boolean;
  problem: string | null;
  resourceKey?: string;
  viewerKey?: string;
  state?: "starting" | "ready" | "stopped";
  teamComputer?: { id: string; name: string; section?: string; scope?: "workspace" };
  /** an older desktop: it runs as it is until its update is ready, then updates itself in the background */
  outdated?: boolean;
  updating?: boolean;
}

type Phase =
  | "checking"
  | "starting"
  | "ready"
  | "vm"
  | "vm-unavailable"
  | "vps-unconfigured"
  | "vps-incompatible"
  | "vps-stopped"
  | "local"
  | "auto-unavailable"
  | "browser"
  | "off"
  | "error";

interface LocalVmStatus {
  resumable?: boolean;
  stop_reason?: "idle" | null;
  mode: "shared" | "per-bot" | "pool";
  max_instances: number;
  image: boolean;
  create_supported: boolean;
  container: "running" | "stopped" | "missing";
  imageMatches: boolean;
  managed: boolean;
  network: "loopback" | "unsafe" | "unknown";
  security: "hardened" | "unsafe" | "unknown";
  persistence: "durable" | "unsafe" | "unknown";
  desktopReady: boolean;
  ready: boolean;
  problem: string | null;
  viewer_url: string;
  target_key: string;
}

/** Readiness checks while a cloud computer starts: twenty quick ones, then every two seconds, about half a minute. */
const STARTING_POLLS = 33;
const LIVE_RETRY_MS = [1500, 4000, 10_000, 30_000];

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
  /** The screen's stage and the server's own words for a problem, for the tab's status and its Advanced. */
  onReport?: (report: InlineReport) => void;
}) {
  const { state, dispatch, flushBotPatches } = useStore();
  const liveTask = profileBot.tasks?.find((task) => task.threadId === profileBot.threadId);
  const livePin = personPin(liveTask);
  // a place Auto picked for an earlier turn is not a pin: the panel still shows what Auto would use now
  const livePlace = effectivePlace(profileBot, livePin ? liveTask : null);
  const threadBot = currentTaskBot(profileBot);
  const connectionKey = `${profileBot.id}:${profileBot.threadId}:${livePlace}:vps:${threadBot.modelSelection.instanceId}:${profileBot.vpsAlias ?? ""}:${profileBot.section ?? ""}:${state.config?.vps?.sshAlias ?? ""}:${state.config?.vps?.mode ?? "shared"}:${state.config?.vps?.independentScreens ?? true}`;
  const [autoSurface, setAutoSurface] = useState<{ key: string; surface: Bot["computer"]; revision: number; status?: VpsComputerStatus } | null>(null);
  const autoSurfaceCurrent = autoSurface?.key === connectionKey;
  const surfaceReady = livePlace !== "auto" || autoSurfaceCurrent;
  const bot = { ...threadBot, computer: livePlace === "auto"
    ? autoSurfaceCurrent ? autoSurface.surface : undefined : livePlace };
  const threadPath = useCallback((suffix: string) =>
    `/api/bots/${profileBot.id}/${suffix}?threadId=${encodeURIComponent(profileBot.threadId)}`,
  [profileBot.id, profileBot.threadId]);
  const { capabilities } = useDesktopCapabilities();
  const placeSeat = usePlaceSeat(capabilities.host.platform);
  const canManageCloud = placeSeat.role === "admin" && (livePlace === "cloud" || livePlace === "auto");
  const canManageVm = placeSeat.role === "admin" && profileBot.computer === "vm" && livePlace === "vm";
  const [phase, setPhase] = useState<Phase>("checking");
  const [persistedComputerSelection, setPersistedComputerSelection] = useState<{
    botId: string;
    computer: Bot["computer"];
    cloudBackend: CloudBackend;
    section: string;
  } | null>(null);
  const [resolvedComputerSelection, setResolvedComputerSelection] = useState<{
    botId: string;
    threadId: string;
    computer: Bot["computer"];
    cloudBackend: CloudBackend;
  } | null>(null);
  const cloudBackend: CloudBackend = "vps";
  const computerSelectionPersisted = Boolean(
    persistedComputerSelection
      && persistedComputerSelection.botId === bot.id
      && persistedComputerSelection.computer === profileBot.computer
      && persistedComputerSelection.cloudBackend === cloudBackend
      && persistedComputerSelection.section === (bot.section?.trim() ?? ""),
  );
  const computerStatusCurrent = Boolean(
    resolvedComputerSelection
      && resolvedComputerSelection.botId === bot.id
      && resolvedComputerSelection.threadId === bot.threadId
      && resolvedComputerSelection.computer === bot.computer
      && resolvedComputerSelection.cloudBackend === cloudBackend,
  );
  const cloudPreviewReady = computerStatusCurrent && shouldPollCloudPreview({
    computer: bot.computer,
    cloudBackend,
    phase,
    botId: bot.id,
    resolvedBotId: resolvedComputerSelection?.botId ?? null,
    resolvedComputer: resolvedComputerSelection?.computer ?? null,
    resolvedCloudBackend: resolvedComputerSelection?.cloudBackend ?? null,
  });
  const chooseItsComputer = useCallback(() => {
    // Clear in the same render as the optimistic profile change; the resolving effect waits for its PATCH.
    setResolvedComputerSelection(null);
    setPhase("checking");
    dispatch({ type: "updateBot", botId: bot.id, patch: { computer: null } });
  }, [bot.id, dispatch]);
  useEffect(() => {
    let alive = true;
    setPersistedComputerSelection(null);
    void flushBotPatches(bot.id).then((persistedBot) => {
      if (!alive) return;
      if (persistedBot && !persistedComputerSelectionMatches({
        computer: profileBot.computer,
        cloudBackend,
        persistedBot,
      })) return;
      if (persistedBot && (persistedBot.section?.trim() ?? "") !== (bot.section?.trim() ?? "")) return;
      setPersistedComputerSelection({
        botId: bot.id,
        computer: profileBot.computer,
        cloudBackend,
        section: bot.section?.trim() ?? "",
      });
    });
    return () => {
      alive = false;
    };
  }, [bot.id, profileBot.computer, bot.section, cloudBackend, flushBotPatches]);
  const [containerState, setContainerState] = useState<string | null>(null);
  const [polledFrame, setPolledFrame] = useState<{ png: string; mime: string } | null>(null);
  const [previewError, setPreviewError] = useState<Error | string | null>(null);
  const [vmFrame, setVmFrame] = useState<string | null>(null);
  const [vmStatus, setVmStatus] = useState<LocalVmStatus | null>(null);
  const [vpsStatus, setVpsStatus] = useState<VpsComputerStatus | null>(null);
  const viewerConnectionKey = `${bot.id}:${bot.threadId}:${bot.computer}:vps:${vpsStatus?.resourceKey ?? ""}:${vpsStatus?.viewerKey ?? ""}`;
  const [pending, setPending] = useState<
    "provision" | "replace" | "vm-start" | null
  >(null);
  const [controlPending, setControlPending] = useState(false);
  // the person woke this computer: its picture is asked for beside the wake, keyed to the conversation it began in
  const [wakeViewer, setWakeViewer] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [error, setError] = useState<Error | string | null>(null);
  const errorText = panelErrorText(error);
  // the card wakes from its first frame: a click before the status (or this code) arrived waits here for it
  const wakeKey = `${profileBot.id}:${profileBot.threadId}`;
  const [queuedWake, setQueuedWake] = useState<string | null>(() => takeQueuedComputerWake(profileBot.id) ? wakeKey : null);
  // the wake button leaves while a wake waits and a new one comes back if it never woke: the keyboard goes back onto it
  const refocusWake = useRef(false);
  const wakeButton = useCallback((node: HTMLButtonElement | null) => {
    if (!node || !refocusWake.current) return;
    refocusWake.current = false;
    if (!document.activeElement || document.activeElement === document.body) node.focus({ preventScroll: true });
  }, []);
  const [retry, setRetry] = useState(0);
  const [livePreviewFailed, setLivePreviewFailed] = useState<string | null>(null);
  const [decodedDesktop, setDecodedDesktop] = useState<{ key: string; ready: boolean } | null>(null);
  const [screenAspect, setScreenAspect] = useState(COMPUTER_SCREEN_ASPECT);
  const desktopDecoded = decodedDesktop?.key === viewerConnectionKey && decodedDesktop.ready;
  const liveDesktopShown = useRef(desktopDecoded);
  liveDesktopShown.current = desktopDecoded;
  // a dropped live watch comes back by itself, sooner after a blip and less often while it stays down
  const liveRetries = useRef(0);
  useEffect(() => { if (desktopDecoded) liveRetries.current = 0; }, [desktopDecoded]);
  useEffect(() => {
    if (livePreviewFailed === null || livePreviewFailed !== viewerConnectionKey) return;
    const wait = LIVE_RETRY_MS[Math.min(liveRetries.current, LIVE_RETRY_MS.length - 1)];
    liveRetries.current += 1;
    const timer = setTimeout(() => setLivePreviewFailed(null), wait);
    return () => clearTimeout(timer);
  }, [livePreviewFailed, viewerConnectionKey]);
  const lastStatusTarget = useRef<string | null>(null);
  const vpsReadinessAttempts = useRef(0);
  const computerAction = useRef<AbortController | null>(null);
  useEffect(() => () => computerAction.current?.abort(), [connectionKey, profileBot.vpsAlias, profileBot.section]);
  // Auto is the server's decision: never guess host-vs-cloud from desktop capabilities.
  useEffect(() => {
    if (livePlace !== "auto" || !computerSelectionPersisted) return;
    const controller = new AbortController();
    void api(threadPath("computer"), { signal: controller.signal }).then((status) => {
      if (controller.signal.aborted) return;
      const surface = status.surface;
      setAutoSurface({ key: connectionKey, revision: retry, surface:
        surface === "cloud" || surface === "vm" || surface === "local" || surface === "browser" || surface === "off"
          ? surface : undefined, ...(surface === "cloud" && typeof status.ready === "boolean" ? { status } : {}) });
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause : String(cause));
      setPhase("error");
    });
    return () => controller.abort();
  }, [connectionKey, livePlace, computerSelectionPersisted, threadPath, retry]);
  const vmResumable = phase === "vm-unavailable" && vmStatus?.resumable === true;
  const vmReadinessAttempts = useRef(0);
  const vmActionController = useRef<AbortController | null>(null);
  useEffect(() => {
    if (vmActionController.current?.signal.aborted) {
      vmActionController.current = null;
      setPending(null);
    }
    return () => { vmActionController.current?.abort(); };
  }, [bot.id, bot.threadId, bot.computer]);
  const selectedInstance = state.instances.find(
    (instance) => instance.instanceId === bot.modelSelection.instanceId,
  );
  const requestedSignIn = state.signInFocus?.botId === bot.id ? state.signInFocus : undefined;
  useEffect(() => {
    if (!requestedSignIn || requestedSignIn.consumed || requestedSignIn.place === "browser") return;
    dispatch({ type: "signInFocusConsumed", requestId: requestedSignIn.requestId });
  }, [dispatch, requestedSignIn]);

  useEffect(() => {
    let alive = true;
    const dv = window.duskDesktop?.desktopViewer;
    if (dv?.currentState) {
      void dv
        .currentState()
        .then((s) => {
          if (alive) setViewerOpen(s.open && s.contextId === bot.id);
        })
        .catch(() => {});
    }
    const off = dv?.onState((viewer) => {
      if (viewer.contextId === bot.id) setViewerOpen(viewer.open);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [bot.id]);

  useEffect(() => {
    vmReadinessAttempts.current = 0;
  }, [bot.id, bot.computer]);
  const vmSupported = Boolean(
    selectedInstance?.snapshot.state === "available" &&
      selectedInstance.capabilities?.computerMcp,
  );
  const cloudSupported = canWorkOnCloud(cloudEngineOf(selectedInstance));
  useEffect(() => {
    let alive = true;
    const target = `${connectionKey}:${bot.vpsAlias ?? ""}:${bot.section ?? ""}:${state.config?.vps?.sshAlias ?? ""}`;
    if (lastStatusTarget.current !== target) {
      lastStatusTarget.current = target;
      vpsReadinessAttempts.current = 0;
      setResolvedComputerSelection(null);
      setPhase("checking");
      setPolledFrame(null);
      setPreviewError(null);
      setVmFrame(null);
      setVmStatus(null);
      setVpsStatus(null);
      setError(null);
    }
    // The selection may be optimistic: never let it choose a provider until the PATCH confirms server state.
    if (!computerSelectionPersisted || !surfaceReady) return;
    if (livePlace === "auto" && autoSurfaceCurrent && autoSurface.revision !== retry) return;
    if (bot.computer === undefined) {
      setPhase("auto-unavailable");
      return;
    }

    if (bot.computer === "off") {
      setPhase("off");
      return;
    }
    if (bot.computer === "browser") {
      setPhase("browser");
      return;
    }
    if (bot.computer === "local") {
      setPhase("local");
      setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
      return;
    }
    if (!selectedInstance && !state.hydrated) { setPhase("checking"); return; }
    if (bot.computer === "vm") {
      if (!vmSupported) {
        setError(new LocalizedPanelError("computer.err.vmEngine"));
        setPhase("vm-unavailable");
        return;
      }
      let retryTimer: number | undefined;
      api(threadPath("local-computer"))
        .then((rawStatus) => {
          if (!alive) return;
          const status: LocalVmStatus = rawStatus;
          setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
          setVmStatus(status);
          if (status.ready) {
            vmReadinessAttempts.current = 0;
            setPhase("vm");
          } else if (
            status.container === "running" &&
            status.imageMatches &&
            status.managed &&
            status.network === "loopback" &&
            status.security === "hardened" &&
            status.persistence === "durable" &&
            !status.desktopReady &&
            vmReadinessAttempts.current < 15
          ) {
            vmReadinessAttempts.current += 1;
            setError(null);
            setPhase("checking");
            retryTimer = window.setTimeout(() => setRetry((n) => n + 1), 2000);
          }
          else {
            const canCreateHere =
              status.mode === "per-bot" &&
              status.container === "missing" &&
              status.image &&
              status.create_supported;
            setError(canCreateHere || status.resumable ? null : new LocalizedPanelError(
              "computer.err.vmOpenSettings", status.problem, "computer.err.vmNotReady",
            ));
            setPhase("vm-unavailable");
          }
        })
        .catch((e) => {
          if (!alive) return;
          setError(e.message);
          setPhase("vm-unavailable");
        });
      return () => {
        alive = false;
        if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      };
    }
    if (bot.computer === "cloud" && !cloudSupported) {
      setPhase("error");
      return;
    }
    let readinessTimer: number | undefined;
    const status = livePlace === "auto" && autoSurfaceCurrent && autoSurface.status
      ? Promise.resolve(autoSurface.status) : api(threadPath("computer"));
    status.then((rawStatus) => {
        if (!alive) return;
        const status: VpsComputerStatus = rawStatus;
        setVpsStatus(status);
        setResolvedComputerSelection({
          botId: bot.id,
          threadId: bot.threadId,
          computer: bot.computer,
          cloudBackend,
        });
        if (!status.configured) {
          setError(null);
          setPhase("vps-unconfigured");
          return;
        }
        if (status.ready) {
          vpsReadinessAttempts.current = 0;
          setContainerState(status.container ?? null);
          setError(null);
          setPhase("ready");
          return;
        }
        // an older computer updates itself in the background; until then it wakes and runs as it is
        if (status.updating) {
          setError(null);
          setPhase("starting");
          readinessTimer = window.setTimeout(() => setRetry(value => value + 1), 3000);
          return;
        }
        if (status.outdated && status.container !== "running") {
          setContainerState("stopped");
          setError(null);
          setPhase("vps-stopped");
          return;
        }
        if (status.managed && status.container !== "missing" && !status.imageMatches && !status.outdated) {
          setError(status.problem);
          setPhase("vps-incompatible");
          return;
        }
        if (computerAction.current) return;
        if (status.state === "stopped") {
          vpsReadinessAttempts.current = 0;
          setContainerState(status.container ?? null);
          setError(null);
          setPhase("vps-stopped");
          return;
        }
        if (liveDesktopShown.current && status.container === "running") return;
        if ((status.state === "starting" || (status.container === "running" && status.managed && (status.imageMatches || status.outdated))) && vpsReadinessAttempts.current < STARTING_POLLS) {
          vpsReadinessAttempts.current++;
          setError(null);
          setPhase("starting");
          // computer-state frames usually say ready first; this only covers a missed one, briefly at first
          readinessTimer = window.setTimeout(() => setRetry(value => value + 1), vpsReadinessAttempts.current <= 20 ? 250 : 2000);
          return;
        }
        setContainerState(status.container ?? null);
        // no computer yet, or one asleep: Wake makes or starts it, so the card says nothing more
        const wakeable = status.daemonUp && (status.container === "missing" || status.container === "stopped");
        setError(wakeable ? null : new LocalizedPanelError("computer.err.vpsProblem", status.problem, "computer.err.vpsNoContainer"));
        setPhase(status.container === "stopped" ? "vps-stopped" : "vps-unconfigured");
      })
      .catch((e) => {
        if (!alive) return;
        setError(e.message);
        setPhase("error");
      });
    return () => {
      alive = false;
      if (readinessTimer !== undefined) window.clearTimeout(readinessTimer);
    };
  }, [
    bot.id,
    bot.threadId,
    bot.computer,
    bot.section,
    bot.autoStartVps, bot.vpsAlias,
    cloudBackend,
    retry,
    selectedInstance?.driverKind,
    state.hydrated,
    vmSupported,
    cloudSupported,
    state.config?.vps?.sshAlias,
    computerSelectionPersisted,
    surfaceReady,
    canManageCloud,
    livePlace,
    threadPath,
    connectionKey,
    autoSurfaceCurrent,
    autoSurface,
  ]);

  useEffect(() => listenLiveFrames({
    onFrame: (frame) => {
      if (frame.kind === "computer" && frame.botId === profileBot.id) setRetry(value => value + 1);
      if (frame.kind === "computer-state" && frame.botId === profileBot.id) {
        setRetry(value => value + 1);
        if (vpsStatus?.resourceKey && frame.resourceKey !== vpsStatus.resourceKey) return;
        if (frame.state === "starting") setPhase("starting");
        if (frame.state === "stopped") { setPhase("vps-stopped"); setDecodedDesktop(null); }
        if (frame.state === "failed") { setPhase("error"); setError(frame.problem ?? null); }
      }
    },
    onMissedFrames: () => setRetry(value => value + 1),
  }), [profileBot.id, vpsStatus?.resourceKey]);

  const control = state.computerControl[bot.id] ?? { held: false, helpReason: null };
  const requestControl = useCallback(async (action: ComputerControlAction, controlLeaseId?: string, cid?: string) => {
    const snap = computerControlSnapshotSchema.parse(await api(`/api/bots/${bot.id}/computer/control`, {
      method: "POST",
      headers: { "content-type": "application/json", ...trailHeaders(cid) },
      body: JSON.stringify({ action, ...(controlLeaseId ? { controlLeaseId } : {}) }),
    }));
    dispatch({
      type: "computerControl",
      botId: bot.id,
      held: snap.held === true,
      helpReason: snap.helpReason,
      help: snap.help,
    });
    return snap;
  }, [bot.id, dispatch]);
  const wakingHere = wakeViewer === viewerConnectionKey && pending === "provision" && bot.computer === "cloud" && !vpsStatus?.teamComputer;
  const liveTarget = !computerStatusCurrent ? null
    : phase === "vm" && vmStatus?.viewer_url && vmStatus.target_key ? viewerTargetId({ key: vmStatus.target_key })
      : cloudPreviewReady || wakingHere ? `vps/${bot.id}` : null;
  const windowVisible = usePageVisible();
  const pageVisible = windowVisible && visible;
  // the viewer's code is fetched while the computer sleeps, so waking it never waits on a download; without it (a
  // failed download) the screen is shown in pictures instead
  const viewerCode = useLiveDesktop(Boolean(liveTarget) || bot.computer === "cloud" || bot.computer === "vm");
  const viewerLoads = viewerCode.kind !== "failed";
  const livePreview = Boolean(liveTarget) && viewerLoads && livePreviewFailed !== viewerConnectionKey && pageVisible;
  const takeover = useComputerTakeover({
    botId: bot.id, session: viewerConnectionKey, held: control.held, request: requestControl,
    viewerClose: null,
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
        setPolledFrame({ png: frame.png, mime: frame.mime ?? "image/png" });
        setPreviewError(null);
      },
    });
  }, [cloudPreviewReady, bot.id, bot.threadId]);

  useEffect(() => {
    if (!cloudPreviewReady || viewerOpen || liveHere || livePreview || !pageVisible || pending || controlPending) return;
    let inFlight = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let contentionSince: number | null = null;
    const controller = new AbortController();
    setPreviewError(null);
    const shoot = async () => {
      if (inFlight || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (previewBusy.current ? 4000 : 30_000))) return;
      if (previewBusy.current && Date.now() - lastLiveAt.current < 10_000) return;
      inFlight = true;
      retryDelay = null;
      const startedAt = Date.now();
      try {
        const { png, format } = await api(threadPath("computer/screenshot"), {
          method: "POST",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
        });
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (typeof png !== "string" || !png.trim()) throw new LocalizedPanelError("computer.err.emptyFrame");
          setPolledFrame({ png, mime: format === "jpeg" ? "image/jpeg" : "image/png" });
          setPreviewError(null);
          contentionSince = null;
        }
      } catch (e) {
        if (!controller.signal.aborted && lastLiveAt.current <= startedAt) {
          if (e instanceof ApiError && isRemoteScreenshotContention(e)) {
            retryDelay = 1000;
            contentionSince ??= Date.now();
            const prolonged = Date.now() - contentionSince >= 10_000;
            setPreviewError(prolonged ? e : null);
          } else {
            contentionSince = null;
            setPreviewError(e instanceof Error && e.name === "TimeoutError"
              ? new LocalizedPanelError("computer.err.frameTimeout")
              : e instanceof Error ? e : new LocalizedPanelError("computer.err.screenUnavailable"));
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
  }, [cloudPreviewReady, threadPath, cloudBackend, viewerOpen, liveHere, livePreview, pageVisible, pending, controlPending]);

  useEffect(() => {
    if (phase !== "vm" || !computerStatusCurrent || viewerOpen || liveHere || livePreview || !pageVisible) return;
    const controller = new AbortController();
    let inFlight = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let initialAttempt = true;
    const shoot = async () => {
      if (inFlight || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (bot.busy ? 3000 : 30_000))) return;
      inFlight = true;
      retryDelay = null;
      try {
        const { image } = await api(threadPath("local-computer/screenshot"), { method: "POST", signal: controller.signal });
        if (!controller.signal.aborted && typeof image === "string") {
          setVmFrame(image);
          setPreviewError(null);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          retryDelay = 5000;
          if (initialAttempt) setError(friendlyError(e));
          else setPreviewError(e instanceof Error ? e : new LocalizedPanelError("computer.err.screenUnavailable"));
        }
      } finally {
        inFlight = false;
        initialAttempt = false;
        lastAttemptAt = Date.now();
      }
    };
    void shoot();
    const timer = window.setInterval(() => void shoot(), bot.busy ? 3000 : 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [phase, computerStatusCurrent, threadPath, viewerOpen, liveHere, livePreview, pageVisible, bot.busy, setError, setPreviewError, setVmFrame]);

  const frameSrc = !computerStatusCurrent ? null :
    phase === "vm"
      ? vmFrame
      : cloudPreviewReady || (bot.computer === "cloud" && phase === "starting")
        ? polledFrame && `data:${polledFrame.mime};base64,${polledFrame.png}`
        : null;
  // the phone shows an awake computer's last picture while its view comes back, and each new one only once it is decoded
  const phone = phoneApp();
  useEffect(() => { if (phone) rememberScreen(bot.id, bot.threadId, frameSrc); }, [phone, bot.id, bot.threadId, frameSrc]);
  const picture = frameSrc ?? (phone && computerStatusCurrent && (cloudPreviewReady || phase === "vm") ? lastScreen(bot.id, bot.threadId) : null);

  useEffect(() => {
    let alive = true;
    api(`/api/bots/${bot.id}/computer/control`)
      .then((raw) => {
        if (!alive) return;
        const snap = computerControlSnapshotSchema.parse(raw);
        dispatch({
          type: "computerControl",
          botId: bot.id,
          held: snap.held === true,
          helpReason: snap.helpReason,
          help: snap.help,
        });
      })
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
    setRetry(value => value + 1);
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
    void follow(startComputerWake(wakeKey, "provision", viewerConnectionKey, () => api(threadPath("computer/provision"), { method: "POST" })), new AbortController(), viewerConnectionKey);
  };

  /** Shows a wake through to its answer. It is not this view's to cancel: leaving only stops the following. */
  const follow = (request: Promise<VpsComputerStatus>, controller: AbortController, viewer: string) => {
    computerAction.current = controller;
    setPhase("starting");
    setWakeViewer(viewer);
    setLivePreviewFailed(null);
    setPending("provision");
    setError(null);
    return request
      .then((result) => {
        if (controller.signal.aborted) return;
        setVpsStatus(result);
        setContainerState(result.container ?? null);
        if (result.ready) {
          if (bot.computer === "cloud") {
            setResolvedComputerSelection({ botId: bot.id, threadId: bot.threadId, computer: bot.computer, cloudBackend });
          }
          setPhase("ready");
        } else {
          setError(result.problem ?? new LocalizedPanelError("computer.err.vpsNotReady"));
          setPhase("error");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) { setError(e.message); setPhase("error"); }
      })
      .finally(() => {
        if (computerAction.current === controller) { computerAction.current = null; setPending(null); }
      });
  };

  // a new computer from the current version: the old one goes, then provision makes it again on the bot's home volume
  const replaceComputer = async (keepsFiles: boolean) => {
    if (computerAction.current) return;
    if (!keepsFiles && !(await confirmWithSystem(t("computer.problem.replaceLoses", { name: bot.name }), t("common.ok"), { cancelLabel: t("common.cancel") }))) return;
    const controller = new AbortController();
    computerAction.current = controller;
    setPending("replace");
    setError(null);
    try {
      await api(threadPath("computer/remove"), { method: "POST", signal: controller.signal });
    } catch (e) {
      if (!controller.signal.aborted) { setError(friendlyError(e)); setPhase("error"); }
      return;
    } finally {
      if (computerAction.current === controller) { computerAction.current = null; setPending(null); }
    }
    if (!controller.signal.aborted) wakeCloudComputer();
  };

  const startVm = () => {
    if (vmActionController.current) return;
    const lifecyclePath = vmStatus?.mode === "per-bot" ? `/api/bots/${bot.id}/local-computer/start` : "/api/local-computer/start";
    const statusPath = threadPath("local-computer");
    void followVm(startComputerWake(wakeKey, "vm-start", viewerConnectionKey, async () =>
      waitForLocalVmReady(await api(lifecyclePath, { method: "POST", body: "{}" }), () => api(statusPath), new AbortController().signal)), new AbortController());
  };

  const followVm = async (request: Promise<LocalVmStatus>, controller: AbortController) => {
    vmActionController.current = controller;
    setPending("vm-start");
    setError(null);
    vmReadinessAttempts.current = 0;
    try {
      const status = await request;
      if (controller.signal.aborted) return;
      if (!status.ready) throw new Error(status.problem ?? t("computer.err.vmNotReady"));
      setVmStatus(status);
      setPhase("vm");
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(friendlyError(e));
      setPhase("vm-unavailable");
    } finally {
      if (vmActionController.current === controller && !controller.signal.aborted) {
        vmActionController.current = null;
        setPending(null);
        setRetry((n) => n + 1);
      }
    }
  };

  const openConnectionSettings = () => dispatch({ type: "toggleAppSettings", open: true, section: "computer" });

  const cloudView = placeViewFor({
    ...placeFacts({
      bot, place: "cloud", seat: placeSeat, config: state.config, instances: state.instances,
      computer: !computerStatusCurrent ? undefined
        : phase === "starting" ? "starting" : phase === "ready" ? "on"
          : phase === "vps-stopped" ? "asleep" : containerState === "missing" ? "none" : undefined,
    }),
    ...(vpsStatus ? { vpsConfigured: vpsStatus.configured } : {}),
  });
  const screenLine = cloudPreviewReady ? t("computer.waitingFrame")
    : phase === "ready" ? t("computer.autoChooseCloudOpen")
    : phase === "vm" ? t("computer.capturingVm")
    : vmResumable ? t("computer.phase.vmStopped")
    : phase === "vm-unavailable" ? t("computer.phase.vmUnavailable")
    : phase === "vps-incompatible" ? t("computer.phase.vpsIncompatible")
    : phase === "vps-unconfigured" || (bot.computer === "cloud" && placeBlocked(cloudView)) ? cloudView.line
    : phase === "off" ? t("botPanel.ui.placeViewOffShort")
    : t("computer.phase.error");

  // a wake still on its way from before this view (another tab, the panel closed and opened): it shows here again
  const wakeOnWay = useComputerWake(wakeKey);
  useEffect(() => {
    if (!wakeOnWay || wakeOnWay.settled) return;
    const following = wakeOnWay.kind === "provision" ? computerAction.current : vmActionController.current;
    if (following && !following.signal.aborted) return;
    const controller = new AbortController();
    if (wakeOnWay.kind === "provision") void follow(wakeOnWay.promise as Promise<VpsComputerStatus>, controller, wakeOnWay.viewer);
    else void followVm(wakeOnWay.promise as Promise<LocalVmStatus>, controller);
  }, [wakeOnWay, pending]); // eslint-disable-line react-hooks/exhaustive-deps

  const wakeCloud = canManageCloud && vpsStatus?.configured && (phase === "vps-stopped" || phase === "vps-unconfigured" || phase === "error");
  const wakeVm = canManageVm && vmResumable && vmStatus.mode !== "pool";
  useEffect(() => {
    if (queuedWake === null) return;
    if (queuedWake !== wakeKey) return setQueuedWake(null);
    if (phase === "checking" || pending !== null) return;
    setQueuedWake(null);
    if (wakeCloud) wakeCloudComputer();
    else if (wakeVm) startVm();
  });

  // a wake that updates the computer says so, rather than "waking up" for minutes
  const updatingComputer = Boolean(vpsStatus?.updating);
  const wakingView = (cover = false) => <ComputerWaking bot={bot} cover={cover} updating={updatingComputer} />;
  const LiveDesktop = viewerCode.kind === "ready" ? viewerCode.LiveDesktop : null;
  // the panel itself holds the waking picture, so it plays once through the whole wake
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

  const wakeQueued = queuedWake === wakeKey;
  // still checking looks and acts asleep: a click queues the wake instead of waiting out the status
  const checking = phase === "checking" && pending === null;
  const waking = pending === "provision" || pending === "replace" || pending === "vm-start" || phase === "starting" || wakeQueued;
  // a problem in plain words with one way out; the server's own words go to the tab's Advanced
  const problem = phase === "vps-stopped" || phase === "vps-unconfigured" || waking ? null
    : computerProblem({ phase, failed: Boolean(errorText), vps: vpsStatus })
      ?? (errorText ? { line: "computer.problem.failed" as const, fix: "retry" as const, keepsFiles: true } : null);
  const fix = (kind: ComputerFix, keepsFiles: boolean) => {
    if (kind === "replace") void replaceComputer(keepsFiles);
    else if (kind === "settings") openConnectionSettings();
    else if (wakeCloud) wakeCloudComputer();
    else if (wakeVm) startVm();
    else { setError(null); setRetry(value => value + 1); }
  };
  const noComputer = phase === "browser" || phase === "local" || phase === "auto-unavailable" || (phase === "off" && profileBot.computer !== "off");
  const ownComputer = noComputer && profileBot.computer === "browser" && Boolean(state.config?.vps?.configured);
  if (noComputer && !ownComputer && !remoteFrame) {
    return onReport ? <InlineReporter stage="asleep" detail={null} noComputer onReport={onReport} /> : null;
  }
  const needsAdmin = placeSeat.role !== "admin" && (noComputer || phase === "vps-stopped" || phase === "vps-unconfigured" || phase === "vps-incompatible");
  const wake = () => {
    if (checking) setQueuedWake(wakeKey);
    else if (wakeCloud) wakeCloudComputer();
    else if (wakeVm) startVm();
    else if (ownComputer) { chooseItsComputer(); setQueuedWake(wakeKey); }
    else if (phase === "vps-incompatible" && problem) fix(problem.fix, problem.keepsFiles);
    else if (phase === "vps-unconfigured") openConnectionSettings();
    else setRetry(value => value + 1);
  };
  const frameActionLabel = waking ? t("computer.wakingUp") : checking || wakeCloud || wakeVm || ownComputer ? t("botPanel.screen.wake")
    : needsAdmin ? t("place.askAdmin")
    : phase === "vps-incompatible" && problem ? t(problem.line, { name: bot.name }) : screenLine;
  const frame = remoteFrame ?? (!waking && picture ? phone
      ? <SteadyImage src={picture} alt={t("computer.screenOf", { name: bot.name })} className="absolute inset-0 size-full object-contain" />
      : <img src={picture} alt={t("computer.screenOf", { name: bot.name })} className="absolute inset-0 size-full object-contain" /> : null);
  // awake, with its picture still on the way (the live screen dropped, a first picture not back yet): never the asleep card
  const pictureOnWay = !frame && !waking && (cloudPreviewReady || phase === "vm") && !previewError;
  const stage = remoteFrame ? desktopDecoded ? "screen" : "loading" : frame ? "screen" : waking || pictureOnWay ? "loading" : phase === "off" && !noComputer ? "off" : "asleep";
  // a wake the person asked for shows the bot waking up until the live screen paints itself over it; one element in
  // one place for the whole wake, so its animation never starts over
  const wakeRequested = !frame && (waking || pictureOnWay);
  // on the phone a reconnecting screen keeps its last picture under it rather than the waking card over it
  const wakingShown = wakeRequested || Boolean(remoteFrame && !desktopDecoded && !takeover.expanded && !(phone && picture));
  return (
    <div data-inline-computer="" data-stage={stage}>
      <div data-panel-screen="" aria-busy={stage === "loading" || undefined} className={COMPUTER_FRAME_CLASS} style={{ aspectRatio: String(screenAspect) }}>
        {wakeRequested ? null : frame ?? (
          <button type="button" ref={wakeButton} data-panel-action="open-computer" data-stage={stage} onClick={(event) => { refocusWake.current = document.activeElement === event.currentTarget; wake(); }} disabled={waking || (phase === "off" && !noComputer) || needsAdmin || (phase === "error" && !vpsStatus?.configured)}
            aria-label={frameActionLabel}
            className={COMPUTER_WAKE_BUTTON_CLASS}>
            <AsleepMascot bot={bot} />
            <span className="max-w-[80%] font-medium text-ink">{needsAdmin ? frameActionLabel : checking || ownComputer || phase === "vps-stopped" ? t("botPanel.screen.resting") : frameActionLabel}</span>
          </button>
        )}
        {wakingShown ? wakingView() : null}
      </div>
      {problem && <ProblemLine problem={problem} name={bot.name} lineShown={phase === "vps-incompatible" && !frame} disabled={needsAdmin} onFix={() => fix(problem.fix, problem.keepsFiles)} />}
      {/* an update needs no explanation: the server's own words stay out of the panel */}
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

/** Under the screen: what is wrong in plain words (unless the screen already says it), and the one button that fixes it. */
function ProblemLine({ problem, name, lineShown, disabled, onFix }: {
  problem: NonNullable<ReturnType<typeof computerProblem>>; name: string; lineShown: boolean; disabled: boolean; onFix: () => void;
}) {
  return (
    <div role="alert" data-panel-problem={problem.fix} className="mt-1.5 flex min-h-7 items-center gap-2 px-1">
      <span className="min-w-0 flex-1 text-[12px] leading-4 text-ink/[0.68]">
        {lineShown ? problem.fix === "replace" && !problem.keepsFiles && t("computer.problem.losesFiles") : t(problem.line, { name })}
      </span>
      <button type="button" data-panel-action="fix" disabled={disabled} onClick={onFix} className={smallButtonCls}>{t(FIX_LABEL[problem.fix])}</button>
    </div>
  );
}
