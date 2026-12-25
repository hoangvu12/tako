import { useSyncExternalStore } from "react";

import type { CallStart, CallTrouble } from "../../../../../packages/shared/voice-call";
import type { VoiceServiceId } from "../../../../../packages/shared/voice-services";
import type { LiveCallState, LiveClient } from "../../../../../packages/shared/wire";
import { api, ApiError } from "@/state/api";
import { endCall, startCall } from "../call";
import { SOUND_PATHS } from "./sound-paths";

export type { CallTrouble };

export type CallPhase = "connecting" | "quiet" | "person" | "bot" | "your-turn" | "ending" | "trouble";

export interface CallTarget {
  botId: string;
  threadId: string;
}

export interface CallView extends CallTarget {
  callId?: string;
  /** The service on the line; absent until the server named it, and on a call the home computer's own voice holds. */
  service?: VoiceServiceId;
  phase: CallPhase;
  trouble?: CallTrouble;
  startedAt?: number;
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
  /** 0 to 1 each. Read once per frame, outside React. */
  levels(): { person: number; bot: number };
  mute(on: boolean): void;
  /** Saved on the bot; the call follows at once where its service can. `speed`: 0.5 to 2 in steps of 0.05. */
  change(patch: { voice?: string; speed?: number; language?: string }): void;
  /** The one button of a trouble that may pass: joins the call on hold again, or starts anew. */
  retry(): void;
  /** Ends the call, and closes a trouble. */
  hangUp(): void;
}

/** What a sound path does to its call. */
export interface CallHost {
  readonly target: CallTarget;
  start(offer?: string): Promise<CallStart>;
  phase(phase: "quiet" | "person" | "bot" | "your-turn"): void;
  /** The whole turn so far; a turn told again under its id replaces what it said. */
  words(turn: CallViewTurn): void;
  ended(trouble?: CallTrouble): void;
}

/** Carries sound between this page and whoever speaks for the bot. */
export interface SoundPath {
  levels(): { person: number; bot: number };
  mute(on: boolean): void;
  close(): void;
}

/** Resolves once sound can flow. A rejection with a `CallFailed` names the trouble. */
export type OpenSound = (host: CallHost, started: CallStart, muted: boolean) => Promise<SoundPath>;

export class CallFailed extends Error {
  constructor(readonly trouble: CallTrouble, readonly service?: VoiceServiceId) {
    super(trouble);
  }
}

const START_MS = 35_000;
const QUIET = { person: 0, bot: 0 };

let current: CallLink | null = null;
const watchers = new Set<() => void>();
const notify = () => { for (const watcher of watchers) watcher(); };

export const currentLink = (): CallLink | null => current;

/** The call on this page, or null. Also while it only shows a trouble. */
export function useCall(): CallView | null {
  return useSyncExternalStore(watchCall, viewNow, viewNow);
}

const viewNow = (): CallView | null => current?.view() ?? null;

function watchCall(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

/** Puts a link in the place every part of the page reads the call from. */
export function putOnLine(link: CallLink | null): void {
  current = link;
  notify();
}

const client = (): LiveClient => (window.takoDesktop ? "desktop" : "web");

async function askToStart(target: CallTarget, offer?: string): Promise<CallStart> {
  try {
    return await api<CallStart>("/api/voice/call/start", { method: "POST", body: JSON.stringify({ ...target, client: client(), ...(offer ? { offer } : {}) }), timeoutMs: START_MS });
  } catch (error) {
    if (!(error instanceof ApiError)) throw new CallFailed("network");
    const { trouble, service } = (error.body ?? {}) as { trouble?: CallTrouble; service?: VoiceServiceId };
    throw new CallFailed(trouble ?? "service", service);
  }
}

const endOnServer = (callId: string) => api("/api/voice/call/end", { method: "POST", body: JSON.stringify({ callId }) }).catch(() => undefined);

async function onServer(callId: string): Promise<boolean> {
  const { call } = await api<{ call: LiveCallState | null }>("/api/voice/call");
  return call?.callId === callId;
}

export function openCall(target: CallTarget): CallLink {
  current?.hangUp();
  let view: CallView = { ...target, phase: "connecting", muted: false, turns: [] };
  let sound: SoundPath | null = null;
  let started: CallStart | null = null;
  let attempt = 0;

  const set = (patch: Partial<CallView>) => {
    view = { ...view, ...patch };
    if (current === link) notify();
  };
  const closeSound = () => {
    attempt += 1;
    sound?.close();
    sound = null;
  };
  const trouble = (why: CallTrouble, service = view.service) => {
    closeSound();
    set({ phase: "trouble", trouble: why, ...(service ? { service } : {}) });
    // On hold the call still runs, so the rest of the page goes on treating the bot as on a call.
    if (why !== "network" || !view.callId) endCall(target.botId);
  };
  const backOnline = () => { if (view.trouble === "network") void reconnect(); };
  const leave = () => {
    window.removeEventListener("online", backOnline);
    closeSound();
    endCall(target.botId);
    if (current === link) putOnLine(null);
  };

  async function connect(): Promise<void> {
    closeSound();
    const mine = attempt;
    const live = () => mine === attempt;
    startCall(target.botId);
    set({ phase: "connecting", trouble: undefined });
    const host: CallHost = {
      target,
      start: async (offer) => {
        const answer = await askToStart(target, offer);
        if (!("call" in answer)) return answer;
        if (!live()) {
          void endOnServer(answer.call.callId);
          return answer;
        }
        started = answer;
        set({ callId: answer.call.callId, service: answer.call.service, turns: [] });
        return answer;
      },
      phase: (phase) => { if (live() && view.phase !== phase) set({ phase }); },
      words: (turn) => { if (live()) set({ turns: withTurn(view.turns, turn) }); },
      ended: (why) => {
        if (!live()) return;
        if (why) trouble(why);
        else leave();
      },
    };
    try {
      const answer = started ?? await host.start();
      if (!live()) return;
      const open = SOUND_PATHS["next" in answer ? answer.next : answer.sound.kind];
      if (!open) throw new CallFailed("service");
      const opened = await open(host, answer, view.muted);
      if (!live()) return opened.close();
      sound = opened;
      opened.mute(view.muted);
      set({ ...(view.phase === "connecting" ? { phase: "quiet" as const } : {}), startedAt: view.startedAt ?? Date.now() });
    } catch (error) {
      if (!live()) return;
      const failed = error instanceof CallFailed ? error : new CallFailed("service");
      if (view.callId && failed.trouble !== "network") {
        void endOnServer(view.callId);
        started = null;
        set({ callId: undefined });
      }
      trouble(failed.trouble, failed.service);
    }
  }

  async function reconnect(): Promise<void> {
    if (view.phase !== "trouble") return;
    try {
      if (view.callId && !await onServer(view.callId)) {
        started = null;
        set({ callId: undefined, startedAt: undefined });
      }
    } catch { return; }
    if (view.phase === "trouble") await connect();
  }

  const link: CallLink = {
    view: () => view,
    subscribe: watchCall,
    levels: () => sound?.levels() ?? QUIET,
    mute: (muted) => {
      sound?.mute(muted);
      set({ muted });
    },
    change: ({ voice, speed, language }) => {
      const patch = {
        ...(voice !== undefined && view.service ? { voices: { [view.service]: voice } } : {}),
        ...(speed !== undefined ? { voiceSpeed: String(speed) } : {}),
        ...(language !== undefined ? { voiceLanguage: language } : {}),
      };
      void api(`/api/bots/${target.botId}`, { method: "PATCH", body: JSON.stringify(patch) }).catch(() => undefined);
    },
    retry: () => void reconnect(),
    hangUp: () => {
      if (view.callId) void endOnServer(view.callId);
      leave();
    },
  };
  window.addEventListener("online", backOnline);
  putOnLine(link);
  void connect();
  return link;
}

export function withTurn(turns: readonly CallViewTurn[], turn: CallViewTurn): readonly CallViewTurn[] {
  const at = turns.findIndex(({ id }) => id === turn.id);
  if (at < 0) return turn.text ? [...turns, turn] : turns;
  return turn.text ? turns.with(at, turn) : turns.toSpliced(at, 1);
}
