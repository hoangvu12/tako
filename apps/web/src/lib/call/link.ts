import { useSyncExternalStore } from "react";

import type { CallStart, CallStartRefusal, CallTrouble } from "../../../../../packages/shared/voice-call";
import type { PresetNeed } from "../../../../../packages/shared/voice-presets";
import type { RefusedModel } from "../../../../../packages/shared/voice-services";
import type { LiveCallState, LiveClient, VoiceListId } from "../../../../../packages/shared/wire";
import type { Bot } from "@/state/store";
import { api, ApiError } from "@/state/api";
import { endCall, startCall } from "../call";
import { callChat, watchCallChat } from "./chat";
import { playEnded, playMuted, startRinging, stopRinging } from "./call-sounds";
import { SOUND_PATHS } from "./sound-paths";

export type { CallTrouble };

export type CallPhase = "connecting" | "quiet" | "person" | "bot" | "ending" | "trouble" | "paused";

export interface CallTarget {
  botId: string;
  threadId: string;
}

export interface PickedInCall { voices?: Bot["voices"]; speed?: number; language?: string }

export const waitsForNextCall = ({ callId, picksFrom }: Pick<CallView, "callId" | "picksFrom">, { voices, speed, language }: PickedInCall): boolean =>
  callId !== undefined && (language !== undefined || (speed !== undefined && !picksFrom) || (voices !== undefined && !(picksFrom && picksFrom in voices)));

export interface CallView extends CallTarget {
  callId?: string;
  service?: LiveCallState["service"];
  presetName?: string;
  picksFrom?: VoiceListId;
  /** A pick made during this call is heard from the next one on. */
  pickWaits?: true;
  phase: CallPhase;
  trouble?: CallTrouble;
  serviceLineLost?: boolean;
  refusedLanguage?: string;
  failedService?: CallStartRefusal["failedService"];
  failedThinker?: CallStartRefusal["failedThinker"];
  need?: PresetNeed;
  refusedModel?: RefusedModel;
  device?: string;
  startedAt?: number;
  heldAt?: number;
  muted: boolean;
  turns: readonly CallViewTurn[];
}

export interface CallViewTurn {
  id: string;
  who: "person" | "bot";
  text: string;
  final: boolean;
}

export interface CallLink {
  view(): CallView;
  subscribe(changed: () => void): () => void;
  levels(): { person: number; bot: number };
  mute(on: boolean): void;
  change(picked: PickedInCall): void;
  retry(): void;
  pause(): void;
  resume(): void;
  hangUp(): void;
}

export interface CallHost {
  readonly target: CallTarget;
  start(offer?: string): Promise<CallStart>;
  phase(phase: "quiet" | "person" | "bot"): void;
  words(turn: CallViewTurn): void;
  ended(trouble?: CallTrouble, details?: TroubleDetails): void;
}

export interface SoundPath {
  levels(): { person: number; bot: number };
  mute(on: boolean): void;
  close(pausing?: boolean): void;
}

export type OpenSound = (host: CallHost, started: CallStart) => Promise<SoundPath>;

type TroubleDetails = Pick<CallView, "service" | "serviceLineLost" | "refusedLanguage" | "refusedModel" | "failedService" | "failedThinker" | "need" | "device">;
const NO_TROUBLE: Partial<CallView> = { trouble: undefined, serviceLineLost: undefined, refusedLanguage: undefined, refusedModel: undefined, failedService: undefined, failedThinker: undefined, need: undefined, device: undefined };

export class CallFailed extends Error {
  constructor(readonly trouble: CallTrouble, readonly details: TroubleDetails = {}) {
    super(trouble);
  }
}

const COMES_BACK: ReadonlySet<CallTrouble> = new Set(["network", "bot-away", "not-ready"]);
const isHeld = ({ trouble, callId }: Pick<CallView, "trouble" | "callId">): boolean => trouble !== undefined && COMES_BACK.has(trouble) && callId !== undefined;
export const isOver = (call: CallView): boolean => call.phase === "trouble" && !isHeld(call);
const START_MS = 35_000;
const RING_FADES_FROM_ROOM_MS = 200;
const QUIET = { person: 0, bot: 0 };

let current: CallLink | null = null;
let ringingOut: Promise<unknown> | null = null;
const watchers = new Set<() => void>();
const notify = () => { for (const watcher of watchers) watcher(); };

export const currentLink = (): CallLink | null => current;

export function useCall(): CallView | null {
  return useSyncExternalStore(watchCall, viewNow, viewNow);
}

const viewNow = (): CallView | null => current?.view() ?? null;

function watchCall(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

export function setCurrentLink(link: CallLink | null): void {
  current = link;
  notify();
}

const client = (): LiveClient => {
  const phone = document.documentElement.dataset.mobileApp;
  return window.takoDesktop ? "desktop" : phone === "ios" || phone === "android" ? phone : "web";
};

const NOT_READY = new Set([502, 503, 504]);

function troubleWithoutReason({ status, body }: ApiError): CallTrouble {
  if ((body as { code?: string } | undefined)?.code === "moved") return "bot-moving";
  return NOT_READY.has(status) ? "not-ready" : "app-failed";
}

async function askToStart(target: CallTarget, held: string | undefined, offer?: string): Promise<CallStart> {
  try {
    return await api<CallStart>("/api/voice/call/start", { method: "POST", body: JSON.stringify({ ...target, client: client(), ...(held ? { callId: held } : {}), ...(offer ? { offer } : {}) }), timeoutMs: START_MS });
  } catch (error) {
    if (!(error instanceof ApiError)) throw new CallFailed("network");
    const { trouble, language, service, refusedModel, failedService, failedThinker, need, device } = (error.body ?? {}) as Partial<CallStartRefusal>;
    throw new CallFailed(trouble ?? troubleWithoutReason(error), { service, serviceLineLost: trouble === "network", refusedLanguage: language, refusedModel, failedService, failedThinker, need, device });
  }
}

const endOnServer = (callId: string) => api("/api/voice/call/end", { method: "POST", keepalive: true, body: JSON.stringify({ callId }) }).catch(() => undefined);

async function onServer(callId: string): Promise<boolean> {
  const { call } = await api<{ call: LiveCallState | null }>("/api/voice/call");
  return call?.callId === callId;
}

export function openCall(target: CallTarget): CallLink {
  current?.hangUp();
  let view: CallView = { ...target, phase: "connecting", muted: false, turns: [] };
  let sound: SoundPath | null = null;
  let started: CallStart | null = null;
  let asking: Promise<unknown> | null = null;
  let attempt = 0;
  let seenRunning: string | undefined;

  const set = (patch: Partial<CallView>) => {
    view = { ...view, ...patch };
    if (current === link) notify();
  };
  const closeSound = (pausing = false) => {
    attempt += 1;
    stopRinging();
    sound?.close(pausing);
    sound = null;
  };
  const hold = () => {
    closeSound(true);
    started = null;
    view = { ...view, heldAt: view.heldAt ?? Date.now() };
  };
  const trouble = (why: CallTrouble, details: TroubleDetails) => {
    const held = isHeld({ trouble: why, callId: view.callId });
    if (held) hold();
    else closeSound();
    playEnded();
    set({ ...NO_TROUBLE, ...details, service: details.service ?? view.service, phase: "trouble", trouble: why });
    if (!held) endCall(target.botId);
  };
  const backOnline = () => { if (view.trouble === "network" && view.callId !== undefined) void reconnect(); };
  const leftByThePage = () => { if (view.callId) void endOnServer(view.callId); };
  const stopWatching = watchCallChat(() => {
    const call = callChat()?.state().liveCall;
    if (call && call.callId !== view.callId) return;
    if (call && call.status !== "ended") seenRunning = call.callId;
    else if (call?.trouble === "bot-away") seenRunning = undefined;
    else if (seenRunning !== undefined && seenRunning === view.callId && (view.phase === "paused" || isHeld(view))) leave();
  });
  const leave = () => {
    stopWatching();
    window.removeEventListener("online", backOnline);
    window.removeEventListener("pagehide", leftByThePage);
    if (asking) ringingOut = asking;
    closeSound();
    if (view.phase !== "trouble") playEnded();
    endCall(target.botId);
    if (current === link) setCurrentLink(null);
  };

  async function connect(): Promise<void> {
    closeSound();
    const mine = attempt;
    const live = () => mine === attempt;
    startCall(target.botId);
    startRinging();
    set({ ...NO_TROUBLE, phase: "connecting" });
    const host: CallHost = {
      target,
      start: async (offer) => {
        if (ringingOut) await ringingOut;
        ringingOut = null;
        if (!live()) throw new CallFailed("ended");
        const asked = askToStart(target, view.callId, offer);
        asking = asked.then((answer) => (live() || !("call" in answer) ? undefined : endOnServer(answer.call.callId)), () => undefined);
        const answer = await asked.finally(() => { if (live()) asking = null; });
        if (!("call" in answer) || !live()) return answer;
        started = answer;
        if (answer.call.callId !== view.callId) set({ turns: [], startedAt: undefined, heldAt: undefined });
        set({ callId: answer.call.callId, service: answer.call.service, presetName: answer.call.presetName, picksFrom: answer.call.picksFrom, pickWaits: undefined });
        return answer;
      },
      phase: (phase) => { if (live() && view.phase !== phase) set({ phase }); },
      words: (turn) => { if (live()) set({ turns: withTurn(view.turns, turn) }); },
      ended: (why, details = {}) => {
        if (!live()) return;
        if (why) trouble(why, details);
        else leave();
      },
    };
    try {
      const answer = started ?? await host.start();
      if (!live()) return;
      const open = SOUND_PATHS["next" in answer ? answer.next : answer.sound.kind];
      if (!open) throw new CallFailed("app-failed");
      const opened = await open(host, answer);
      if (!live()) return opened.close();
      sound = opened;
      stopRinging();
      setTimeout(() => { if (live()) opened.mute(view.muted); }, RING_FADES_FROM_ROOM_MS);
      set({ ...(view.phase === "connecting" ? { phase: "quiet" as const } : {}), startedAt: view.startedAt === undefined ? Date.now() : view.startedAt + (view.heldAt === undefined ? 0 : Date.now() - view.heldAt), heldAt: undefined });
    } catch (error) {
      if (!live()) return;
      if (!(error instanceof CallFailed)) console.warn("call: could not start", error);
      const failed = error instanceof CallFailed ? error : new CallFailed("app-failed");
      const serviceNeverJoined = failed.details.serviceLineLost && view.startedAt === undefined;
      if (view.callId && (serviceNeverJoined || !COMES_BACK.has(failed.trouble))) {
        void endOnServer(view.callId);
        started = null;
        set({ callId: undefined });
      }
      trouble(failed.trouble, failed.details);
    }
  }

  async function reconnect(): Promise<void> {
    if (view.phase !== "trouble") return;
    const mine = attempt;
    try {
      if (view.callId && view.trouble !== "bot-away" && !await onServer(view.callId)) {
        started = null;
        set({ callId: undefined, startedAt: undefined, heldAt: undefined });
      }
    } catch { return; }
    if (mine === attempt) await connect();
  }

  const link: CallLink = {
    view: () => view,
    subscribe: watchCall,
    levels: () => sound?.levels() ?? QUIET,
    mute: (muted) => {
      sound?.mute(muted);
      playMuted(muted);
      set({ muted });
    },
    change: (picked) => {
      const { voices, speed, language } = picked;
      if (waitsForNextCall(view, picked)) set({ pickWaits: true });
      const patch = {
        ...(voices ? { voices } : {}),
        ...(speed !== undefined ? { voiceSpeed: String(speed) } : {}),
        ...(language !== undefined ? { voiceLanguage: language } : {}),
      };
      void api(`/api/bots/${target.botId}`, { method: "PATCH", body: JSON.stringify(patch) }).catch(() => undefined);
    },
    retry: () => void reconnect(),
    pause: () => {
      if (!sound) return;
      hold();
      set({ phase: "paused" });
    },
    resume: () => { if (view.phase === "paused") void connect(); },
    hangUp: () => {
      if (view.callId) void endOnServer(view.callId);
      leave();
    },
  };
  window.addEventListener("online", backOnline);
  window.addEventListener("pagehide", leftByThePage);
  setCurrentLink(link);
  void connect();
  return link;
}

export function withTurn(turns: readonly CallViewTurn[], turn: CallViewTurn): readonly CallViewTurn[] {
  const at = turns.findIndex(({ id }) => id === turn.id);
  if (at < 0) return turn.text ? [...turns, turn] : turns;
  return turn.text ? turns.with(at, turn) : turns.toSpliced(at, 1);
}
