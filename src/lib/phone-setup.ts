import type { CompanionPairingRouteMode } from "./companion-pairing";

export type PhoneSetupPhase = "intro" | "choose-route" | "verifying" | "qr" | "success";

export interface PhoneSetupFlowState {
  active: boolean;
  localFallback: boolean;
  tailscaleFallback: boolean;
  baselineDeviceIds: string[];
  pairingAttempted: boolean;
  pairedDeviceName: string | null;
}

export type PhoneSetupEvent =
  | { type: "start"; deviceIds: string[] }
  | { type: "resume"; deviceIds: string[] }
  | { type: "use-local" }
  | { type: "use-tailscale" }
  | { type: "pairing-opened"; deviceIds: string[] }
  | { type: "paired"; deviceName: string }
  | { type: "reset" };

export const initialPhoneSetupFlowState: PhoneSetupFlowState = {
  active: false,
  localFallback: false,
  tailscaleFallback: false,
  baselineDeviceIds: [],
  pairingAttempted: false,
  pairedDeviceName: null,
};

/** User intent lives here so a refresh cannot switch the route a person picked. */
export function phoneSetupReducer(
  state: PhoneSetupFlowState,
  event: PhoneSetupEvent,
): PhoneSetupFlowState {
  switch (event.type) {
    case "start":
    case "resume":
      return {
        active: true,
        localFallback: false,
        tailscaleFallback: false,
        baselineDeviceIds: [...event.deviceIds],
        pairingAttempted: false,
        pairedDeviceName: null,
      };
    case "use-local":
      return {
        ...state,
        active: true,
        localFallback: true,
        tailscaleFallback: false,
        pairingAttempted: false,
      };
    case "use-tailscale":
      return {
        ...state,
        active: true,
        localFallback: false,
        tailscaleFallback: true,
        pairingAttempted: false,
      };
    case "pairing-opened":
      return {
        ...state,
        baselineDeviceIds: [...event.deviceIds],
        pairingAttempted: true,
      };
    case "paired":
      return { ...state, active: true, pairedDeviceName: event.deviceName };
    case "reset":
      return initialPhoneSetupFlowState;
  }
}

export interface PhoneSetupSnapshot {
  provisioning: boolean;
  provisioningTimedOut?: boolean;
  pairingOpen: boolean;
}

export const PHONE_SETUP_PROVISIONING_TIMEOUT_MS = 30_000;

export function derivePhoneSetupPhase(
  flow: PhoneSetupFlowState,
  snapshot: PhoneSetupSnapshot,
): PhoneSetupPhase {
  if (flow.pairedDeviceName) return "success";
  if (!flow.active) return "intro";
  if (snapshot.pairingOpen || flow.pairingAttempted) return "qr";
  if (snapshot.provisioningTimedOut) return "choose-route";
  if (flow.localFallback || flow.tailscaleFallback) return "verifying";
  return "choose-route";
}

export async function preparePhonePairingRoute<State extends { enabled: boolean; error?: string }>(
  routeMode: CompanionPairingRouteMode,
  alreadyEnabled: boolean,
  actions: {
    read: () => Promise<State>;
    start: () => Promise<State>;
    refreshTailscale: () => Promise<State>;
    shouldContinue?: () => boolean;
  },
): Promise<State> {
  let state = await (alreadyEnabled ? actions.read() : actions.start());
  if (
    alreadyEnabled
    && !state.enabled
    && (actions.shouldContinue?.() ?? true)
  ) {
    state = await actions.start();
  }
  if (
    routeMode === "tailscale"
    && state.enabled
    && !state.error
    && (actions.shouldContinue?.() ?? true)
  ) {
    state = await actions.refreshTailscale();
  }
  return state;
}

export function newlyPairedDevice<T extends { id: string; name: string }>(
  baselineDeviceIds: string[],
  devices: T[],
): T | null {
  const baseline = new Set(baselineDeviceIds);
  return devices.find((device) => !baseline.has(device.id)) ?? null;
}

export function newlyPairedDeviceForFlow<T extends { id: string; name: string }>(
  flow: Pick<PhoneSetupFlowState, "active" | "baselineDeviceIds" | "pairingAttempted" | "pairedDeviceName">,
  devices: T[],
): T | null {
  if (!flow.active || !flow.pairingAttempted || flow.pairedDeviceName) return null;
  return newlyPairedDevice(flow.baselineDeviceIds, devices);
}

export function phoneSetupBaseline<T extends { id: string }>(devices: T[] | null): string[] | null {
  return devices ? devices.map((device) => device.id) : null;
}

export function shouldArmPhoneSetupProvisioningTimeout(
  flow: Pick<PhoneSetupFlowState, "active">,
  snapshot: Pick<PhoneSetupSnapshot, "provisioning" | "provisioningTimedOut">,
): boolean {
  return flow.active && snapshot.provisioning && !snapshot.provisioningTimedOut;
}

export interface PhonePairingAttemptLock {
  generation: number | null;
}

export function claimPhonePairingAttempt(
  lock: PhonePairingAttemptLock,
  generation: number,
): boolean {
  if (lock.generation === generation) return false;
  lock.generation = generation;
  return true;
}

export function releasePhonePairingAttempt(
  lock: PhonePairingAttemptLock,
  generation: number,
): boolean {
  if (lock.generation !== generation) return false;
  lock.generation = null;
  return true;
}

export interface PhonePairingQueuedRequest {
  generation: number;
}

export interface PhonePairingAttemptQueue<TRequest extends PhonePairingQueuedRequest> {
  active: TRequest | null;
  pending: TRequest | null;
}

export type PhonePairingQueueDecision = "start" | "queued" | "duplicate";

/** A newer request replaces the pending one, never the active one, so a late POST cannot replace a newer QR. */
export function queuePhonePairingAttempt<TRequest extends PhonePairingQueuedRequest>(
  queue: PhonePairingAttemptQueue<TRequest>,
  request: TRequest,
): PhonePairingQueueDecision {
  if (queue.active?.generation === request.generation
    || queue.pending?.generation === request.generation) return "duplicate";
  if (!queue.active) {
    queue.active = request;
    return "start";
  }
  queue.pending = request;
  return "queued";
}

export function completePhonePairingAttempt<TRequest extends PhonePairingQueuedRequest>(
  queue: PhonePairingAttemptQueue<TRequest>,
  generation: number,
): TRequest | null {
  if (queue.active?.generation !== generation) return null;
  const next = queue.pending;
  queue.active = next;
  queue.pending = null;
  return next;
}

export function invalidatePhonePairingAttempt(
  queue: PhonePairingAttemptQueue<PhonePairingQueuedRequest>,
  generation: number,
): void {
  if (queue.pending?.generation === generation) queue.pending = null;
}

interface PhonePairingWindowSnapshot {
  pairing: { code?: string; expiresAt?: number; token: string } | null;
}

const PAIRING_OPEN_FAILURE_MESSAGE =
  "device pairing did not open. check that remote access is on, then try again.";

export function companionPairingOpenFailure(
  companion: PhonePairingWindowSnapshot & { enabled: boolean; error?: string },
  previousToken: string | null = null,
  now = Date.now(),
): string | null {
  const stateFailure = companionStartFailure(companion);
  if (stateFailure) return stateFailure;
  const pairing = companion.pairing;
  if (
    !pairing
    || pairing.token === previousToken
    || !/^(?:dusk|omb)_pair_[A-Za-z0-9_-]{43}$/.test(pairing.token)
    || !/^\d{6}$/.test(pairing.code ?? "")
    || !Number.isFinite(pairing.expiresAt)
    || (pairing.expiresAt ?? 0) <= now
  ) {
    return PAIRING_OPEN_FAILURE_MESSAGE;
  }
  return null;
}

/** Ownership is checked again right before the close, so an older completion cannot cancel a newer QR. */
export async function closePhonePairingIfOwned<TClosed>(
  opened: PhonePairingWindowSnapshot,
  current: () => Promise<PhonePairingWindowSnapshot>,
  close: () => Promise<TClosed>,
  mayClose: () => boolean,
): Promise<boolean> {
  const token = opened.pairing?.token;
  if (!token || !mayClose()) return false;
  let latest: PhonePairingWindowSnapshot;
  try {
    latest = await current();
  } catch {
    return false;
  }
  if (!mayClose() || latest.pairing?.token !== token) return false;
  try {
    await close();
    return true;
  } catch {
    return false;
  }
}

export async function keepPhonePairingIfCurrent<T, TClosed>(
  open: () => Promise<T>,
  close: (opened: T) => Promise<TClosed>,
  isCurrent: () => boolean,
): Promise<T | null> {
  const result = await open();
  if (isCurrent()) return result;
  await close(result).catch(() => {});
  return null;
}

export interface PhoneSetupPollTimer {
  set: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clear: (timer: ReturnType<typeof setTimeout>) => void;
}

export function startNonOverlappingPhoneSetupPoll<T>(
  poll: () => Promise<T>,
  intervalMs: number,
  timer: PhoneSetupPollTimer = {
    set: (callback, delayMs) => setTimeout(callback, delayMs),
    clear: (handle) => clearTimeout(handle),
  },
): () => void {
  let stopped = false;
  let handle: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (stopped) return;
    handle = timer.set(() => {
      void Promise.resolve()
        .then(poll)
        .catch(() => {})
        .finally(schedule);
    }, intervalMs);
  };
  schedule();
  return () => {
    stopped = true;
    if (handle !== null) timer.clear(handle);
  };
}

const START_FAILURE_MESSAGE =
  "remote access could not start. try turning remote access on again.";

export function companionStartFailure(
  companion: { enabled: boolean; error?: string },
): string | null {
  if (companion.enabled && !companion.error) return null;
  return companion.error?.trim() || START_FAILURE_MESSAGE;
}
