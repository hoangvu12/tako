import { companionBridge } from "@/lib/companion-bridge";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { t } from "@/lib/i18n";
import { AlertTriangle, Check, Loader2, Zap } from "../icons";
import { PairingQr } from "./PairingQr";
import { phonePairingLink } from "../../shared/pairing-link";
import {
  companionPairingRoute,
  companionPairingRoutePin,
  companionPairingRoutePinAvailable,
  type CompanionEndpoint,
  type CompanionPairingRoutePin,
  type CompanionPairingRouteMode,
} from "../lib/companion-pairing";
import {
  PHONE_SETUP_PROVISIONING_TIMEOUT_MS,
  claimPhonePairingAttempt,
  closePhonePairingIfOwned,
  completePhonePairingAttempt,
  companionPairingOpenFailure,
  companionStartFailure,
  derivePhoneSetupPhase,
  initialPhoneSetupFlowState,
  keepPhonePairingIfCurrent,
  invalidatePhonePairingAttempt,
  newlyPairedDeviceForFlow,
  phoneSetupBaseline,
  phoneSetupReducer,
  preparePhonePairingRoute,
  queuePhonePairingAttempt,
  releasePhonePairingAttempt,
  shouldArmPhoneSetupProvisioningTimeout,
  startNonOverlappingPhoneSetupPoll,
  type PhoneSetupPhase,
  type PhonePairingAttemptLock,
  type PhonePairingAttemptQueue,
} from "../lib/phone-setup";
import {
  companionStateRefreshIsCurrent,
  mutateCompanionBridgeState,
  phonePairingManualCodeMode,
} from "../lib/companion-state";
import { ConnectionDetail } from "./ConnectionDetail";
import { requireUserPresence } from "@/lib/user-presence";
import { phoneRelayBridge, relayPairingUsable } from "@/lib/phone-relay";
import type { PhoneRelayState } from "../types/duskDesktop";
import { AnywhereUnavailableRows, ErrorLine, FlowRow, RelayPairingRows } from "./PhoneFlowRows";

export interface PhoneDevice {
  id: string;
  name: string;
  createdAt: number;
  lastSeenAt: number;
  cloudDesktopAccess: boolean;
  /** Absent (older sidecars) means no browser access. */
  browserControlAccess?: boolean;
}

export interface CompanionState {
  enabled: boolean;
  keepAwake: boolean;
  port: number;
  devices: PhoneDevice[];
  connectedDeviceIds?: string[];
  pairing: { code: string; token: string; expiresAt: number } | null;
  addresses?: string[];
  tailscale?: string;
  tailnetName?: string;
  lan?: string | null;
  hosts?: string[];
  endpoints?: CompanionEndpoint[];
  secretPublicKey?: string;
  discovery?: { advertising: boolean; name: string };
  /** Windows has that network down as Public, where its firewall drops a phone's connection. */
  publicNetwork?: string;
  error?: string;
}

export type CompanionBridge = {
  state: () => Promise<CompanionState>;
  start: () => Promise<CompanionState>;
  stop: () => Promise<CompanionState>;
  keepAwake: (enabled: boolean) => Promise<CompanionState>;
  refreshTailscale: () => Promise<CompanionState>;
  pairing: (open: boolean, expectedToken?: string) => Promise<CompanionState>;
  cloudDesktop: (deviceId: string, allowed: boolean) => Promise<CompanionState>;
  browserControl: (deviceId: string, allowed: boolean) => Promise<CompanionState>;
  revoke: (deviceId: string) => Promise<CompanionState>;
};

// Functions, not constants: a message resolved at import time would keep the language the app booted in.
const directPairingUnavailable = () => t("phone.error.directUnavailable");

interface OwnedCompanionPairingRoutePin extends CompanionPairingRoutePin {
  generation: number;
  token: string;
}

interface PhonePairingRequest {
  routeMode: CompanionPairingRouteMode;
  generation: number;
}

export { companionBridge };

export interface PhoneSetupController {
  state: CompanionState | null;
  /** this computer's relay to its phones; null in a build without one */
  relay: PhoneRelayState | null;
  /** the secure route is the relay: the pairing code reaches this computer from any network */
  relayPairing: boolean;
  /** the relay's state was asked for at least once, so a null relay means this build has none */
  relayChecked: boolean;
  phase: PhoneSetupPhase;
  busy: boolean;
  error: string | null;
  pairingLink: string | null;
  secondsLeft: number;
  address: string | undefined;
  pairingPort: number;
  localFallback: boolean;
  tailscaleFallback: boolean;
  tailscaleAvailable: boolean;
  pairingExpired: boolean;
  setupTimedOut: boolean;
  start: () => void;
  useLocal: () => void;
  useTailscale: () => void;
  refreshTailscale: () => void;
  retryRelay: () => void;
  cancel: () => void;
  refreshCode: () => void;
  finish: () => void;
  act: (call: (companion: CompanionBridge) => Promise<CompanionState>) => Promise<void>;
}

export function usePhoneSetupController(): PhoneSetupController {
  const [state, setState] = useState<CompanionState | null>(null);
  const [relay, setRelay] = useState<PhoneRelayState | null>(null);
  const [relayChecked, setRelayChecked] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [setupTimedOut, setSetupTimedOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [flow, dispatchFlow] = useReducer(phoneSetupReducer, initialPhoneSetupFlowState);
  const pairingUiOwner = useRef<PhonePairingAttemptLock>({ generation: null });
  const pairingAttemptQueue = useRef<PhonePairingAttemptQueue<PhonePairingRequest>>({
    active: null,
    pending: null,
  });
  const runPairingAttemptRef = useRef<(request: PhonePairingRequest) => Promise<void>>(
    async () => {},
  );
  const pairingRoutePinRef = useRef<OwnedCompanionPairingRoutePin | null>(null);
  const [pairingRoutePinState, setPairingRoutePinState] =
    useState<OwnedCompanionPairingRoutePin | null>(null);
  const setupGeneration = useRef(0);
  const mounted = useRef(true);
  const companionMutationEpoch = useRef(0);
  const loadInFlight = useRef<Promise<void> | null>(null);

  const publishPairingRoutePin = useCallback((pin: OwnedCompanionPairingRoutePin | null) => {
    pairingRoutePinRef.current = pin;
    setPairingRoutePinState(pin);
  }, []);

  const loadRelay = useCallback((ask: "state" | "ready" = "state") => {
    const bridge = phoneRelayBridge();
    if (!bridge) {
      setRelayChecked(true);
      return;
    }
    void bridge[ask]()
      .then((next) => { if (mounted.current) setRelay(next); }, () => {})
      .finally(() => { if (mounted.current) setRelayChecked(true); });
  }, []);

  useEffect(() => {
    mounted.current = true;
    loadRelay();
    return () => {
      mounted.current = false;
      setupGeneration.current += 1;
    };
  }, []);

  const load = useCallback((): Promise<void> => {
    if (loadInFlight.current) return loadInFlight.current;
    const refreshEpoch = companionMutationEpoch.current;
    const pending = (async () => {
      const companion = companionBridge();
      const next = companion ? await companion.state().catch(() => null) : null;
      if (
        mounted.current
        && next
        && companionStateRefreshIsCurrent(companionMutationEpoch, refreshEpoch)
      ) {
        setState(next);
      }
    })().finally(() => {
      if (loadInFlight.current === pending) loadInFlight.current = null;
    });
    loadInFlight.current = pending;
    return pending;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = useCallback(async (call: (companion: CompanionBridge) => Promise<CompanionState>) => {
    const companion = companionBridge();
    if (!companion) return;
    setActionBusy(true);
    setError(null);
    try {
      const next = await mutateCompanionBridgeState(
        companionMutationEpoch,
        () => call(companion),
      );
      if (mounted.current) setState(next);
    } catch {
      if (mounted.current) setError(t("phone.error.remoteUpdate"));
    } finally {
      if (mounted.current) setActionBusy(false);
    }
  }, []);

  const runPairingAttempt = useCallback(
    async ({ routeMode, generation }: PhonePairingRequest) => {
      const finishAttempt = () => {
        if (releasePhonePairingAttempt(pairingUiOwner.current, generation) && mounted.current) {
          setPairingBusy(false);
        }
        const next = completePhonePairingAttempt(pairingAttemptQueue.current, generation);
        if (next) void runPairingAttemptRef.current(next);
      };
      const isCurrent = () => mounted.current && setupGeneration.current === generation;
      if (!isCurrent()) {
        finishAttempt();
        return;
      }
      const companion = companionBridge();
      if (!companion) {
        if (mounted.current && setupGeneration.current === generation) {
          setError(t("phone.error.desktopOnly"));
        }
        finishAttempt();
        return;
      }
      const staleAttemptMayClose = () => {
        const activePin = pairingRoutePinRef.current;
        return !activePin || activePin.generation === generation;
      };
      const previousPin = pairingRoutePinRef.current;
      if (previousPin && previousPin.generation !== generation) {
        publishPairingRoutePin(null);
        setState((current) => current?.pairing?.token === previousPin.token
          ? { ...current, pairing: null }
          : current);
      }
      setError(null);
      try {
        const started = await preparePhonePairingRoute(
          routeMode,
          Boolean(state?.enabled),
          {
            read: () => companion.state(),
            start: () => mutateCompanionBridgeState(
              companionMutationEpoch,
              () => companion.start(),
            ),
            refreshTailscale: () => mutateCompanionBridgeState(
              companionMutationEpoch,
              () => companion.refreshTailscale(),
            ),
            shouldContinue: isCurrent,
          },
        );
        if (!isCurrent()) return;
        setState(started);
        const startFailure = companionStartFailure(started);
        if (startFailure) {
          setProvisioning(false);
          setError(startFailure);
          dispatchFlow({ type: "reset" });
          return;
        }
        if (!companionPairingRoute(started, routeMode)) {
          setProvisioning(false);
          setError(routeMode === "tailscale"
            ? t("phone.error.tailscaleUnavailable")
            : directPairingUnavailable());
          dispatchFlow({ type: "reset" });
          return;
        }
        const paired = await keepPhonePairingIfCurrent(
          () => mutateCompanionBridgeState(
            companionMutationEpoch,
            () => companion.pairing(true),
          ),
          (opened) => closePhonePairingIfOwned(
            opened,
            () => companion.state(),
            () => mutateCompanionBridgeState(
              companionMutationEpoch,
              () => companion.pairing(false, opened.pairing?.token),
            ),
            staleAttemptMayClose,
          ),
          isCurrent,
        );
        if (!paired) return;

        const pairingWindow = paired.pairing;
        const pairingFailure = companionPairingOpenFailure(
          paired,
          started.pairing?.token ?? null,
        );
        const routePin = pairingFailure ? null : companionPairingRoutePin(paired, routeMode);
        if (pairingFailure || !routePin || !pairingWindow) {
          await closePhonePairingIfOwned(
            paired,
            () => companion.state(),
            () => mutateCompanionBridgeState(
              companionMutationEpoch,
              () => companion.pairing(false, paired.pairing?.token),
            ),
            isCurrent,
          );
          if (!isCurrent()) return;
          publishPairingRoutePin(null);
          setState({ ...paired, pairing: null });
          setProvisioning(false);
          setError(pairingFailure ?? (routeMode === "local"
            ? directPairingUnavailable()
            : t("phone.error.tailscaleUnavailable")));
          dispatchFlow({ type: "reset" });
          return;
        }
        publishPairingRoutePin({
          ...routePin,
          generation,
          token: pairingWindow.token,
        });
        setState(paired);
        setProvisioning(false);
        setSetupTimedOut(false);
        dispatchFlow({
          type: "pairing-opened",
          deviceIds: paired.devices.map((device) => device.id),
        });
      } catch {
        if (!isCurrent()) return;
        publishPairingRoutePin(null);
        setProvisioning(false);
        setError(t("phone.error.pairingPrepare"));
        dispatchFlow({ type: "reset" });
      } finally {
        finishAttempt();
      }
    },
    [publishPairingRoutePin, state],
  );

  useLayoutEffect(() => {
    runPairingAttemptRef.current = runPairingAttempt;
  }, [runPairingAttempt]);

  const openPairing = useCallback((
    routeMode: CompanionPairingRouteMode,
    generation: number,
  ) => {
    const request = { routeMode, generation };
    const decision = queuePhonePairingAttempt(pairingAttemptQueue.current, request);
    if (decision === "duplicate") return;
    claimPhonePairingAttempt(pairingUiOwner.current, generation);
    setPairingBusy(true);
    if (decision === "start") void runPairingAttemptRef.current(request);
  }, []);

  const startNow = useCallback(() => {
    const baseline = phoneSetupBaseline(state?.devices ?? null);
    if (!baseline) return;
    setupGeneration.current += 1;
    dispatchFlow({ type: "start", deviceIds: baseline });
    setError(null);
    setSetupTimedOut(false);
    loadRelay();
  }, [loadRelay, state?.devices]);

  const useLocalNow = useCallback(() => {
    const baseline = phoneSetupBaseline(state?.devices ?? null);
    if (!baseline) return;
    if (!flow.active) {
      dispatchFlow({ type: "start", deviceIds: baseline });
    }
    const generation = ++setupGeneration.current;
    dispatchFlow({ type: "use-local" });
    setProvisioning(true);
    setSetupTimedOut(false);
    void openPairing("local", generation);
  }, [flow.active, openPairing, state?.devices]);

  const useTailscaleNow = useCallback(() => {
    const baseline = phoneSetupBaseline(state?.devices ?? null);
    if (!baseline) return;
    if (!flow.active) {
      dispatchFlow({ type: "start", deviceIds: baseline });
    }
    const generation = ++setupGeneration.current;
    dispatchFlow({ type: "use-tailscale" });
    setProvisioning(true);
    setSetupTimedOut(false);
    void openPairing("tailscale", generation);
  }, [flow.active, openPairing, state?.devices]);

  // One OS check per pairing flow: it starts the flow, and Cancel or Done ends it, so the next flow asks again.
  const presence = useRef<"none" | "asking" | "granted">("none");
  const entries = useRef({ startNow, useLocalNow, useTailscaleNow });
  useLayoutEffect(() => {
    entries.current = { startNow, useLocalNow, useTailscaleNow };
  }, [startNow, useLocalNow, useTailscaleNow]);
  const afterPresence = useCallback((run: () => void) => {
    if (presence.current === "granted") {
      run();
      return;
    }
    if (presence.current === "asking") return;
    presence.current = "asking";
    void requireUserPresence().then((ok) => {
      if (presence.current !== "asking") return;
      presence.current = ok ? "granted" : "none";
      if (ok && mounted.current) run();
    });
  }, []);
  const start = useCallback(() => afterPresence(() => entries.current.startNow()), [afterPresence]);
  const useLocal = useCallback(() => afterPresence(() => entries.current.useLocalNow()), [afterPresence]);
  const useTailscale = useCallback(() => afterPresence(() => entries.current.useTailscaleNow()), [afterPresence]);

  const refreshTailscale = useCallback(() => {
    void act((companion) => companion.refreshTailscale());
  }, [act]);

  const phase = derivePhoneSetupPhase(flow, {
    provisioning,
    provisioningTimedOut: setupTimedOut,
    pairingOpen: Boolean(
      state?.pairing
      && pairingRoutePinState?.token === state.pairing.token,
    ),
  });

  const onlyWifi = phase === "choose-route" && relayChecked && relay === null
    && !flow.localFallback && !flow.tailscaleFallback;
  useEffect(() => {
    if (onlyWifi) entries.current.useLocalNow();
  }, [onlyWifi]);

  const choosingRoute = phase === "choose-route";
  useEffect(() => {
    if (!choosingRoute) return;
    const refresh = () => loadRelay();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [choosingRoute, loadRelay]);

  useEffect(() => {
    if (!shouldArmPhoneSetupProvisioningTimeout(flow, {
      provisioning,
      provisioningTimedOut: setupTimedOut,
    })) return;
    const timer = window.setTimeout(() => {
      const timedOutGeneration = setupGeneration.current;
      setupGeneration.current += 1;
      invalidatePhonePairingAttempt(pairingAttemptQueue.current, timedOutGeneration);
      releasePhonePairingAttempt(pairingUiOwner.current, timedOutGeneration);
      setPairingBusy(false);
      setProvisioning(false);
      setSetupTimedOut(true);
    }, PHONE_SETUP_PROVISIONING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [flow, provisioning, setupTimedOut]);

  useEffect(() => {
    const pin = pairingRoutePinState;
    if (!pin || !state) return;
    if (!state.pairing) {
      publishPairingRoutePin(null);
      return;
    }

    const tokenMatches = state.pairing.token === pin.token;
    const routeAvailable = companionPairingRoutePinAvailable(state, pin);
    if (tokenMatches && routeAvailable) return;

    const companion = companionBridge();
    if (setupGeneration.current === pin.generation) setupGeneration.current += 1;
    invalidatePhonePairingAttempt(pairingAttemptQueue.current, pin.generation);
    releasePhonePairingAttempt(pairingUiOwner.current, pin.generation);
    setPairingBusy(false);
    publishPairingRoutePin(null);
    setState((current) => current ? { ...current, pairing: null } : current);
    setProvisioning(false);
    setSetupTimedOut(false);
    setError(tokenMatches
      ? t("phone.error.protectedUnavailable")
      : t("phone.error.codeChanged"));
    dispatchFlow({ type: "reset" });

    if (tokenMatches && companion) {
      void closePhonePairingIfOwned(
        state,
        () => companion.state(),
        () => mutateCompanionBridgeState(
          companionMutationEpoch,
          () => companion.pairing(false, state.pairing?.token),
        ),
        () => {
          const activePin = pairingRoutePinRef.current;
          return !activePin || activePin.generation === pin.generation;
        },
      );
    }
  }, [pairingRoutePinState, publishPairingRoutePin, state]);

  useEffect(() => {
    if (!state) return;
    const device = newlyPairedDeviceForFlow(flow, state.devices);
    if (device) dispatchFlow({ type: "paired", deviceName: device.name });
  }, [flow, state]);

  const shouldPoll = flow.active || Boolean(state?.pairing);
  useEffect(() => {
    return startNonOverlappingPhoneSetupPoll(
      () => {
        setNow(Date.now());
        return load();
      },
      shouldPoll ? 1_000 : 10_000,
    );
  }, [load, shouldPoll]);

  const pairingRouteMode: CompanionPairingRouteMode = flow.tailscaleFallback ? "tailscale" : "local";
  const pairingRoute = useMemo(
    () => {
      if (!state) return null;
      if (state.pairing) {
        return pairingRoutePinState?.token === state.pairing.token
          ? pairingRoutePinState.route
          : null;
      }
      return companionPairingRoute(state, pairingRouteMode);
    },
    [pairingRouteMode, pairingRoutePinState, state],
  );
  const pairingLink = useMemo(() => {
    if (!state?.pairing || !pairingRoute) return null;
    return phonePairingLink({
      ...pairingRoute,
      code: state.pairing.code,
      token: state.pairing.token,
      name: state.discovery?.name,
      secretPublicKey: state.secretPublicKey,
    });
  }, [pairingRoute, state]);

  const cancel = useCallback(() => {
    presence.current = "none";
    const cancelledGeneration = setupGeneration.current;
    setupGeneration.current += 1;
    invalidatePhonePairingAttempt(pairingAttemptQueue.current, cancelledGeneration);
    releasePhonePairingAttempt(pairingUiOwner.current, cancelledGeneration);
    setPairingBusy(false);
    const snapshot = state;
    const companion = companionBridge();
    publishPairingRoutePin(null);
    setState((current) => current ? { ...current, pairing: null } : current);
    if (companion && snapshot?.pairing) {
      void closePhonePairingIfOwned(
        snapshot,
        () => companion.state(),
        () => mutateCompanionBridgeState(
          companionMutationEpoch,
          () => companion.pairing(false, snapshot.pairing?.token),
        ),
        () => pairingRoutePinRef.current === null,
      );
    }
    setProvisioning(false);
    setSetupTimedOut(false);
    dispatchFlow({ type: "reset" });
  }, [publishPairingRoutePin, state]);

  return {
    state,
    relay,
    relayPairing: flow.active && !flow.localFallback && !flow.tailscaleFallback && relayPairingUsable(relay),
    relayChecked,
    phase,
    busy: actionBusy || pairingBusy,
    error,
    pairingLink,
    secondsLeft: state?.pairing
      ? Math.max(0, Math.round((state.pairing.expiresAt - now) / 1000))
      : 0,
    address: pairingRoute?.address,
    pairingPort: pairingRoute?.port ?? state?.port ?? 8810,
    localFallback: flow.localFallback,
    tailscaleFallback: flow.tailscaleFallback,
    tailscaleAvailable: Boolean(state && companionPairingRoute(state, "tailscale")),
    pairingExpired: flow.pairingAttempted && !state?.pairing,
    setupTimedOut,
    start,
    useLocal,
    useTailscale,
    refreshTailscale,
    retryRelay: () => loadRelay("ready"),
    cancel,
    refreshCode: () => afterPresence(() => {
      const generation = ++setupGeneration.current;
      void openPairing(pairingRouteMode, generation);
    }),
    finish: () => {
      presence.current = "none";
      const generation = setupGeneration.current;
      setupGeneration.current += 1;
      invalidatePhonePairingAttempt(pairingAttemptQueue.current, generation);
      releasePhonePairingAttempt(pairingUiOwner.current, generation);
      setPairingBusy(false);
      publishPairingRoutePin(null);
      setSetupTimedOut(false);
      dispatchFlow({ type: "reset" });
    },
    act,
  };
}


export function phoneAccessStatus(state: CompanionState | null): string {
  if (!state) return t("common.checking");
  if (!state.enabled) return t("settings.w6.phone.off");
  return state.devices.length ? t("settings.w6.phone.paired", { count: state.devices.length }) : t("settings.w6.phone.on");
}

/** Settings' pairing rows: pair, pick a route, wait, then the QR and its code. */
export function PhoneSetupFlowView({ controller }: { controller: PhoneSetupController }) {
  const c = controller;
  const manualCodeMode = phonePairingManualCodeMode(Boolean(c.state?.pairing), c.pairingLink);

  if (c.phase === "intro") {
    return (
      <>
        <FlowRow icon={Zap} title={t("settings.w6.phone.title")} detail={phoneAccessStatus(c.state)}>
          <button type="button" data-phone-pairing-action onClick={c.start} disabled={!c.state || c.busy} className="ui-button">
            {c.state?.devices.length ? t("settings.w6.phone.pairAnother") : t("settings.w6.phone.pair")}
          </button>
        </FlowRow>
        {c.error && <ErrorLine>{c.error}</ErrorLine>}
      </>
    );
  }

  if (c.relayPairing) return <RelayPairingRows onCancel={c.cancel} onDone={c.finish} />;

  if (c.phase === "choose-route") return <AnywhereUnavailableRows c={c} />;

  if (c.phase === "verifying") {
    return (
      <>
        <FlowRow
          title={<span className="inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin text-ink-secondary" />
            {c.tailscaleFallback ? t("phone.verifying.tailscale") : t("phone.verifying.local")}</span>}
        >
          <button type="button" onClick={c.cancel} className="ui-button">{t("common.cancel")}</button>
        </FlowRow>
        {c.error && <ErrorLine>{c.error}</ErrorLine>}
      </>
    );
  }

  if (c.phase === "success") {
    return (
      <FlowRow title={<span className="inline-flex items-center gap-2"><Check size={14} className="text-success" />{t("phone.success.title")}</span>}>
        <button type="button" onClick={c.finish} className="ui-button">{t("phone.success.done")}</button>
      </FlowRow>
    );
  }

  return (
    <>
      <FlowRow
        title={c.pairingExpired ? t("phone.code.expired") : t("settings.w6.phone.scan")}
        detail={!c.pairingExpired && manualCodeMode === "details" && c.state?.pairing ? t("phone.code.expiresIn", { seconds: c.secondsLeft }) : undefined}
      >
        {c.pairingExpired && <button type="button" onClick={c.refreshCode} className="ui-button">{t("settings.w6.phone.newCode")}</button>}
        <button type="button" onClick={c.cancel} className="ui-button">{t("common.cancel")}</button>
      </FlowRow>
      {!c.pairingExpired && c.pairingLink && (
        <div className="flex justify-center px-3.5 pb-3">
          <div className="rounded-[10px] bg-white p-4 outline outline-[0.5px] -outline-offset-[0.5px] outline-transparent" aria-label={t("phone.code.qrAria")}>
            <PairingQr value={c.pairingLink} size={220} level="L" bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" />
          </div>
        </div>
      )}
      {!c.pairingExpired && c.localFallback && c.state?.publicNetwork && (
        <p role="note" className="flex gap-2 px-3.5 pb-2.5 text-[13px] leading-[18px] text-ink-secondary">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />{t("phone.code.publicNetwork", { network: c.state.publicNetwork })}
        </p>
      )}
      {!c.pairingExpired && c.state?.pairing && (
        <FlowRow title={t("phone.code.manual")}>
          <span className="font-mono text-[15px] tracking-[0.2em] text-ink">{c.state.pairing.code}</span>
        </FlowRow>
      )}
      {!c.pairingExpired && c.state?.pairing && c.address && (
        <ConnectionDetail label={t("phone.code.address")} value={`${c.address}:${c.pairingPort}`} />
      )}
    </>
  );
}
