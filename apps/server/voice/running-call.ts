import { randomUUID } from "node:crypto";

import { isOnlyStop, isOnlyYesOrNo } from "../../../packages/shared/call-consent.ts";
import type { LiveCallRecord, LiveCallState, LiveClient, LiveEndReason } from "../../../packages/shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Message } from "../store.ts";
import { CallResults } from "./call-results.ts";
import type { CallActivity, CallDeps, VoiceChoice } from "./call-deps.ts";
import type { CallLine, CallService, OpenCall, SayUpdate } from "./contract.ts";
import { HandOvers } from "./hand-overs.ts";
import { Heard } from "./heard.ts";
import { JobsOnTheWay } from "./jobs-on-the-way.ts";
import type { SoundPage } from "./sound-socket.ts";
import { spokenIn, type Spoken } from "./spoken.ts";
import type { VoiceTurn } from "./voice-turn.ts";
import { isSmallTalk } from "./small-talk.ts";
import type { Wishes } from "./wishes.ts";

export type Timer = ReturnType<typeof setTimeout>;

interface Repeat { is: "waiting" | "asked" | "begun" | "heard" }

export interface OpenCard {
  requestId: string;
  asks: Spoken;
  options: readonly string[];
  submitted: boolean;
  repeat: "none" | Repeat;
}

export interface Call {
  state: LiveCallState;
  auth: RequestAuth;
  phoneId: string | null;
  personKey: string | undefined;
  botName: string;
  service: CallService;
  line: CallLine | null;
  opening: AbortController;
  say: ReturnType<typeof spokenIn>;
  choice: VoiceChoice;
  page: SoundPage | null;
  pageCame: boolean;
  holdTimer: Timer | null;
  said: Array<OpenCall["history"][number]>;
  wentLive: boolean;
  heard: Heard;
  personSpokeOverVoice: boolean;
  talkedOver: readonly VoiceTurn[];
  voiceAnswered: boolean;
  owesWordOnJob: boolean;
  sinceThePersonSpoke: { lookUps: number; tooLongJobs: number };
  wishes: Wishes | null;
  personTurns: Map<string, number>;
  voiceTurns: VoiceTurn[];
  audibleUntil: number;
  cut: { turns: VoiceTurn[]; at: number; timer: Timer } | null;
  lastDecision: { at: number; copy: string } | null;
  jobs: JobsOnTheWay;
  activeJob: string | undefined;
  onTheWay: Set<string>;
  handOvers: HandOvers;
  results: CallResults;
  lastProgressAt: number;
  lastActivityAt: number;
  lastActivity: CallActivity;
  workStartedAt: number | null;
  workSteps: number;
  lastStep: string | null;
  lastStepAt: number;
  lastStatusAt: number;
  approval: OpenCard | null;
  question: OpenCard | null;
  waitingCards: Message[];
  announced: Set<string>;
  openCards: Set<string>;
  pendingCall: Set<string>;
  followedRequests: Set<string>;
  claimNextTerminal: boolean;
  stoppedTurn: string | undefined;
  queuedIds: Set<string>;
  typedTexts: Map<string, string>;
  saidSinceTask: Array<{ text: string }>;
  toldByBot: boolean;
  batches: Map<string, string[]>;
  drainBatch: string[] | null;
  settledAnswers: Set<string>;
  goodbye: boolean;
  timers: Set<Timer>;
  consentTimer: Timer | null;
  idleTimer: ReturnType<typeof setInterval> | null;
  unsubscribe: (() => void) | null;
  stats: { jobs: number; sentToBot: number; answers: number; approvals: number; nothingNew: number; lookUps: number; silences: number; replies: number; errors: string[] };
}

export interface NewCall {
  auth: RequestAuth;
  device?: string;
  botId: string;
  botName: string;
  threadId: string;
  client: LiveClient;
  calledFrom?: LiveCallState["calledFrom"];
  presetName?: string;
}

export function newCall(input: NewCall, service: CallService, deps: CallDeps, now: number): Call {
  const choice = deps.voice(input.botId, service);
  return {
    state: { callId: randomUUID(), botId: input.botId, threadId: input.threadId, client: input.client, service: service.id, ...(input.presetName ? { presetName: input.presetName } : {}), startedAt: now, status: "connecting", ...(service.takesPicksInCall ? { picksFrom: service.voiceList ?? service.id } : {}), ...(input.calledFrom ? { calledFrom: input.calledFrom } : {}) },
    auth: input.auth,
    phoneId: input.device ?? null,
    personKey: deps.personKey(input.auth),
    botName: input.botName,
    service,
    line: null,
    opening: new AbortController(),
    say: spokenIn(deps.language(input.threadId, choice.language)),
    choice,
    page: null,
    pageCame: false,
    holdTimer: null,
    said: [],
    wentLive: false,
    heard: new Heard(),
    personSpokeOverVoice: false,
    talkedOver: [],
    voiceAnswered: false,
    owesWordOnJob: false,
    sinceThePersonSpoke: { lookUps: 0, tooLongJobs: 0 },
    wishes: null,
    personTurns: new Map(),
    voiceTurns: [],
    audibleUntil: 0,
    cut: null,
    lastDecision: null,
    jobs: new JobsOnTheWay(),
    activeJob: undefined,
    onTheWay: new Set(),
    handOvers: new HandOvers(),
    results: new CallResults(),
    lastProgressAt: 0,
    lastActivityAt: now,
    lastActivity: "idle",
    workStartedAt: null,
    workSteps: 0,
    lastStep: null,
    lastStepAt: 0,
    lastStatusAt: 0,
    approval: null,
    question: null,
    waitingCards: [],
    announced: new Set(),
    openCards: new Set(),
    pendingCall: new Set(),
    followedRequests: new Set(),
    claimNextTerminal: false,
    stoppedTurn: undefined,
    queuedIds: new Set(),
    typedTexts: new Map(),
    saidSinceTask: [],
    toldByBot: false,
    batches: new Map(),
    drainBatch: null,
    settledAnswers: new Set(),
    goodbye: false,
    timers: new Set(),
    consentTimer: null,
    idleTimer: null,
    unsubscribe: null,
    stats: { jobs: 0, sentToBot: 0, answers: 0, approvals: 0, nothingNew: 0, lookUps: 0, silences: 0, replies: 0, errors: [] },
  };
}

export function leaveHold(state: LiveCallState, now: number): void {
  delete state.paused;
  if (state.heldAt === undefined) return;
  state.heldMs = (state.heldMs ?? 0) + now - state.heldAt;
  delete state.heldAt;
}

export function kindOfTalk({ approval, question, botName }: Call, said: string): "work" | "small-talk" | "nothing" {
  if (!said) return "nothing";
  return !approval && !question && isSmallTalk(said, botName) ? "small-talk" : "work";
}

export function secondsOf({ wentLive, state }: Call, now: number): number {
  return wentLive ? Math.max(0, Math.round((now - state.startedAt - (state.heldMs ?? 0)) / 1000)) : 0;
}

export function recordOf(call: Call, endReason: LiveEndReason, endedAt: number): LiveCallRecord {
  const { callId, botId, client, startedAt } = call.state;
  return { callId, botId, client, startedAt, endedAt, seconds: secondsOf(call, endedAt), endReason };
}

export function typedByCaller(call: Call, message: Message): boolean {
  if (message.peerAsk || message.aside || message.relayed || !message.sendId) return false;
  return message.sender?.id === call.personKey;
}

export const isToBeRepeated = ({ repeat }: OpenCard): boolean => repeat !== "none" && repeat.is !== "heard";

export function voiceWasInterrupted({ approval }: Call): void {
  if (approval && approval.repeat !== "none" && approval.repeat.is !== "heard") approval.repeat.is = "waiting";
}

export function voiceBegan(call: Call): void {
  const repeat = call.approval?.repeat ?? "none";
  if (repeat !== "none" && repeat.is === "asked") repeat.is = "begun";
  if (call.service.sound === "direct") voiceSounded(call);
}

export function voiceSounded({ approval, heard }: Call): void {
  if (!approval || approval.repeat === "none" || approval.repeat.is !== "begun") return;
  approval.repeat.is = "heard";
  if (isOnlyYesOrNo(heard.pending) && !isOnlyStop(heard.pending)) heard.consumeAll();
}

export function repeatOf(call: Call, open: OpenCard): Pick<SayUpdate, "kind" | "isStillOpen" | "whenAsked"> & Spoken {
  const repeat: Repeat = open.repeat = { is: "waiting" };
  return { kind: "approval", ...open.asks, isStillOpen: () => open.repeat === repeat && cardIsOpen(call, open.requestId), whenAsked: () => { repeat.is = "asked"; } };
}

export function cardIsOpen(call: Call, requestId: string): boolean {
  return call.openCards.has(requestId) && ![call.approval, call.question].some((card) => card?.requestId === requestId && card.submitted);
}
