import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { PERSON_STOPPED_TURN_NAME } from "../../../packages/shared/client-cancel.ts";
import { LIVE_COPY } from "../../../packages/shared/live-approval.ts";
import type { CallFrame } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState, WireTask } from "../../../packages/shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Message, StoreChange } from "../store.ts";
import { CallBusyError, CallSignedOutError, CallTroubleError } from "./call-errors.ts";
import { CallRefused, LanguageRefused, ModelRefused, type CallLine, type CallService, type KeyedCallService, type OpenCall, type SayUpdate, type ServiceEvent } from "./contract.ts";
import type { CallActivity, CallDeps, VoiceChoice } from "./call-deps.ts";
import {
  CallController, CONSENT_SETTLE_MS, GOODBYE_MS, PAGE_RETURN_MS, PAUSE_LIMIT_MS, IDLE_CHECK_MS, PROGRESS_INTERVAL_MS,
} from "./controller.ts";
import { TRAILING_WORDS_MS } from "./jobs-on-the-way.ts";
import { createBotReads } from "./look-ups/bot-reads.ts";
import { createLookUps } from "./look-ups/look-ups.ts";
import type { TypedInChat } from "./typed-in-chat.ts";

const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const session = (id: string): RequestAuth => ({
  kind: "session", via: "cookie", scopes: ["admin"],
  session: { id, tokenHash: "x".repeat(64), label: "Safari", scopes: ["admin"], createdAt: 0, lastSeenAt: 0, expiresAt: 0 },
});
const BOT = { botId: "bot1", botName: "Ada", threadId: "t1" };
const KEY = "a-key-nobody-may-see";

class ScriptedLine implements CallLine {
  readonly given: OpenCall;
  readonly tell: (event: ServiceEvent) => void;
  readonly answer = "answer-sdp";
  readonly said: SayUpdate[] = [];
  readonly notes: string[] = [];
  readonly takesPictures = [];
  readonly typedIn: string[] = [];
  readonly taken: string[] = [];
  readonly answered: Array<[string, string]> = [];
  readonly silent: string[] = [];
  readonly changes: object[] = [];
  readonly heardMs: Array<[string, number]> = [];
  microphone = 0;
  closed = false;
  constructor(given: OpenCall, tell: (event: ServiceEvent) => void) { this.given = given; this.tell = tell; }
  sound(pcm: Uint8Array) { this.microphone += pcm.length; }
  readonly goesTo: string[] = [];
  took(jobId: string, to: "new-work" | "running-work") { this.taken.push(jobId); this.goesTo.push(to); }
  answerCalled(id: string, text: string, then: "speak" | "stay-silent") {
    this.answered.push([id, text]);
    if (then === "stay-silent") this.silent.push(id);
  }
  asksAtOnce = true;
  say(update: SayUpdate) {
    this.said.push(update);
    if (this.asksAtOnce) update.whenAsked?.();
  }
  typedInChat({ text }: TypedInChat) { this.typedIn.push(text); }
  readonly keepsTo: unknown[] = [];
  keepTo(wishes: unknown) { this.keepsTo.push(wishes); }
  note(text: string) { this.notes.push(text); }
  heard(turnId: string, ms: number) { this.heardMs.push([turnId, ms]); }
  change(patch: object) { this.changes.push(patch); }
  close(): void | Promise<void> { this.closed = true; }
}

function setup(overrides: Partial<CallDeps> = {}, kind: Partial<KeyedCallService> = {}) {
  const listeners = new Set<(change: StoreChange) => void>();
  const lines: ScriptedLine[] = [];
  const states: Array<LiveCallState | null> = [];
  const logs: string[] = [];
  const queue = new Set<string>();
  const settings = { readTypedReplies: true, idleMinutes: 5 };
  const kept: Array<{ who: string; text: string; notHeard?: true }> = [];
  const choice: VoiceChoice = { voice: "sol", speed: 1, language: "en", picks: {}, pause: "normal", words: [] };
  const chat: Message[] = [];
  let activity: CallActivity = "idle";
  let messages = 0;
  const service: KeyedCallService = {
    id: "deepgram", sound: "relay", saysResults: "own-words", outputRate: 24_000, tellsSilence: true,
    models: {}, acts: () => ({ pause: true, words: true }), languages: () => ["en"], speeds: () => ({ kind: "range", min: 0.5, max: 1.5, step: 0.05 }),
    voices: async () => [], checkKey: async () => ({ ok: true }),
    open: async (given, tell) => { const line = new ScriptedLine(given, tell); lines.push(line); return line; },
    ...kind,
  };
  const send = vi.fn<CallDeps["send"]>(async () => ({ kind: "started", messageId: `m${++messages}` }));
  const respond = vi.fn<CallDeps["respond"]>(async () => ({ ok: true }));
  const recordCall = vi.fn<CallDeps["recordCall"]>();
  const callEnded = vi.fn<CallDeps["callEnded"]>();
  const deps: CallDeps = {
    store: { onChange: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
    send, respond,
    queued: (_bot, _thread, id) => queue.has(id),
    hasMovedAway: () => false,
    waitsForAnotherBot: () => false,
    signedIn: () => true,
    personKey: (auth) => (auth.kind === "session" ? `p_${auth.session.id}` : undefined),
    activity: () => activity,
    broadcast: ({ call }) => { states.push(call); },
    service: () => ({ service, key: KEY }),
    settings: () => settings,
    voice: () => ({ ...choice }),
    opening: () => ({ instructions: "Be Ada.", lookUps: [], history: [{ who: "person", text: "hello" }], likely: ["vi"] }),
    language: () => "en",
    lookUp: createLookUps({ path: () => chat, visibleTasks: () => [], visibleThreads: () => [{ threadId: "t1", busy: activity !== "idle" } as WireTask], isAllHere: () => true, callWords: { read: () => [] }, commandOutput: async () => null, savedOutput: () => ({ text: "", isError: true }), pullRequest: async () => ({ pull: null }), now: Date.now }, createBotReads(() => [])).answer,
    speakable: (text) => text.split(/(?<=[.!?])\s+/).filter(Boolean),
    gist: async (_bot, answer) => `In short: ${answer.split(". ")[0]}.`,
    writeTask: async () => null, ownWorkMeant: () => false,
    otherBots: () => [], stopBot: async () => false,
    callEnded,
    words: { put: (_call, turn) => { kept.push({ who: turn.who, text: turn.text, ...(turn.notHeard ? { notHeard: true } : {}) }); } },
    recordCall,
    log: (line) => { logs.push(line); },
    ...overrides,
  };
  const controller = new CallController(deps);
  const emit = (change: StoreChange) => { for (const listener of listeners) listener(change); };
  const settle = () => vi.advanceTimersByTimeAsync(0);
  let turns = 0;
  const line = () => lines.at(-1)!;
  return {
    controller, send, respond, recordCall, callEnded, lines, states, logs, queue, settings, choice, chat, kept, emit, settle, line,
    message: (m: Partial<Message> & { id: string }) => emit({ type: "message", threadId: "t1", message: { role: "bot", kind: "text", ...m } as Message }),
    patch: (m: Partial<Message> & { id: string }) => emit({ type: "message.patch", threadId: "t1", message: { role: "bot", kind: "text", ...m } as Message }),
    setActivity: async (next: CallActivity) => { activity = next; emit({ type: "bot", botId: "bot1" }); await settle(); },
    start: (input: Partial<Parameters<CallController["start"]>[0]> = {}) => controller.start({ auth: owner, ...BOT, client: "desktop", ...input }),
    join: (auth = owner, callId = controller.current()!.callId) => {
      const frames: CallFrame[] = [];
      let sound = 0, closed = false;
      const page = { tell: (frame: CallFrame) => { frames.push(frame); }, sound: (pcm: Uint8Array) => { sound += pcm.length; }, close: () => { closed = true; } };
      const joined = controller.soundOf(callId, auth)?.(page);
      return { frames, call: joined!, joined: Boolean(joined), sound: () => sound, closed: () => closed };
    },
    looksUp: async (name: string) => {
      line().tell({ type: "look-up", lookUpId: "l1", name, args: {} });
      await settle();
    },
    hear: (text: string) => line().tell({ type: "person-words", turnId: `person-${++turns}`, text, final: true }),
    speak: (turnId: string, text: string, seconds: number) => {
      line().tell({ type: "voice-words", turnId, text, final: false });
      line().tell({ type: "sound", turnId, pcm: new Uint8Array(seconds * 24_000 * 2) });
    },
    ask: async (jobId: string, request?: string) => {
      line().tell({ type: "job", jobId, ...(request ? { writtenTask: request } : {}) });
      await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS + 1);
    },
    type: (text: string, more: Partial<Message> = {}) => emit({ type: "message", threadId: "t1", message: { id: `typed-${++turns}`, role: "user", kind: "text", text, sendId: `s${turns}`, ...more } as Message }),
    sent: () => send.mock.calls.map(([{ text }]) => text),
    said: (kind?: SayUpdate["kind"]) => line().said.filter((update) => !kind || update.kind === kind).map((update) => update.full),
  };
}

async function onCall(overrides: Partial<CallDeps> = {}, kind: Partial<KeyedCallService> = {}) {
  const t = setup(overrides, kind);
  await t.start();
  return { ...t, page: t.join() };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("a call's start and end", () => {
  it("opens the service with its key, the bot's voice and the chat so far, and keeps the key to itself", async () => {
    const t = setup();
    const answer = await t.start({ client: "ios" });
    expect(t.line().given).toEqual({ key: KEY, voice: "sol", speed: 1, language: "en", picks: {}, pause: "normal", words: [], likely: ["vi"], instructions: "Be Ada.", lookUps: [], history: [{ who: "person", text: "hello" }] });
    expect(answer).toMatchObject({ call: { botId: "bot1", threadId: "t1", client: "ios", service: "deepgram", status: "live" }, sound: { kind: "relay", outputRate: 24_000 } });
    expect(t.states.map((state) => state?.status)).toEqual(["connecting", "live"]);
    t.controller.shutdown();
    expect(JSON.stringify([answer, t.states, t.logs])).not.toContain(KEY);
  });

  it("lets the app quit only once the line of a call hung up just before has closed", async () => {
    const t = setup();
    await t.start();
    let hasClosed = () => {}, hasQuit = false;
    t.line().close = () => new Promise<void>((resolve) => { hasClosed = resolve; });
    t.controller.end(t.controller.current()!.callId);
    const quitting = t.controller.shutdown().then(() => { hasQuit = true; });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(hasQuit).toBe(false);
    hasClosed();
    await quitting;
    expect(hasQuit).toBe(true);
  });

  it("asks the page for its offer first where the page sends sound to the service itself", async () => {
    const t = setup({}, { sound: "direct" });
    expect(await t.start()).toEqual({ next: "offer" });
    expect(t.controller.current()).toBeNull();
    expect(await t.start({ offer: "offer-sdp" })).toMatchObject({ sound: { kind: "direct", answer: "answer-sdp" } });
    expect(t.line().given.offer).toBe("offer-sdp");
  });

  it("holds a call whose sound goes straight to the service a minute after its page is gone, and not while it is here", async () => {
    const t = setup({}, { sound: "direct" });
    await t.start({ offer: "offer-sdp" });
    const callId = t.controller.current()!.callId;
    const page = t.join();
    await vi.advanceTimersByTimeAsync(PAGE_RETURN_MS + 1_000);
    page.call.gone(false);
    await vi.advanceTimersByTimeAsync(PAGE_RETURN_MS - 1_000);
    expect(t.controller.current()?.paused).toBeUndefined();
    expect(t.line().closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.controller.current()).toMatchObject({ callId, status: "live", paused: true });
    expect(t.line().closed).toBe(true);
    await expect(t.start({ offer: "offer-sdp" })).resolves.toMatchObject({ call: { callId, status: "live" } });
  });

  it("stops the clock as soon as the caller's page is gone, and takes no time off when that page comes back to the same line", async () => {
    const t = setup({}, { sound: "direct" });
    await t.start({ offer: "offer-sdp" });
    const page = t.join();
    await vi.advanceTimersByTimeAsync(10_000);
    page.call.gone(false);
    const goneAt = Date.now();
    expect(t.states.at(-1)).toMatchObject({ status: "live", heldAt: goneAt });
    await vi.advanceTimersByTimeAsync(5_000);
    const back = t.join();
    expect(t.states.at(-1)).not.toHaveProperty("heldAt");
    expect(t.states.at(-1)).not.toHaveProperty("heldMs");
    back.call.gone(false);
    const goneAgainAt = Date.now();
    await vi.advanceTimersByTimeAsync(PAGE_RETURN_MS);
    expect(t.states.at(-1)).toMatchObject({ paused: true, heldAt: goneAgainAt });
  });

  it("ends a call whose sound goes straight to the service when its page never came, and leaves no record of it", async () => {
    const t = setup({}, { sound: "direct" });
    await t.start({ offer: "offer-sdp" });
    await vi.advanceTimersByTimeAsync(PAGE_RETURN_MS);
    expect(t.line().closed).toBe(true);
    expect(t.controller.current()).toBeNull();
    expect(t.recordCall).not.toHaveBeenCalled();
  });

  it("refuses a second call while one is opening, and says which one runs", async () => {
    const t = setup();
    const first = t.start();
    await expect(t.start({ client: "ios" })).rejects.toMatchObject({ call: { client: "desktop" } });
    await expect(t.start()).rejects.toBeInstanceOf(CallBusyError);
    await first;
    expect(t.lines).toHaveLength(1);
  });

  it("says when nothing is set up", async () => {
    const t = setup({ service: () => ({ trouble: "nothing-set-up" }) });
    await expect(t.start()).rejects.toMatchObject({ trouble: "nothing-set-up" });
    expect(t.controller.current()).toBeNull();
  });

  it.each([["refused", "key"], ["allowance", "allowance"], ["network", "network"], ["service", "service"]] as const)("tells the page %s at the start as the trouble %s, and is free again", async (why, trouble) => {
    const t = setup({}, { open: async () => { throw new CallRefused(why, "a detail for the log"); } });
    const failed = await t.start().catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(CallTroubleError);
    expect(failed).toMatchObject({ trouble, service: "deepgram" });
    expect(t.states.at(-1)).toMatchObject({ status: "ended", trouble });
    expect(t.controller.current()).toBeNull();
    expect(t.recordCall).not.toHaveBeenCalled();
  });

  it("names the chosen language when that is why the service took no call", async () => {
    const t = setup({}, { open: async () => { throw new LanguageRefused("ca"); } });
    await expect(t.start()).rejects.toMatchObject({ trouble: "service", service: "deepgram", details: { language: "ca" } });
  });

  it("names the picked model when the service refuses it, at the start and just after", async () => {
    const refusedModel = { service: "deepgram", use: "answering", id: "gpt-5.5", name: "GPT-5.5" } as const;
    const atStart = setup({}, { open: async () => { throw new ModelRefused("deepgram", "answering", { id: "gpt-5.5", name: "GPT-5.5" }); } });
    await expect(atStart.start()).rejects.toMatchObject({ trouble: "service", service: "deepgram", details: { refusedModel } });
    expect(atStart.states.at(-1)).toMatchObject({ status: "ended", trouble: "service", refusedModel });
    const after = await onCall();
    after.line().tell({ type: "closed", why: "service", refusedModel });
    expect(after.page.frames.at(-1)).toEqual({ type: "ended", trouble: "service", refusedModel });
    expect(after.states.at(-1)).toMatchObject({ status: "ended", trouble: "service", refusedModel });
  });

  it("tells a page that joins after the service ended the call why it ended, and no one else", async () => {
    const refusedModel = { service: "elevenlabs", use: "voice", id: "eleven_v3_conversational", name: "Eleven v3 Conversational" } as const;
    const t = setup();
    await t.start();
    const { callId } = t.controller.current()!;
    t.line().tell({ type: "closed", why: "service", refusedModel });
    expect(t.join(session("someone-else"), callId).joined).toBe(false);
    const late = t.join(owner, callId);
    expect(late.frames).toEqual([{ type: "ended", trouble: "service", refusedModel }]);
    expect(late.closed()).toBe(true);
  });

  it.each([["refused", "key", "error"], ["allowance", "allowance", "error"], ["service", "service", "error"], ["expired", undefined, "expired"], ["done", undefined, "hung-up"]] as const)(
    "tells the page when the service ends a running call: %s", async (why, trouble, endReason) => {
      const t = await onCall();
      t.line().tell({ type: "closed", why });
      expect(t.page.frames.at(-1)).toEqual({ type: "ended", ...(trouble ? { trouble } : {}) });
      expect(t.page.closed()).toBe(true);
      expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason, ...(trouble ? { trouble } : {}) });
    });

  it("hangs up once: the line, the page and the state all end, and no other call id does it", async () => {
    const t = await onCall();
    expect(t.controller.end("another")).toBeNull();
    const { callId } = t.controller.current()!;
    expect(t.controller.end(callId)).toMatchObject({ status: "ended", endReason: "hung-up" });
    expect(t.line().closed).toBe(true);
    expect(t.page.closed()).toBe(true);
    expect(t.controller.end(callId)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets go of a service that opens only after the person hung up", async () => {
    const opened: { line?: ScriptedLine; resolve?: (line: CallLine) => void } = {};
    const t = setup({}, { open: (given, tell) => new Promise((resolve) => { opened.line = new ScriptedLine(given, tell); opened.resolve = resolve; }) });
    const starting = t.start();
    t.controller.end(t.controller.current()!.callId);
    opened.resolve!(opened.line!);
    await expect(starting).rejects.toBeInstanceOf(CallTroubleError);
    expect(opened.line!.closed).toBe(true);
    expect(t.controller.current()).toBeNull();
  });

  it("says that a call ended while the service was still opening, not that the service could not be reached", async () => {
    const opensUntilStopped: CallService["open"] = (_given, _tell, signal) => new Promise((_open, refuse) => { signal.addEventListener("abort", () => refuse(new CallRefused("network", "stopped"))); });
    const hungUp = setup({}, { open: opensUntilStopped });
    const ringing = hungUp.start();
    hungUp.controller.end(hungUp.controller.current()!.callId);
    await expect(ringing).rejects.toMatchObject({ trouble: "ended" });

    const signedOut = setup({}, { open: opensUntilStopped });
    const ringingToo = signedOut.start({ auth: session("s1") });
    signedOut.controller.sessionRevoked("s1");
    await expect(ringingToo).rejects.toBeInstanceOf(CallSignedOutError);
  });

  it("holds a call whose page dropped: the service's line closes at once, and the same call goes on when the page asks again", async () => {
    const t = await onCall();
    const callId = t.controller.current()!.callId;
    t.page.call.gone(false);
    expect(t.lines[0]!.closed).toBe(true);
    expect(t.controller.current()).toMatchObject({ callId, status: "live", paused: true });
    await vi.advanceTimersByTimeAsync(PAGE_RETURN_MS * 5);
    expect(await t.start({ callId })).toMatchObject({ call: { callId, status: "live" } });
    expect(t.join().joined).toBe(true);
    t.controller.end(callId);
    expect(t.recordCall).toHaveBeenCalledTimes(1);
  });

  it.each([{ failedThinker: {} }, { failedThinker: { said: "Not logged in." } }, { need: { kind: "download" as const, model: "phonon", bytes: 5, downloads: ["phonon"] } }])("tells the page which part ended the call: %j", async (part) => {
    const t = await onCall();
    t.line().tell({ type: "closed", why: "service", ...part });
    expect(t.page.frames.at(-1)).toMatchObject({ type: "ended", trouble: "service", ...part });
  });

  it("names the service that was lost when it is not the call's own", async () => {
    const t = await onCall();
    t.line().tell({ type: "closed", why: "network", failedService: "deepgram" });
    expect(t.page.frames.at(-1)).toEqual({ type: "ended", trouble: "network", failedService: "deepgram" });
  });

  it("holds a running call whose line to the service dropped, tells the page, and writes one record for the call that went on", async () => {
    const t = await onCall();
    const callId = t.controller.current()!.callId;
    t.line().tell({ type: "closed", why: "network" });
    expect(t.page.frames.at(-1)).toEqual({ type: "ended", trouble: "network" });
    expect(t.page.closed()).toBe(true);
    expect(t.controller.current()).toMatchObject({ callId, status: "live", paused: true });
    expect(t.recordCall).not.toHaveBeenCalled();
    expect(await t.start({ callId })).toMatchObject({ call: { callId, status: "live" } });
    expect(t.lines).toHaveLength(2);
    t.controller.end(callId);
    expect(t.recordCall).toHaveBeenCalledTimes(1);
  });

  it("keeps a held call when the service cannot be reached on the way back, and goes on with that same call on the next try", async () => {
    let isDown = false;
    const lines: ScriptedLine[] = [];
    const t = await onCall({}, { open: async (given, tell) => {
      if (isDown) throw new CallRefused("network", "no answer");
      lines.push(new ScriptedLine(given, tell));
      return lines.at(-1)!;
    } });
    const callId = t.controller.current()!.callId;
    lines[0]!.tell({ type: "closed", why: "network" });
    isDown = true;
    await expect(t.start({ callId })).rejects.toMatchObject({ trouble: "network" });
    expect(t.controller.current()).toMatchObject({ callId, status: "live", paused: true });
    expect(t.recordCall).not.toHaveBeenCalled();
    isDown = false;
    expect(await t.start({ callId })).toMatchObject({ call: { callId, status: "live" } });
    expect(t.join().joined).toBe(true);
    t.controller.end(callId);
    expect(t.recordCall).toHaveBeenCalledTimes(1);
  });

  it("lets the page that names its call go on with it while its old connection still looks open, and nobody else", async () => {
    const t = await onCall();
    const callId = t.controller.current()!.callId;
    await expect(t.start()).rejects.toBeInstanceOf(CallBusyError);
    await expect(t.start({ callId, auth: session("other") })).rejects.toBeInstanceOf(CallBusyError);
    expect(t.lines[0]!.closed).toBe(false);
    expect(await t.start({ callId })).toMatchObject({ call: { callId, status: "live" } });
    expect(t.lines[0]!.closed).toBe(true);
    expect(t.page.closed()).toBe(true);
    expect(t.lines).toHaveLength(2);
  });

  it("ends at once when the page was closed", async () => {
    const t = await onCall();
    t.page.call.gone(true);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "hung-up" });
  });

  it("closes the service's line when the page pauses the call, and keeps the call for half an hour", async () => {
    const t = await onCall();
    const first = t.line();
    t.page.call.pause();
    expect(first.closed).toBe(true);
    expect(t.page.closed()).toBe(true);
    expect(t.controller.current()).toMatchObject({ status: "live", paused: true });
    first.tell({ type: "closed", why: "done" });
    await vi.advanceTimersByTimeAsync(PAUSE_LIMIT_MS - 1_000);
    expect(t.controller.current()).toMatchObject({ status: "live", paused: true });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "idle" });
  });

  it("resumes a paused call for whoever started it, on a new line that knows what was said, and counts no paused time", async () => {
    const t = await onCall();
    const callId = t.controller.current()!.callId;
    t.hear("Is the build green?");
    await vi.advanceTimersByTimeAsync(10_000);
    t.page.call.pause();
    const heldAt = Date.now();
    expect(t.states.at(-1)).toMatchObject({ paused: true, heldAt });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(t.start({ auth: session("other") })).rejects.toBeInstanceOf(CallBusyError);
    expect(await t.start()).toMatchObject({ call: { callId, status: "live" }, sound: { kind: "relay" } });
    expect(t.controller.current()).toMatchObject({ heldMs: 10 * 60_000 });
    expect(t.controller.current()).not.toHaveProperty("paused");
    expect(t.controller.current()).not.toHaveProperty("heldAt");
    expect(t.lines).toHaveLength(2);
    expect(t.line().given.history).toEqual([{ who: "person", text: "hello" }, { who: "person", text: "Is the build green?" }]);
    expect(t.join().joined).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    t.controller.end(callId);
    expect(t.recordCall.mock.calls[0]![0].record.seconds).toBe(30);
  });

  it("goes on with a held call on the settings as they are then", async () => {
    const t = await onCall({ language: (_thread, choice) => choice });
    t.choice.language = "vi";
    await t.setActivity("working");
    t.page.call.pause();
    const changed = { voice: "luna", speed: 1.2, picks: { answering: "gpt-5.5" }, pause: "patient", words: ["Nguyễn"] } as const;
    Object.assign(t.choice, changed);
    await t.start();
    expect(t.line().given).toMatchObject({ ...changed, language: "vi" });
  });

  it("ends a held call whose picked model is refused when it goes on, and names the model", async () => {
    const refusedModel = { service: "deepgram", use: "answering", id: "gpt-5.5", name: "GPT-5.5" } as const;
    const lines: ScriptedLine[] = [];
    const t = await onCall({}, { open: async (given, tell) => {
      if (lines.length) throw new ModelRefused("deepgram", "answering", { id: "gpt-5.5", name: "GPT-5.5" });
      lines.push(new ScriptedLine(given, tell));
      return lines[0]!;
    } });
    t.page.call.pause();
    await expect(t.start()).rejects.toMatchObject({ trouble: "service", details: { refusedModel } });
    expect(t.states.at(-1)).toMatchObject({ status: "ended", refusedModel });
    expect(t.controller.current()).toBeNull();
  });

  it("tells the returning page of a held call which model was refused just after the call went on", async () => {
    const refusedModel = { service: "elevenlabs", use: "voice", id: "eleven_v3_conversational", name: "Eleven v3 Conversational" } as const;
    const t = await onCall();
    const { callId } = t.controller.current()!;
    t.page.call.pause();
    await t.start();
    t.line().tell({ type: "closed", why: "service", refusedModel });
    expect(t.join(owner, callId).frames).toEqual([{ type: "ended", trouble: "service", refusedModel }]);
    expect(t.controller.current()).toBeNull();
  });

  it("asks a paused call's page for a new offer before it resumes where the page sends sound to the service itself", async () => {
    const t = setup({}, { sound: "direct" });
    await t.start({ offer: "offer-sdp" });
    const callId = t.controller.current()!.callId;
    t.join().call.pause();
    expect(await t.start()).toEqual({ next: "offer" });
    expect(t.controller.current()).toMatchObject({ callId, paused: true });
    expect(await t.start({ offer: "second-offer" })).toMatchObject({ call: { callId }, sound: { kind: "direct" } });
    expect(t.line().given.offer).toBe("second-offer");
  });

  it("gives a call's sound only to whoever started it", async () => {
    const t = setup();
    await t.start({ auth: session("mine") });
    expect(t.join(session("other")).joined).toBe(false);
    expect(t.join(session("mine")).joined).toBe(true);
  });

  it("hangs up after the idle minutes without speech or work, and not while the bot works", async () => {
    const t = await onCall();
    await t.setActivity("working");
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(t.controller.current()?.status).toBe("live");
    await t.setActivity("idle");
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    t.message({ id: "u1", role: "user", text: "still there?" });
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(t.controller.current()?.status).toBe("live");
    await vi.advanceTimersByTimeAsync(60_000 + IDLE_CHECK_MS);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "idle" });
  });

  it("ends when its chat or its bot is deleted", async () => {
    for (const change of [{ type: "thread.deleted", threadId: "t1" }, { type: "bot.deleted", botId: "bot1" }] as StoreChange[]) {
      const t = await onCall();
      t.emit(change);
      await t.settle();
      expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "deleted" });
    }
  });

  it("ends a phone's call when that phone is unpaired, and refuses it another", async () => {
    const t = setup();
    await t.start({ device: "phone-1", client: "ios" });
    expect(t.controller.deviceRevoked("phone-2")).toBeNull();
    expect(t.controller.deviceRevoked("phone-1")).toMatchObject({ status: "ended", endReason: "signed-out" });
    await expect(t.start({ device: "phone-1", client: "ios" })).rejects.toBeInstanceOf(CallSignedOutError);
    await expect(t.start()).resolves.toBeTruthy();
  });

  it("ends when the sign-in that started it is revoked, or found gone while the person still talks", async () => {
    const revoked = setup();
    await revoked.start({ auth: session("s1") });
    expect(revoked.controller.sessionRevoked("s2")).toBeNull();
    expect(revoked.controller.sessionRevoked("s1")).toMatchObject({ endReason: "signed-out" });

    let signedIn = true;
    const gone = await onCall({ signedIn: () => signedIn });
    signedIn = false;
    gone.hear("still here");
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_MS);
    expect(gone.states.at(-1)).toMatchObject({ status: "ended", endReason: "signed-out" });
  });

  it("leaves one record of a call a page was on, with its length and nothing said, and none of one nobody joined", async () => {
    const t = await onCall();
    const { callId, startedAt } = t.controller.current()!;
    t.hear("what is on my calendar");
    await vi.advanceTimersByTimeAsync(61_400);
    t.controller.end(callId);
    t.controller.shutdown();
    expect(t.recordCall.mock.calls).toEqual([[{
      threadId: "t1", botName: "Ada",
      record: { callId, botId: "bot1", client: "desktop", startedAt, endedAt: startedAt + 61_400, seconds: 61, endReason: "hung-up" },
    }]]);
    const alone = setup();
    await alone.start();
    alone.controller.shutdown();
    expect(alone.recordCall).not.toHaveBeenCalled();
  });

  it("ends cleanly when the record cannot be written", async () => {
    const t = await onCall({ recordCall: () => { throw new Error("disk full"); } });
    t.controller.shutdown();
    expect(t.controller.current()).toBeNull();
    expect(t.logs.at(-1)).toContain("errors=record");
    await expect(t.start()).resolves.toBeTruthy();
  });

  it("logs numbers and never what was said", async () => {
    const t = await onCall();
    t.hear("my secret plan");
    await t.ask("j1", "the secret plan");
    t.controller.shutdown();
    expect(t.logs.join("\n")).toContain("jobs=1");
    expect(t.logs.join("\n")).not.toContain("secret");
  });
});

describe("what the page gets", () => {
  it("carries the microphone to the service and the voice to the page, with whose turn it is", async () => {
    const t = await onCall();
    t.page.call.sound(new Uint8Array(640));
    expect(t.line().microphone).toBe(640);
    t.line().tell({ type: "person-started" });
    t.line().tell({ type: "person-stopped" });
    t.hear("hi");
    t.speak("v1", "Hello there.", 1);
    t.line().tell({ type: "voice-words", turnId: "v1", text: "Hello there.", final: true });
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    expect(t.page.frames).toEqual([
      { type: "open" },
      { type: "person", speaking: true },
      { type: "person", speaking: false },
      { type: "words", id: "person-1", who: "person", text: "hi", final: true },
      { type: "voice", turn: "v1" },
      { type: "words", id: "v1", who: "bot", text: "Hello there.", final: false },
      { type: "words", id: "v1", who: "bot", text: "Hello there.", final: true },
      { type: "voice-end", turn: "v1" },
    ]);
    expect(t.page.sound()).toBe(48_000);
  });

  it("stops a voice that is talked over, also one the service already sent whole, and keeps only what was heard of it", async () => {
    const t = await onCall();
    t.speak("v1", "one two three four five six seven eight nine ten", 10);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(4_000);
    t.line().tell({ type: "person-started" });
    expect(t.page.frames.at(-1)).toEqual({ type: "stop", turn: "v1" });
    t.page.call.heard("v1", 4_000);
    expect(t.line().heardMs).toEqual([["v1", 4_000]]);
    expect(t.page.frames.at(-1)).toEqual({ type: "words", id: "v1", who: "bot", text: "one two three four", final: true });
    expect(t.kept).toEqual([{ who: "bot", text: "one two three four" }]);
  });

  it("leaves alone a voice the page has played to its end, however soon after it the person speaks", async () => {
    const t = await onCall();
    t.speak("v1", "All of it.", 1);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(1_000);
    t.page.call.heard("v1", 1_000);
    t.line().tell({ type: "person-started" });
    expect(t.page.frames.some((frame) => frame.type === "stop")).toBe(false);
    expect(t.line().heardMs).toEqual([]);
    t.controller.shutdown();
    expect(t.kept).toEqual([{ who: "bot", text: "All of it." }]);
  });

  it("keeps every word of a voice that ended while the stop was on its way, its length rounded to a millisecond", async () => {
    const t = await onCall();
    t.speak("v1", "All of it.", 1.0004);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(990);
    t.line().tell({ type: "person-started" });
    t.page.call.heard("v1", 1_000);
    expect(t.kept).toEqual([{ who: "bot", text: "All of it." }]);
  });

  it("keeps of two voices in a row only what was heard of each when the person talks over the first", async () => {
    const t = await onCall();
    t.speak("v1", "one two three four five six seven eight nine ten", 10);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    t.speak("v2", "The result is in.", 2);
    t.line().tell({ type: "voice-stopped", turnId: "v2" });
    await vi.advanceTimersByTimeAsync(4_000);
    t.line().tell({ type: "person-started" });
    t.page.call.heard("v1", 4_000);
    t.page.call.heard("v2", 0);
    expect(t.line().heardMs).toEqual([["v1", 4_000], ["v2", 0]]);
    t.controller.shutdown();
    expect(t.kept).toEqual([{ who: "bot", text: "one two three four" }]);
  });

  it("keeps the whole of a voice that ended before the next one was talked over", async () => {
    const t = await onCall();
    t.speak("v1", "All of it.", 1);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    t.speak("v2", "one two three four", 4);
    await vi.advanceTimersByTimeAsync(2_000);
    t.page.call.heard("v1", 1_000);
    t.line().tell({ type: "person-started" });
    t.page.call.heard("v2", 1_000);
    t.controller.shutdown();
    expect(t.kept).toEqual([{ who: "bot", text: "All of it." }, { who: "bot", text: "one" }]);
  });

  it("keeps only what was heard when the person hangs up in the middle of a voice, and nothing of one that waited behind it", async () => {
    const t = await onCall();
    t.speak("v1", "one two three four five six seven eight nine ten", 10);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    t.speak("v2", "The result is in.", 2);
    await vi.advanceTimersByTimeAsync(4_000);
    t.controller.end(t.controller.current()!.callId);
    expect(t.kept).toEqual([{ who: "bot", text: "one two three four" }]);
  });

  it("keeps only what was heard when the person talks over a voice and hangs up before the page has answered", async () => {
    const t = await onCall();
    t.speak("v1", "one two three four five six seven eight nine ten", 10);
    await vi.advanceTimersByTimeAsync(4_000);
    t.line().tell({ type: "person-started" });
    await vi.advanceTimersByTimeAsync(500);
    t.controller.end(t.controller.current()!.callId);
    expect(t.kept).toEqual([{ who: "bot", text: "one two three four" }]);
  });

  it("does not stop a voice that has long been heard to its end", async () => {
    const t = await onCall();
    t.speak("v1", "All of it.", 1);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(3_000);
    t.line().tell({ type: "person-started" });
    expect(t.page.frames.some((frame) => frame.type === "stop")).toBe(false);
    t.controller.shutdown();
    expect(t.kept).toEqual([{ who: "bot", text: "All of it." }]);
  });

  it("lets the service follow a new speed or voice at once, and leaves a new language for the next call", async () => {
    const t = await onCall();
    t.choice.speed = 1.25;
    await t.setActivity("idle");
    expect(t.line().changes).toEqual([{ speed: 1.25 }]);
    t.choice.language = "fr";
    await t.setActivity("idle");
    expect(t.line().changes).toHaveLength(1);
  });
});

describe("work handed to the bot", () => {
  it("sends the task the voice wrote and not the words it heard, while the voice goes on", async () => {
    const t = await onCall();
    const { callId } = t.controller.current()!;
    t.hear("wat is on mike callender");
    await t.ask("j1", "Look up today's calendar.");
    expect(t.send.mock.calls).toEqual([[{ auth: owner, botId: "bot1", threadId: "t1", text: "Look up today's calendar.", callId }]]);
    expect(t.line().taken).toEqual(["j1"]);
    expect(t.line().notes).toEqual([LIVE_COPY.working]);
  });

  it("starts nothing for a task over 8000 characters, and tells the voice so", async () => {
    const t = await onCall();
    t.hear("compare these laptops");
    await t.ask("j1", "x".repeat(8_001));
    expect(t.send).not.toHaveBeenCalled();
    expect([t.line().taken, t.line().answered]).toEqual([[], [["j1", expect.stringContaining("8000 characters")]]]);
    await t.ask("j2", "x".repeat(8_000));
    expect(t.sent()).toEqual(["x".repeat(8_000)]);
  });

  it("sends each task when the voice writes two from one sentence", async () => {
    const t = await onCall();
    t.hear("check my calendar and then my mail");
    await t.ask("j1", "Check today's calendar.");
    await t.ask("j2", "Check the mail.");
    expect(t.sent()).toEqual(["Check today's calendar.", "Check the mail."]);
    expect(t.said()).toEqual([]);
  });

  it("has the task written from the call for a voice that writes none, and sends the heard words only when that fails", async () => {
    const writeTask = vi.fn<CallDeps["writeTask"]>(async () => "Compare the weight of the Falcon and the Heron.");
    const t = await onCall({ writeTask });
    t.hear("I am looking at the Falcon and the Heron");
    t.hear("which one is lighter");
    await t.ask("j1");
    expect(writeTask).toHaveBeenCalledWith("bot1", [{ who: "person", text: "I am looking at the Falcon and the Heron" }, { who: "person", text: "which one is lighter" }]);
    writeTask.mockResolvedValue(null);
    t.hear("and the cheapest");
    await t.ask("j2");
    expect(t.sent()).toEqual(["Compare the weight of the Falcon and the Heron.", "and the cheapest"]);
  });

  it("has a bare stop written out from the call too, so it names who was meant just before, also while the bot itself works", async () => {
    const writeTask = vi.fn<CallDeps["writeTask"]>(async () => "Stop Rigel's mail sweep.");
    const t = await onCall({ writeTask });
    t.hear("is Rigel still on the mail sweep");
    await t.ask("j0", "Check whether Rigel is still on the mail sweep.");
    await t.setActivity("working");
    t.hear("end it");
    await t.ask("j1");
    expect(writeTask.mock.lastCall![1].map(({ text }) => text)).toEqual(["is Rigel still on the mail sweep", "end it"]);
    writeTask.mockResolvedValue(null);
    t.hear("stop");
    await t.ask("j2");
    expect(t.sent().slice(1)).toEqual(["Stop Rigel's mail sweep.", "stop"]);
  });

  it("keeps what came before a stop when the voice had not answered it", async () => {
    const t = await onCall({ writeTask: async () => null, ownWorkMeant: () => true });
    await t.setActivity("working");
    t.hear("tell them the deliveries must");
    t.line().tell({ type: "person-started" });
    t.hear("stop");
    await t.ask("j1");
    expect(t.sent()).toEqual(["tell them the deliveries must stop"]);
  });

  it("passes a bare stop on without having it written out when only the bot's own work can be meant", async () => {
    const writeTask = vi.fn<CallDeps["writeTask"]>(() => new Promise(() => {}));
    const t = await onCall({ writeTask, ownWorkMeant: () => true });
    await t.setActivity("working");
    t.hear("stop");
    await t.ask("j1");
    expect(t.sent()).toEqual(["stop"]);
    await t.setActivity("idle");
    t.hear("stop");
    await t.ask("j2");
    expect(t.sent()).toEqual(["stop"]);
    expect(writeTask).toHaveBeenCalledTimes(1);
  });

  it.each([["has just finished saying", 5_000], ["was cut off saying", 100]])("goes by what the voice %s too when a bare stop may mean somebody else", async (_what, laterMs) => {
    const ownWorkMeant = vi.fn<CallDeps["ownWorkMeant"]>(() => false);
    const t = await onCall({ ownWorkMeant });
    await t.setActivity("working");
    t.speak("v1", "Rigel is still on the mail sweep.", 2);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(laterMs);
    t.line().tell({ type: "person-started" });
    t.hear("stop");
    await t.ask("j1");
    expect(ownWorkMeant.mock.lastCall![2].map(({ text }) => text)).toContain("Rigel is still on the mail sweep.");
  });

  it("starts nothing for a hand-over without a task while nothing was heard, and has nobody asked to repeat", async () => {
    const t = await onCall();
    await t.ask("j1");
    expect(t.send).not.toHaveBeenCalled();
    expect(t.said()).toEqual([]);
    expect(t.line().taken).toEqual([]);
    expect(t.line().answered).toEqual([["j1", expect.stringMatching(/^Nothing was started.*No work is going on\..*Say nothing now/)]]);
  });

  it("says only the bot's final answer, once, for the job it answers", async () => {
    const t = await onCall();
    t.hear("check my mail");
    await t.ask("j1");
    t.message({ id: "b1", text: "Let me look.", requestMessageId: "m1" });
    const answer = { id: "b2", text: "You have two new emails. One is from Sam.", requestMessageId: "m1", turnTerminal: true };
    t.patch(answer);
    t.patch({ ...answer, turnSucceeded: true });
    await t.settle();
    expect(t.line().said).toEqual([{ kind: "result", resultId: "b2", jobId: "j1", full: "You have two new emails. One is from Sam.", gist: "You have two new emails. One is from Sam.", when: "at-a-pause" }]);
  });

  it("has a voice that reads word for word say the short version", async () => {
    const t = await onCall({}, { saysResults: "exact" });
    t.hear("check my mail");
    await t.ask("j1");
    t.patch({ id: "b2", text: "You have two new emails. One is from Sam.", requestMessageId: "m1", turnTerminal: true });
    await t.settle();
    expect(t.line().said).toEqual([expect.objectContaining({ kind: "result", gist: "In short: You have two new emails." })]);
  });

  it("says a result that comes back from background work after the turn ended", async () => {
    const t = await onCall();
    t.hear("compare the laptops");
    await t.ask("j1");
    t.patch({ id: "b1", text: "I started on it in the background.", requestMessageId: "m1", turnTerminal: true });
    await t.settle();
    t.message({ id: "b2", text: "The comparison is ready.", automation: { routineId: "t2", runId: "r1", name: "Compare the laptops", trigger: "thread", executionThreadId: "t2", scheduledFor: 0 } });
    await t.settle();
    expect(t.said("result").at(-1)).toBe("The comparison is ready.");
  });

  it("points at the chat when the work ends without an answer, and not while a request waits in the queue", async () => {
    const t = await onCall();
    t.hear("do it");
    await t.ask("j1");
    await t.setActivity("working");
    t.send.mockImplementationOnce(async () => { t.queue.add("q1"); return { kind: "queued", queueId: "q1" }; });
    t.hear("and then the weather");
    await t.ask("j2");
    await t.setActivity("idle");
    expect(t.said()).toEqual([]);
    t.queue.clear();
    t.message({ id: "m9", role: "user", text: "and then the weather", via: "call", queueId: "q1" });
    await t.setActivity("working");
    await t.setActivity("idle");
    expect(t.said()).toEqual([LIVE_COPY.noAnswer]);
  });

  it("says that it stopped after a stop, and takes the next job as new work", async () => {
    const t = await onCall({ ownWorkMeant: () => true });
    t.hear("compare the laptops");
    await t.ask("j1", "Compare the laptops.");
    await t.setActivity("working");
    t.send.mockImplementationOnce(async ({ text }) => {
      t.message({ id: "m-stop", role: "user", text, via: "call" });
      t.patch({ id: "b1", text: "The Falcon", turnId: "u1", turnTerminal: true, requestMessageId: "m1" });
      t.message({ id: "s1", kind: "activity", tool: { name: PERSON_STOPPED_TURN_NAME, ok: true }, turnId: "u1" });
      await t.setActivity("idle");
      return { kind: "started", messageId: "m-stop" };
    });
    t.hear("stop");
    await t.ask("j2", "stop");
    expect(t.said()).toEqual([LIVE_COPY.stopped]);
    t.hear("what is the weather");
    await t.ask("j3", "Look up the weather.");
    expect(t.line().goesTo.at(-1)).toBe("new-work");
  });

  it("says nothing when the work ends without an answer because it waits for another bot, and then says that one's result", async () => {
    let isWaiting = true;
    const t = await onCall({ waitsForAnotherBot: () => isWaiting });
    t.hear("ask Bo for the totals");
    await t.ask("j1", "Ask Bo for the totals.");
    await t.setActivity("working");
    await t.setActivity("idle");
    expect(t.said()).toEqual([]);
    isWaiting = false;
    await t.setActivity("working");
    t.message({ id: "a1", text: "Bo counts 12.", turnTerminal: true, requestMessageId: "m1" });
    await t.setActivity("idle");
    expect(t.said()).toEqual([expect.stringContaining("Bo counts 12.")]);
  });

  it("answers spoken lines that ran together once, even when a typed one came last", async () => {
    const t = await onCall();
    t.settings.readTypedReplies = false;
    await t.setActivity("working");
    t.send.mockImplementationOnce(async () => { t.queue.add("q1"); return { kind: "queued", queueId: "q1" }; });
    t.hear("what is the weather");
    await t.ask("j1");
    t.queue.clear();
    t.message({ id: "m1", role: "user", text: "what is the weather", via: "call", queueId: "q1" });
    t.message({ id: "m2", role: "user", text: "in Utrecht", sendId: "s2", queueId: "q2" });
    t.patch({ id: "b1", text: "Sunny in Utrecht.", requestMessageId: "m2", turnTerminal: true });
    await t.settle();
    await t.setActivity("idle");
    expect(t.said()).toEqual(["Sunny in Utrecht."]);
  });

  it("tells the voice, without having it said, what the bot is doing", async () => {
    const t = await onCall();
    await t.setActivity("working");
    t.message({ id: "a1", kind: "activity", tool: { name: "gmail", spoken: "Reading your inbox" } });
    t.message({ id: "a2", kind: "activity", tool: { name: "mcp__team-notes__query_database", summary: "SELECT secrets FROM /Users/someone", spoken: "Asking the notes" } });
    await t.settle();
    expect(t.line().notes).toEqual(["Progress: Reading your inbox"]);
    await vi.advanceTimersByTimeAsync(PROGRESS_INTERVAL_MS + 31_000);
    const status = t.line().notes.at(-1)!;
    expect(status).toContain("2 steps");
    expect(status).toContain("last step: Asking the notes");
    expect(status).not.toMatch(/secrets|Users/);
    expect(t.said()).toEqual([]);
    await t.setActivity("idle");
    const before = t.line().notes.length;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(t.line().notes).toHaveLength(before);
  });

  it("reads the answer to what the caller typed, with what they typed, and nobody else's", async () => {
    const t = await onCall();
    t.message({ id: "u1", role: "user", text: "kun je mij verstaan", sendId: "s1" });
    t.message({ id: "p1", role: "user", text: "Bo asks: is it ready?", peerAsk: { botId: "bo", name: "Bo" }, sendId: "s2" });
    t.message({ id: "r1", role: "user", text: "Ada asks: is it ready?", relayed: true, sendId: "s3" });
    t.message({ id: "u2", role: "user", text: "from Sam", sendId: "s4", sender: { name: "Sam", id: "p_sam" } });
    await t.settle();
    for (const [id, text] of [["u1", "Ja, ik versta je."], ["p1", "Yes."], ["r1", "Yes."], ["u2", "Hi Sam."]]) t.patch({ id: `b-${id}`, text, requestMessageId: id, turnTerminal: true });
    await t.settle();
    expect(t.said()).toHaveLength(1);
    expect(t.said()[0]).toContain("kun je mij verstaan");
    expect(t.said()[0]).toContain("Ja, ik versta je.");
  });

  it("gives the service nothing about a typed exchange when reading typed replies is off", async () => {
    const t = await onCall();
    t.settings.readTypedReplies = false;
    t.message({ id: "u1", role: "user", text: "also book a table", sendId: "s1" });
    await t.setActivity("working");
    t.message({ id: "a1", kind: "activity", tool: { name: "mcp__resy__book", spoken: "Booking at Luigi's" } });
    await vi.advanceTimersByTimeAsync(31_000 + IDLE_CHECK_MS);
    t.patch({ id: "b1", text: "Booked for eight.", requestMessageId: "u1", turnTerminal: true });
    await t.setActivity("idle");
    expect(t.said()).toEqual([]);
    expect(t.line().notes).toEqual([]);
  });

  it("ends the call instead of asking to repeat when the caller's sign-in is gone", async () => {
    const t = await onCall({ send: async () => { throw new CallSignedOutError(); } });
    t.hear("what is on my calendar");
    await t.ask("j1");
    expect(t.said()).toEqual([]);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "signed-out" });
  });

  it("says so when a request could not be sent", async () => {
    const t = await onCall({ send: async () => { throw new Error("offline"); } });
    t.hear("check my mail");
    await t.ask("j1");
    expect(t.said()).toEqual(["The request could not be sent: offline"]);
    expect(t.controller.current()?.status).toBe("live");
  });
});

describe("asked again", () => {
  const RESULT = { id: "b1", text: "The Falcon is lighter.", requestMessageId: "m1", turnTerminal: true, at: 5 };

  it("gives the bot one more job at most while nothing new is heard, however the voice words it, and refuses the rest in silence", async () => {
    const t = await onCall();
    t.hear("check whether my results came");
    const wordings = ["Check whether the results came.", "Look if there are results.", "See if results are back.", "Check for the results again.", "Find out about the results.", "Any results yet?", "Look up the results.", "Check the results once more.", "Read the results."];
    for (const [nth, wording] of wordings.entries()) await t.ask(`j${nth}`, wording);
    expect(t.sent()).toEqual(wordings.slice(0, 2));
    expect(t.line().taken).toEqual(["j0", "j1"]);
    expect(t.line().silent).toEqual(["j2", "j3", "j4", "j5", "j6", "j7", "j8"]);
    expect(t.line().answered.at(-1)![1]).toMatch(/^Nothing was started/);
    expect(t.said()).toEqual([]);
    t.type("the blood test I mean");
    await t.ask("j9", "Check the results of the blood test.");
    expect(t.sent().at(-1)).toBe("Check the results of the blood test.");
  });

  it.each([
    ["a changed number", [["a table for four", "Book a table for four."], ["for five", "Book a table for five."], ["no, four after all", "Book a table for four."]]],
    ["a job taken up again after a stop", [["check the mail", "Check the mail."], ["stop", "stop"], ["do check the mail after all", "Check the mail."]]],
    ["a changed sign", [["set the freezer to minus five", "Set the freezer to -5."], ["plus five", "Set the freezer to +5."]]],
    ["signs behind a letter", [["search for C", "Search for C"], ["C plus plus", "Search for C++"]]],
    ["the same words asked for again", [["is it done yet", "Compare the laptops."], ["is it done now", "Compare the laptops."]]],
  ] as const)("gives the bot every job after new words from the person: %s", async (_what, turns) => {
    const t = await onCall();
    for (const [nth, [words, request]] of turns.entries()) {
      t.hear(words);
      await t.ask(`j${nth}`, request);
      await t.setActivity("working");
    }
    expect(t.sent()).toEqual(turns.map(([, request]) => request));
    expect(t.line().answered).toEqual([]);
  });

  it.each(["Hello?", "હેલો", "xin chào Ada", "Cám ơn em nhé, tạm biệt", "Hi Ada, can you hear me?", "thanks a lot", "bye"])("starts no job on a greeting or thanks, whatever job the voice writes beside it, and has the voice answer: %s", async (words) => {
    const t = await onCall();
    t.hear(words);
    await t.ask("j1", "Check the leaderboard and clean up the downloads.");
    expect([t.sent(), t.line().taken, t.line().silent]).toEqual([[], [], []]);
    expect(t.line().answered).toEqual([["j1", expect.stringContaining("Answer that yourself now")]]);
    t.hear("check the leaderboard");
    await t.ask("j2", "Check the leaderboard.");
    expect(t.sent()).toEqual(["Check the leaderboard."]);
  });

  it.each(["hello, check the leaderboard", "thanks, now stop", "say hello to Sam", "hey what's the weather"])("starts the job that comes with a greeting: %s", async (words) => {
    const t = await onCall();
    t.hear(words);
    await t.ask("j1", "The job.");
    expect(t.sent()).toEqual(["The job."]);
  });

  it("starts the job asked for before a greeting", async () => {
    const t = await onCall();
    t.hear("check the leaderboard");
    t.hear("hello?");
    await t.ask("j1", "Check the leaderboard.");
    expect(t.sent()).toEqual(["Check the leaderboard."]);
  });

  it("does a finished job again when the words that ask for it arrive just after the hand-over", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    t.patch(RESULT);
    await t.ask("j2", "Find the lighter laptop.");
    t.line().tell({ type: "job", jobId: "j3", writtenTask: "Find the lighter laptop." });
    await vi.advanceTimersByTimeAsync(200);
    t.hear("check it again");
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.sent()).toHaveLength(3);
    expect(t.line().taken).toEqual(["j1", "j2", "j3"]);
  });

  it("tells the voice whether a job is new work or goes to the work that runs", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    t.hear("only silver ones");
    await t.ask("j2", "Only silver laptops.");
    t.patch(RESULT);
    t.patch({ ...RESULT, id: "b2", requestMessageId: "m2" });
    await t.setActivity("idle");
    t.hear("and the weather");
    await t.ask("j3", "Look up the weather.");
    expect(t.sent()).toEqual(["Find the lighter laptop.", "Only silver laptops.", "Look up the weather."]);
    expect(t.line().goesTo).toEqual(["new-work", "running-work", "new-work"]);
  });

  it("still answers a voice whose look-up fails", async () => {
    const t = await onCall({ lookUp: async () => { throw new Error("the disk is full"); } });
    await t.looksUp("list_bots");
    expect(t.line().answered).toEqual([["l1", expect.stringContaining("could not be looked up")]]);
  });

  it("lets a voice that wants to say nothing be silent, and wakes nobody", async () => {
    const t = await onCall();
    t.hear("Sam, can you close the door");
    t.line().tell({ type: "silence", silenceId: "q1" });
    await t.settle();
    expect(t.line().silent).toEqual(["q1"]);
    expect(t.said()).toEqual([]);
    expect(t.sent()).toEqual([]);
  });

  it("has the voice say once that it is on a job before it may be silent about it", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    t.line().tell({ type: "silence", silenceId: "q1" });
    t.line().tell({ type: "silence", silenceId: "q2" });
    expect(t.line().answered.map(([id]) => id)).toEqual(["q1", "q2"]);
    expect(t.line().silent).toEqual(["q2"]);
  });

  it("still hands over the words of a job when the voice is silent right after giving it", async () => {
    const t = await onCall({ writeTask: async (_bot, said) => said.at(-1)!.text });
    t.hear("which laptop is lighter");
    t.speak("v1", "I will look.", 0.1);
    t.line().tell({ type: "job", jobId: "j1" });
    t.line().tell({ type: "silence", silenceId: "q1" });
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS + 1);
    expect(t.sent()).toEqual(["which laptop is lighter"]);
  });

  it("lets a voice look eight times in a row, and then not again before the person speaks", async () => {
    const t = await onCall();
    for (let look = 0; look < 10; look += 1) await t.looksUp("check_on_work");
    expect(t.line().silent).toHaveLength(2);
    t.line().tell({ type: "person-started" });
    await t.looksUp("check_on_work");
    expect(t.line().silent).toHaveLength(2);
  });

  it("asks once for a shorter job, and is then silent about jobs that are too long until the person speaks", async () => {
    const t = await onCall(), tooLong = "word ".repeat(20_000);
    for (const jobId of ["j1", "j2", "j3"]) await t.ask(jobId, tooLong);
    expect(t.line().silent).toHaveLength(2);
    t.line().tell({ type: "person-started" });
    await t.ask("j4", tooLong);
    expect(t.line().silent).toHaveLength(2);
    expect(t.sent()).toEqual([]);
  });

  it("tells that this chat works while a job of the call runs", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    await t.setActivity("working");
    await t.looksUp("check_on_work");
    expect(t.line().answered.at(-1)![1]).toMatch(/^This chat: working\.\nNo result has come back/);
  });

  it("does not say that work is about to start after a result, also while a hand-over with nothing new is being weighed", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    t.patch(RESULT);
    await t.settle();
    t.line().tell({ type: "job", jobId: "j2" });
    await t.looksUp("check_on_work");
    expect(t.line().answered.at(-1)).toEqual(["l1", expect.stringMatching(/^This chat: not working right now\.\nThe last result came .*The Falcon is lighter\./)]);
  });

  it("shows what the bot waits for", async () => {
    const t = await onCall();
    t.message({ id: "q1", kind: "options", card: { title: "Your bot has a question", subtitle: "Which account?", options: ["Main", "Savings"], requestId: "r7" } });
    await t.settle();
    await t.looksUp("check_on_work");
    expect(t.line().answered[0]![1]).toMatch(/waiting for the user.*Which account\?.*Savings/);
  });

  it("shows neither what was typed during the call nor its answer when typed messages are not for the voice", async () => {
    const t = await onCall({ lookUp: async (_asked, { mayKnow }) => t.chat.filter(mayKnow).map(({ text }) => text).join("\n") });
    t.settings.readTypedReplies = false;
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    t.patch(RESULT);
    t.chat.push({ role: "bot", kind: "text", ...RESULT, at: Date.now() } as Message);
    t.type("book a table");
    const answer = { id: "b9", role: "bot", kind: "text", text: "The table is booked.", requestMessageId: "typed-2", turnTerminal: true, at: Date.now() } as Message;
    t.patch(answer);
    t.chat.push(answer);
    await t.settle();
    t.chat.push({ id: "c1", role: "user", kind: "text", text: "from before", at: 1 } as Message, { id: "c2", role: "user", kind: "text", text: "book a table", at: Date.now() + 1 } as Message);
    await t.looksUp("session_search");
    expect(t.line().answered[0]![1]).toContain("from before");
    expect(t.line().answered[0]![1]).toContain("The Falcon is lighter.");
    expect(t.line().answered[0]![1]).not.toMatch(/book a table|table is booked/);
  });

  it("lets a voice that reads word for word know the whole result at once, before its short version is written", async () => {
    const t = await onCall({ gist: () => new Promise(() => {}) }, { saysResults: "exact" });
    t.hear("which laptop is lighter");
    await t.ask("j1");
    t.patch(RESULT);
    await t.settle();
    expect(t.line().notes.at(-1)).toContain("The Falcon is lighter.");
  });
});

describe("a message typed during the call", () => {
  const LINK = "https://example.com/a_b/?q=caf%C3%A9&x=1#top";

  it("reaches the voice letter for letter, and the call hands the bot nothing for it", async () => {
    const t = await onCall();
    t.type(LINK);
    await t.settle();
    expect(t.line().typedIn).toEqual([LINK]);
    expect(t.send).not.toHaveBeenCalled();
  });

  it("tells the voice that there is a picture, without its place on the computer", async () => {
    const t = await onCall();
    t.type('What is this?\n<attached-image path="/tmp/a.png" />');
    await t.settle();
    expect(t.line().typedIn).toEqual([expect.stringMatching(/^What is this\?\n\(a picture[^<]*\)$/)]);
  });

  it("stays out of the call when someone else typed it, or typed messages are not for the voice", async () => {
    const t = await onCall();
    t.type("from Sam", { sender: { name: "Sam", id: "p_sam" } });
    await t.settle();
    t.settings.readTypedReplies = false;
    t.type("also book a table");
    await t.settle();
    expect(t.line().typedIn).toEqual([]);
  });
});

describe("what the bot says on the call", () => {
  const aloud = (id: string, text: string, more: Partial<Message> = {}) => ({ id, text, via: "call" as const, requestMessageId: "m1", turnId: "x1", ...more });

  it("is said at once, and what the bot posts in the chat beside it is not read out", async () => {
    const t = await onCall();
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    await t.setActivity("working");
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    expect(t.said()).toEqual(["The Falcon is lighter."]);
    t.message({ id: "a2", text: "| Falcon | 980 g |", requestMessageId: "m1", turnId: "x1" });
    t.patch({ id: "a2", text: "| Falcon | 980 g |", requestMessageId: "m1", turnId: "x1", turnTerminal: true });
    await t.setActivity("idle");
    expect(t.said()).toEqual(["The Falcon is lighter."]);
  });

  it("is said whole by a service that reads lines word for word", async () => {
    const t = await onCall({}, { saysResults: "exact" });
    await t.ask("j1", "Look at the page.");
    t.message(aloud("a1", "It looks good. The cards line up. One picture is broken."));
    await t.settle();
    expect(t.line().said.map(({ gist }) => gist)).toEqual(["It looks good. The cards line up. One picture is broken."]);
  });

  it("does not silence the next job's answer that comes only in the chat", async () => {
    const t = await onCall();
    await t.ask("j1", "Find the lighter laptop.");
    t.message(aloud("a1", "The Falcon is lighter."));
    t.patch(aloud("a1", "The Falcon is lighter.", { turnTerminal: true }));
    t.hear("and the cheaper one");
    await t.ask("j2", "Find the cheaper one.");
    t.message({ id: "a2", text: "The Wren is cheaper.", requestMessageId: "m2", turnId: "x2", turnTerminal: true });
    await t.settle();
    expect(t.said()).toEqual(["The Falcon is lighter.", "The Wren is cheaper."]);
  });

  it("is heard only while the voice is on the line", async () => {
    const t = await onCall();
    const { callId } = t.controller.current()!;
    expect(t.controller.heardIn("t1")).toBe(callId);
    expect(t.controller.heardIn("t2")).toBeNull();
    t.page.call.pause();
    expect(t.controller.heardIn("t1")).toBeNull();
    t.controller.end(callId);
    expect(t.controller.heardIn("t1")).toBeNull();
  });
});

describe("a result the person has not heard yet", () => {
  const aloud = (id: string, text: string) => ({ id, text, via: "call" as const, requestMessageId: "m1", turnId: "x1" });
  const withAJob = async (kind: Partial<KeyedCallService> = {}) => {
    const t = await onCall({}, kind);
    t.hear("which laptop is lighter");
    await t.ask("j1", "Find the lighter laptop.");
    await t.setActivity("working");
    return t;
  };
  const goOn = async (t: Awaited<ReturnType<typeof withAJob>>) => {
    await t.start();
    expect(t.said("result")).toEqual([]);
    t.join();
    await t.settle();
  };

  it.each(["own-words", "exact"] as const)("is given to the next line once when the line dropped first, or while the call was held (%s)", async (saysResults) => {
    const t = await withAJob({ saysResults });
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    expect(t.said("result")).toEqual(["The Falcon is lighter."]);
    t.line().tell({ type: "closed", why: "network" });
    t.message(aloud("a2", "It costs 1,400."));
    await t.settle();
    await goOn(t);
    expect(t.lines).toHaveLength(2);
    expect(t.said("result")).toEqual(["The Falcon is lighter.", "It costs 1,400."]);
    for (const [turnId, resultIds] of [["v1", ["a1"]], ["v2", ["a2"]]] as const) {
      t.line().tell({ type: "told", turnId, resultIds });
      t.speak(turnId, "It is told.", 1);
      t.line().tell({ type: "voice-stopped", turnId });
      await vi.advanceTimersByTimeAsync(3_000);
    }
    t.line().tell({ type: "closed", why: "network" });
    await goOn(t);
    expect(t.said("result")).toEqual([]);
    t.controller.end(t.controller.current()!.callId);
    expect(t.kept.filter(({ notHeard }) => notHeard)).toEqual([]);
    expect(t.callEnded.mock.calls[0]![0].unheardResults).toEqual([]);
  });

  it("is told again when the line dropped in the middle of telling it", async () => {
    const t = await withAJob();
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    t.line().tell({ type: "told", turnId: "v1", resultIds: ["a1"] });
    t.speak("v1", "The Falcon is the lighter one of the two.", 4);
    await vi.advanceTimersByTimeAsync(1_000);
    t.line().tell({ type: "closed", why: "network" });
    await goOn(t);
    expect(t.said("result")).toEqual(["The Falcon is lighter."]);
  });

  it.each([["talked over", true], ["never spoken", false]])("stays readable in the call's words and reaches the bot at the end: %s", async (_how, began) => {
    const t = await withAJob();
    t.message(aloud("a1", "The Falcon is lighter."));
    t.message({ id: "b1", text: "The Wren is in the chat.", requestMessageId: "m1", turnId: "x1" });
    await t.settle();
    if (began) {
      t.line().tell({ type: "told", turnId: "v1", resultIds: ["a1"] });
      t.speak("v1", "The Falcon is the lighter one of the two.", 4);
      await vi.advanceTimersByTimeAsync(1_000);
      t.line().tell({ type: "person-started" });
      await vi.advanceTimersByTimeAsync(2_000);
    }
    t.controller.end(t.controller.current()!.callId);
    expect(t.kept.filter(({ notHeard }) => notHeard)).toEqual([{ who: "bot", text: "The Falcon is lighter.", notHeard: true }]);
    await t.settle();
    expect(t.callEnded.mock.calls[0]![0].unheardResults).toEqual(["The Falcon is lighter."]);
  });

  it("is asked for once more when the voice stayed silent, and is told only by the turn that tells it", async () => {
    const t = await withAJob();
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    t.line().tell({ type: "untold", resultIds: ["a1"], isInterrupted: false });
    t.line().tell({ type: "untold", resultIds: ["a1"], isInterrupted: false });
    expect(t.line().said.map(({ resultId, again }) => [resultId, again])).toEqual([["a1", undefined], ["a1", true]]);
    t.speak("v1", "It is sunny.", 1);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(3_000);
    t.controller.end(t.controller.current()!.callId);
    await t.settle();
    expect(t.callEnded.mock.calls[0]![0].unheardResults).toEqual(["The Falcon is lighter."]);
    expect(t.kept.filter(({ notHeard }) => notHeard)).toHaveLength(1);
  });

  it("is asked for again each time the person speaks before the voice could begin, also after a silence", async () => {
    const t = await withAJob();
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    for (const isInterrupted of [true, false, true]) t.line().tell({ type: "untold", resultIds: ["a1"], isInterrupted });
    expect(t.line().said.map(({ resultId, again }) => [resultId, again])).toEqual([["a1", undefined], ["a1", true], ["a1", true], ["a1", true]]);
  });

  it("is asked for again at most four times when the person keeps speaking first, and goes to the bot after the call", async () => {
    const t = await withAJob();
    t.message(aloud("a1", "The Falcon is lighter."));
    await t.settle();
    for (let nth = 1; nth <= 6; nth += 1) t.line().tell({ type: "untold", resultIds: ["a1"], isInterrupted: true });
    expect(t.line().said.map(({ again }) => again)).toEqual([undefined, true, true, true, true]);
    t.controller.end(t.controller.current()!.callId);
    await t.settle();
    expect(t.callEnded.mock.calls[0]![0].unheardResults).toEqual(["The Falcon is lighter."]);
  });

  it("is never said to be in the chat when it is not", async () => {
    const t = await withAJob(), long = Array.from({ length: 300 }, (_, nth) => `Number ${nth} is a laptop.`).join(" ");
    t.message(aloud("a1", long));
    await t.settle();
    expect(t.said("result")[0]!.length).toBeLessThan(long.length);
    expect(t.said("result")[0]).not.toContain("in the chat");
  });
});

describe("telling the bot that the call ended", () => {
  it("brings what the person said since the last job", async () => {
    const t = await onCall();
    t.hear("check my mail");
    await t.ask("j1", "Check the mail.");
    t.hear("thanks");
    t.hear("remind me about the dentist");
    t.controller.end(t.controller.current()!.callId);
    expect(t.callEnded.mock.calls).toEqual([[{ botId: "bot1", threadId: "t1", saidSinceTask: ["thanks", "remind me about the dentist"], unheardResults: [] }]]);
  });

  it("keeps what was said after two jobs that were on their way at the same time", async () => {
    const t = await onCall();
    const arrive: Array<() => void> = [];
    t.send.mockImplementation(() => new Promise((resolve) => { arrive.push(() => resolve({ kind: "started", messageId: `m${arrive.length}` })); }));
    t.hear("check my mail");
    await t.ask("j1", "Check the mail.");
    t.hear("and book a table");
    await t.ask("j2", "Book a table.");
    t.hear("remind me about the dentist");
    for (const arrives of arrive) { arrives(); await t.settle(); }
    t.controller.end(t.controller.current()!.callId);
    await t.settle();
    expect(t.sent()).toEqual(["Check the mail.", "Book a table."]);
    expect(t.callEnded.mock.calls[0]![0].saidSinceTask).toEqual(["remind me about the dentist"]);
  });

  it("keeps what was said for a job that never reached the bot", async () => {
    const t = await onCall();
    t.send.mockRejectedValueOnce(new Error("offline"));
    t.hear("check my mail");
    await t.ask("j1", "Check the mail.");
    t.controller.end(t.controller.current()!.callId);
    expect(t.callEnded.mock.calls[0]![0].saidSinceTask).toEqual(["check my mail"]);
  });

  it("comes after a job handed over just before the hang-up, and leaves out the words that job was for", async () => {
    const t = await onCall();
    let arrives = () => {};
    t.send.mockImplementationOnce(() => new Promise((resolve) => { arrives = () => resolve({ kind: "started", messageId: "m1" }); }));
    t.hear("check my mail");
    t.line().tell({ type: "job", jobId: "j1", writtenTask: "Check the mail." });
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS / 2);
    t.controller.end(t.controller.current()!.callId);
    await t.settle();
    expect(t.sent()).toEqual(["Check the mail."]);
    expect(t.callEnded).not.toHaveBeenCalled();
    arrives();
    await t.settle();
    expect(t.callEnded.mock.calls).toEqual([[{ botId: "bot1", threadId: "t1", saidSinceTask: [], unheardResults: [] }]]);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.sent()).toEqual(["Check the mail."]);
  });

  it("waits for a job that is still being written for a voice that writes none", async () => {
    let written = (_text: string) => {};
    const t = await onCall({ writeTask: () => new Promise((resolve) => { written = resolve; }) });
    t.hear("check my mail");
    await t.ask("j1");
    t.controller.end(t.controller.current()!.callId);
    await t.settle();
    expect(t.callEnded).not.toHaveBeenCalled();
    written("Check the mail for news from Sam.");
    await t.settle();
    expect(t.sent()).toEqual(["Check the mail for news from Sam."]);
    expect(t.callEnded).toHaveBeenCalledOnce();
  });

  it("does not happen when nothing was said, or the chat is gone", async () => {
    const silent = await onCall();
    silent.controller.end(silent.controller.current()!.callId);
    expect(silent.callEnded).not.toHaveBeenCalled();
    const gone = await onCall();
    gone.hear("check my mail");
    gone.line().tell({ type: "job", jobId: "j1", writtenTask: "Check the mail." });
    gone.emit({ type: "thread.deleted", threadId: "t1" } as StoreChange);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(gone.controller.current()).toBeNull();
    expect(gone.sent()).toEqual([]);
    expect(gone.callEnded).not.toHaveBeenCalled();
  });
});

describe("hanging up by voice", () => {
  it("says goodbye, takes no more work, then ends", async () => {
    const t = await onCall();
    t.hear("okay, thanks, you can hang up now.");
    await t.ask("j1");
    expect(t.said()).toEqual([LIVE_COPY.goodbye]);
    t.hear("wait");
    await t.ask("j2");
    expect(t.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(GOODBYE_MS);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "hung-up" });
  });

  it("sends the bot no job that only asks to hang up, also when the call is ended by hand right after", async () => {
    const t = await onCall();
    t.hear("hang up");
    t.line().tell({ type: "job", jobId: "j1" });
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.sent()).toEqual([]);
  });

  it.each([["job", "hang-up"], ["hang-up", "job"]] as const)("still hands over the job of the sentence that also asked to hang up, when the service tells the %s before the %s", async (...order) => {
    const t = await onCall();
    t.hear("check my mail and then hang up");
    for (const one of order) t.line().tell(one === "job" ? { type: "job", jobId: "j1", writtenTask: "Check the mail." } : { type: "hang-up-asked" });
    await vi.advanceTimersByTimeAsync(GOODBYE_MS);
    expect(t.sent()).toEqual(["Check the mail."]);
    expect(t.said()).toEqual([LIVE_COPY.goodbye]);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "hung-up" });
    expect(t.callEnded.mock.calls).toEqual([[{ botId: "bot1", threadId: "t1", saidSinceTask: [], unheardResults: [] }]]);
  });

  it("does the same when the service itself noticed the request", async () => {
    const t = await onCall();
    t.line().tell({ type: "hang-up-asked" });
    expect(t.said()).toEqual([LIVE_COPY.goodbye]);
    await vi.advanceTimersByTimeAsync(GOODBYE_MS);
    expect(t.states.at(-1)).toMatchObject({ status: "ended", endReason: "hung-up" });
  });

  it.each(["don't hang up", "how do I end the call?", "hang up the poster in my room", "end the call with Sam on my calendar"])("sends the bot anything else: %s", async (text) => {
    const t = await onCall();
    t.hear(text);
    await t.ask("j1");
    await vi.advanceTimersByTimeAsync(GOODBYE_MS);
    expect(t.send.mock.calls.map(([input]) => input.text)).toEqual([text]);
    expect(t.controller.current()?.status).toBe("live");
  });

  it("never hangs up on the voice's own words, heard back through a speaker", async () => {
    const t = await onCall();
    t.speak("v1", "Should I hang up?", 2);
    t.hear("hang up");
    await t.ask("j1");
    await vi.advanceTimersByTimeAsync(GOODBYE_MS);
    expect(t.controller.current()?.status).toBe("live");
  });

  it("speaks no more of the bot's work once the goodbye started", async () => {
    const t = await onCall();
    t.hear("check my mail");
    await t.ask("j1");
    t.hear("hang up");
    await t.ask("j2");
    t.patch({ id: "b1", text: "You have two new emails.", requestMessageId: "m1", turnTerminal: true });
    await t.settle();
    expect(t.said()).toEqual([LIVE_COPY.goodbye]);
  });
});

describe("the bot's questions", () => {
  const approval = (card: Partial<Message["card"]> = {}) => ({
    id: "c1", kind: "options" as const,
    card: { title: "Approval needed", subtitle: "rm -rf build", options: ["Allow", "Deny"], requestId: "r1", tool: "Bash", ...card },
  });
  const question = { id: "q1", kind: "options" as const, card: { title: "Your bot has a question", subtitle: "Which account?", options: ["Main", "Savings"], requestId: "r7" } };
  async function asked(card: Partial<Message> & { id: string }, overrides: Partial<CallDeps> = {}) {
    const t = await onCall(overrides);
    t.message(card);
    await t.settle();
    return t;
  }

  it.each([["yes go ahead", "allow", LIVE_COPY.granted], ["no", "deny", LIVE_COPY.denied]] as const)("reads an approval aloud and takes a clear %s as %s", async (words, behavior, answer) => {
    const t = await asked(approval());
    expect(t.said("approval")).toEqual([expect.stringContaining("rm -rf build")]);
    t.hear(words);
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ auth: owner, threadId: "t1", requestId: "r1", behavior })]]);
    expect(t.send).not.toHaveBeenCalled();
    expect(t.said().at(-1)).toBe(answer);
  });

  it.each([["before", ["silence", "words"]], ["after", ["words", "silence"]]])("grants nothing on a yes the voice stayed silent about %s its words came, not even with the next job, and takes a later one", async (_when, order) => {
    const t = await asked(approval());
    t.line().tell({ type: "person-started" });
    for (const what of order) t.line().tell(what === "words" ? { type: "person-words", turnId: "aside", text: "yes", final: true } : { type: "silence", silenceId: "q1", answersTurn: "aside" });
    t.speak("v1", "Here is the page.", 0.1);
    t.line().tell({ type: "voice-stopped", turnId: "v1" });
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    await t.ask("j1", "Yes");
    expect(t.respond).not.toHaveBeenCalled();
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    await t.ask("j2", "Yes");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "allow" })]]);
  });

  it("grants nothing on a yes the voice stayed silent about when it then says that it is on an earlier job", async () => {
    const t = await onCall();
    t.hear("check my mail");
    await t.ask("j1", "Check the mail.");
    t.message(approval());
    await t.settle();
    t.hear("yes");
    t.line().tell({ type: "silence", silenceId: "q1" });
    t.speak("v1", "I am on it.", 0.1);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.line().silent).toEqual([]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("waits with a yes until the voice did something with it", async () => {
    const t = await asked(approval());
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS * 3);
    expect(t.respond).not.toHaveBeenCalled();
    t.speak("v1", "All right.", 0.1);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "allow" })]]);
  });

  it("takes a yes only when it is handed over where a service does not tell that its voice stayed silent, and a no at once", async () => {
    for (const [words, answers] of [["yes", 0], ["no", 1]] as const) {
      const t = await onCall({}, { tellsSilence: false });
      t.message(approval());
      await t.settle();
      t.hear(words);
      t.speak("v1", "It is sunny.", 0.1);
      await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
      expect(t.respond).toHaveBeenCalledTimes(answers);
      await t.ask("j1", words);
      expect(t.respond).toHaveBeenCalledTimes(1);
    }
  });

  it("takes a yes said in a quiet moment, without the service handing it over, and does not ask again when it then does", async () => {
    const t = await asked(approval());
    t.hear("okay, yes");
    t.speak("v1", "All right.", 0.1);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "allow" })]]);
    t.patch(approval({ answered: "allow" }));
    await t.ask("j1");
    expect(t.said()).toHaveLength(2);
    expect(t.line().notes.at(-1)).toBe(LIVE_COPY.granted);
  });

  it.each([["by itself", undefined], ["in words of its own", "stop"]])("stops the bot at once on a stop said to an approval, which the voice hands over %s", async (_how, request) => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop");
    await t.ask("j1", request);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.sent()).toEqual(["stop"]);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said().at(-1)).toBe(LIVE_COPY.denied);
  });

  it("stops the bot on a stop said to an approval that no service hands over", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("no, stop");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.sent()).toEqual(["stop"]);
    await t.ask("j1");
    expect(t.sent()).toHaveLength(1);
  });

  it("takes a stop said over the voice while it still asks", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.speak("v1", "I want to run a command. May I?", 4);
    t.hear("stop");
    await t.ask("j1");
    expect(t.sent()).toEqual(["stop"]);
  });

  it.each(["stop everything", "stop now", "No. Stop."])("stops the bot on %s said to an approval, handed over or not", async (words) => {
    for (const isHandedOver of [true, false]) {
      const t = await asked(approval(), { ownWorkMeant: () => true });
      await t.setActivity("waiting");
      t.hear(words);
      if (isHandedOver) await t.ask("j1");
      await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
      expect(t.sent()).toEqual(["stop"]);
      expect(t.respond).not.toHaveBeenCalled();
    }
  });

  it.each([["alone", undefined], ["to an approval", approval()]])("takes a stop said %s for itself when the voice had answered what came before", async (_how, card) => {
    const t = await onCall({ writeTask: () => new Promise(() => {}), ownWorkMeant: () => true });
    await t.setActivity("working");
    if (card) t.message(card);
    await t.settle();
    t.hear("what is the weather like");
    t.speak("v1", "It is sunny.", 1);
    await vi.advanceTimersByTimeAsync(5_000);
    t.line().tell({ type: "person-started" });
    t.hear("stop");
    await t.ask("j1");
    expect(t.sent()).toEqual(["stop"]);
  });

  it("keeps the approval unanswered, so the bot waits, until it is known whom a stop means", async () => {
    let writes = (_text: string) => {};
    const t = await asked(approval(), { writeTask: () => new Promise((resolve) => { writes = resolve; }) });
    await t.setActivity("waiting");
    t.hear("stop");
    await t.ask("j1");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.send).not.toHaveBeenCalled();
    writes("Stop.");
    await t.settle();
    expect(t.sent()).toEqual(["stop"]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("still stops the bot when the call ends right after a stop that was not handed over", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop");
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.sent()).toEqual(["stop"]);
  });

  it("stops the bot on a stop in two sentences when nobody could write out who is meant", async () => {
    const t = await asked(approval());
    await t.setActivity("waiting");
    t.hear("No. Stop.");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.sent()).toEqual(["stop"]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("passes a stop for another bot on when the call ends right after it was said to an approval", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop Rigel");
    t.line().tell({ type: "job", jobId: "j1" });
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "deny" })]]);
    expect(t.sent()).toEqual(["stop Rigel"]);
  });

  it("passes a stop for another bot on when the call ends before it was handed over", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop Rigel");
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "deny" })]]);
    expect(t.sent()).toEqual(["stop Rigel"]);
  });

  it("says so when the refusal that comes with a stop for another bot could not be saved", async () => {
    const t = await asked(approval(), { respond: async () => ({ ok: false, error: "The bot is not running." }) });
    await t.setActivity("waiting");
    t.hear("stop Rigel");
    await t.ask("j1");
    expect(t.sent()).toEqual(["stop Rigel"]);
    expect(t.said().at(-1)).toContain("could not be saved");
  });

  it("refuses the step and stops who was meant when a stop said to an approval may mean another bot", async () => {
    const t = await asked(approval(), { writeTask: async () => "Stop Rigel's mail sweep." });
    await t.setActivity("waiting");
    t.hear("stop");
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ requestId: "r1", behavior: "deny" })]]);
    expect(t.sent()).toEqual(["Stop Rigel's mail sweep."]);
  });

  it.each(["no", "cancel it", "don't stop"])("refuses only the step on %s", async (words) => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear(words);
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "deny" })]]);
    expect(t.send).not.toHaveBeenCalled();
  });

  it("still stops the bot when the call ends right after a stop said to an approval", async () => {
    const t = await asked(approval(), { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop");
    t.line().tell({ type: "job", jobId: "j1" });
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.sent()).toEqual(["stop"]);
  });

  it("grants nothing when only the voice says that the person agreed", async () => {
    const t = await asked(approval());
    await t.ask("j1", "Yes");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.send).not.toHaveBeenCalled();
  });

  it("still hands over a task from before the bot asked", async () => {
    const t = await onCall();
    t.hear("check my mail");
    t.message(approval());
    t.message(question);
    await t.settle();
    await t.ask("j1", "Check the mail.");
    expect(t.sent()).toEqual(["Check the mail."]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it.each(["yes, but do not delete it", "yes: wait, no", "yes, what does that delete?", "okay", "hmm what does that do"])("grants nothing on an unclear answer, and asks again: %s", async (words) => {
    const t = await asked(approval());
    t.hear(words);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    await t.ask("j1");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said().at(-1)).toBe(LIVE_COPY.notClear);
  });

  it.each([
    ["leave the invoices out, only the receipts", "Leave the invoices out, only the receipts."],
    ["don't take the invoices, only the receipts", "Take only the receipts."],
    ["what does that delete", "What does that delete?"],
  ])("hands the bot what is no answer to an open approval, and takes the yes that follows: %s", async (words, request) => {
    const t = await asked(approval());
    t.hear(words);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    await t.ask("j1", request);
    expect(t.sent()).toEqual([request]);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said()).not.toContain(LIVE_COPY.notClear);
    expect(t.line().notes).toContain(LIVE_COPY.stillAsks);
    t.hear("yes");
    await t.ask("j2", "Yes");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ requestId: "r1", behavior: "allow" })]]);
    expect(t.sent()).toEqual([request]);
  });

  const afterOtherTalk = async (voice: string, words: string) => {
    const t = await asked(approval());
    t.hear("how is the weather");
    t.speak("v1", voice, 1);
    await vi.advanceTimersByTimeAsync(5_000);
    t.line().tell({ type: "person-started" });
    t.hear(words);
    await t.ask("j1", words);
    return t;
  };

  it("stops the bot on a stop, whatever the voice asked in between", async () => {
    const t = await afterOtherTalk("It is sunny. Do you want the forecast for tomorrow?", "stop");
    expect(t.sent()).toEqual(["stop"]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it.each([["It is sunny.", "yes"], ["I can also get the forecast if you like.", "no"], ["It is sunny. Do you want the forecast for tomorrow?", "yes"], ["It is sunny. Do you want the forecast for tomorrow?", "no"]])("asks for the permission again when the voice said \"%s\" before a %s, and takes the answer to that", async (voice, words) => {
    const t = await afterOtherTalk(voice, words);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said("approval")).toEqual([expect.stringContaining("rm -rf build"), expect.stringContaining("rm -rf build")]);
    t.speak("v2", "May I delete the build folder?", 1);
    await vi.advanceTimersByTimeAsync(5_000);
    t.line().tell({ type: "person-started" });
    t.hear(words);
    await t.ask("j2", words);
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ requestId: "r1", behavior: words === "yes" ? "allow" : "deny" })]]);
  });

  it.each([true, false])("grants nothing on a second yes said before the voice asks for the permission again, handed over: %s", async (isHandedOver) => {
    const t = await afterOtherTalk("It is sunny. Do you want the forecast for tomorrow?", "yes");
    t.hear("yes");
    if (isHandedOver) await t.ask("j2", "yes");
    t.speak("v2", "May I delete the build folder?", 1);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS * 3);
    expect(t.respond).not.toHaveBeenCalled();
  });

  const yesAgain = async (t: Awaited<ReturnType<typeof afterOtherTalk>>, jobId: string) => {
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    t.speak(`on-it-${jobId}`, "I'm on it.", 0.5);
    await t.ask(jobId, "yes");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
  };

  it("repeats the permission question that a second yes interrupted, and grants nothing before it was heard", async () => {
    const t = await afterOtherTalk("It is sunny. Do you want the forecast for tomorrow?", "yes");
    await yesAgain(t, "j2");
    await yesAgain(t, "j3");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said("approval")).toHaveLength(4);
    expect(t.line().said.filter(({ kind, isStillOpen }) => kind === "approval" && isStillOpen?.())).toEqual([t.line().said[0], t.line().said.at(-1)]);
    t.speak("v2", "May I delete the build folder?", 1);
    await vi.advanceTimersByTimeAsync(5_000);
    await yesAgain(t, "j4");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "allow" })]]);
  });

  it("grants nothing on a yes between the text of the repeated question and its sound", async () => {
    const t = await afterOtherTalk("It is sunny. Do you want the forecast for tomorrow?", "yes");
    t.line().tell({ type: "voice-words", turnId: "v2", text: "May I delete the build folder?", final: false });
    await yesAgain(t, "j2");
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("grants nothing on a yes after the voice said something else while the repeated question still waits for a pause", async () => {
    const t = await asked(approval());
    t.line().asksAtOnce = false;
    t.hear("how is the weather");
    t.speak("v1", "It is sunny. Do you want the forecast for tomorrow?", 1);
    await vi.advanceTimersByTimeAsync(5_000);
    await yesAgain(t, "j1");
    await vi.advanceTimersByTimeAsync(2_000);
    await yesAgain(t, "j2");
    expect(t.respond).not.toHaveBeenCalled();
  });

  const afterTalkOverTheQuestion = async (words: string, reply = "It is sunny. Do you want the weather for tomorrow?") => {
    const t = await asked(approval());
    t.speak("v1", "May I delete the build folder? Yes or no?", 3);
    await vi.advanceTimersByTimeAsync(500);
    t.line().tell({ type: "person-started" });
    t.hear(words);
    t.speak("v2", reply, 1);
    await vi.advanceTimersByTimeAsync(5_000);
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    return t;
  };

  it.each(["how is the weather", "the weather", "what is in the build folder"])("asks for the permission again when a yes follows talk over the question that the voice answered: %s", async (words) => {
    const t = await afterTalkOverTheQuestion(words);
    await t.ask("j1", "yes");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.said("approval")).toHaveLength(2);
  });

  it("grants nothing on a yes to what the voice offered after talk over the question, when it is not handed over", async () => {
    const t = await afterTalkOverTheQuestion("how is the weather");
    t.speak("v3", "Tomorrow it rains.", 1);
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS * 3);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("takes a yes at once when only the voice's own question was heard back before it", async () => {
    const t = await afterTalkOverTheQuestion("may I delete a build folder yes or", "So, yes or no?");
    await t.ask("j1", "yes");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "allow" })]]);
  });

  it("passes on a stop for another bot said before the voice asks for the permission again", async () => {
    const t = await afterOtherTalk("It is sunny. Do you want the forecast for tomorrow?", "yes");
    t.hear("stop Rigel");
    await t.ask("j2");
    expect(t.sent()).toEqual(["stop Rigel"]);
  });

  it("grants nothing on a yes to something the voice offered while the permission is open", async () => {
    const t = await asked(approval());
    t.hear("how is the weather");
    t.speak("v1", "It is sunny. Do you want the forecast for tomorrow?", 1);
    await vi.advanceTimersByTimeAsync(5_000);
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    await t.ask("j1", "Look up tomorrow's forecast.");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.sent()).toEqual(["Look up tomorrow's forecast."]);
  });

  it("hands over a change to the work when the call ends while an approval is open", async () => {
    const t = await asked(approval());
    t.hear("only the receipts please");
    t.line().tell({ type: "job", jobId: "j1", writtenTask: "Only the receipts." });
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS);
    expect(t.sent()).toEqual(["Only the receipts."]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("lets no question be spoken any more once it is settled", async () => {
    const isOpen = (t: Awaited<ReturnType<typeof onCall>>) => t.line().said.map((update) => update.isStillOpen?.());
    const inChat = await asked(approval());
    expect(isOpen(inChat)).toEqual([true]);
    inChat.patch(approval({ answered: "allow" }));
    await inChat.settle();
    expect(isOpen(inChat)).toEqual([false]);
    const aloud = await asked(approval());
    aloud.hear("hmm what does that do");
    await aloud.ask("j1");
    expect(isOpen(aloud)).toEqual([true, true]);
    aloud.hear("yes");
    await aloud.ask("j2");
    expect(isOpen(aloud)).toEqual([false, false, undefined]);
    const review = approval({ tool: "stage_skill", title: "Enable the invoice skill", skillRequest: { action: "create" } as never });
    const onScreen = await asked(review);
    onScreen.patch({ ...review, card: { ...review.card, answered: "allow" } });
    await onScreen.settle();
    expect(isOpen(onScreen)).toEqual([false]);
  });

  it("does not take the voice's own words, heard back, for the person's answer", async () => {
    const t = await asked(approval());
    t.speak("v1", "Yes, I need your okay to run a command. May I?", 2);
    t.hear("yes");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.respond).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    t.hear("no");
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "deny" })]]);
  });

  it("still takes them for its own when the service says twice that the person started", async () => {
    const t = await asked(approval());
    t.speak("v1", "Yes, I need your okay to run a command. May I?", 4);
    await vi.advanceTimersByTimeAsync(1_000);
    t.line().tell({ type: "person-started" });
    await vi.advanceTimersByTimeAsync(1_200);
    t.line().tell({ type: "person-started" });
    t.hear("yes");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    await t.ask("j1");
    expect(t.respond).not.toHaveBeenCalled();
    t.hear("no");
    await t.ask("j2");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "deny" })]]);
  });

  it("grants nothing heard after the person asked to hang up", async () => {
    const t = await asked(approval());
    t.hear("hang up");
    await t.ask("j1");
    t.hear("yes");
    await vi.advanceTimersByTimeAsync(CONSENT_SETTLE_MS + 1);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("grants nothing and hands nothing over when the call ends right after a yes that came with a job", async () => {
    const t = await asked(approval());
    t.hear("yes");
    t.line().tell({ type: "job", jobId: "j1", writtenTask: "Yes, go ahead." });
    t.controller.end(t.controller.current()!.callId);
    await vi.advanceTimersByTimeAsync(TRAILING_WORDS_MS + CONSENT_SETTLE_MS);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.send).not.toHaveBeenCalled();
  });

  it.each([["is refused", async () => ({ ok: false as const, error: "The bot is not running." })], ["throws", async () => { throw new Error("store offline"); }]])("lets the person answer again when saving %s", async (_how, fail) => {
    const respond = vi.fn<CallDeps["respond"]>(async () => ({ ok: true })).mockImplementationOnce(fail);
    const t = await asked(approval(), { respond });
    t.hear("yes");
    await t.ask("j1");
    expect(t.said().at(-1)).toContain("could not be saved");
    t.hear("yes");
    await t.ask("j2");
    expect(respond).toHaveBeenCalledTimes(2);
  });

  it("forgets an approval answered in the chat, and announces the next one", async () => {
    const t = await asked(approval());
    t.message({ ...approval({ requestId: "r2", subtitle: "ls" }), id: "c2" });
    await t.settle();
    expect(t.said("approval")).toHaveLength(1);
    t.patch(approval({ answered: "allow" }));
    await t.settle();
    expect(t.line().notes).toEqual([LIVE_COPY.answeredInChat]);
    expect(t.said("approval").at(-1)).toContain("ls");
  });

  it("answers a question with the person's words, leaving out what the voice said itself", async () => {
    const t = await asked(question);
    expect(t.said("question")).toEqual([expect.stringContaining("Which account?")]);
    t.speak("v1", "Which account? Main or Savings?", 1);
    t.hear("which account main or savings");
    await vi.advanceTimersByTimeAsync(2_000);
    t.hear("savings");
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[{ auth: owner, threadId: "t1", requestId: "r7", behavior: "answer", message: "savings", callId: t.controller.current()!.callId }]]);
    expect(t.send).not.toHaveBeenCalled();
  });

  it("answers a question with the option the voice understood", async () => {
    const t = await asked(question);
    t.hear("the safe ings one");
    await t.ask("j1", "Savings");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "answer", message: "Savings" })]]);
  });

  it.each([["stop", undefined], ["stop", "stop"], ["stop it now please", "stop"]])("stops the bot on %s said to a question, handed over as %s, and takes nothing said later for its answer", async (words, request) => {
    const t = await asked(question, { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear(words);
    await t.ask("j1", request);
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.sent()).toEqual([request ?? words]);
    t.message({ id: "s1", kind: "activity", tool: { name: PERSON_STOPPED_TURN_NAME, ok: true } });
    await t.setActivity("idle");
    t.hear("what is the weather");
    await t.ask("j2", "Look up the weather.");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.sent().at(-1)).toBe("Look up the weather.");
  });

  const withJuniper = async (card: object, stopBot: CallDeps["stopBot"], others = [{ id: "bot2", name: "Juniper", chatsAtWork: ["t2"] }]) => {
    const t = await asked({ ...question, card: { ...question.card, ...card } }, { otherBots: () => others, stopBot });
    await t.setActivity("waiting");
    return t;
  };

  it.each([["stop, Juniper", undefined], ["juniper please stop", "Stop Juniper."], ["can you stop them", "Stop Juniper"]])("stops the other bot on \"%s\" said to a question, and still takes the answer that follows", async (words, request) => {
    const stopBot = vi.fn<CallDeps["stopBot"]>(async () => true);
    const t = await withJuniper({}, stopBot);
    t.hear(words);
    await t.ask("j1", request);
    expect(stopBot.mock.calls).toEqual([[owner, { id: "bot2", name: "Juniper", chatsAtWork: ["t2"] }]]);
    expect([t.respond.mock.calls, t.sent()]).toEqual([[], []]);
    t.hear("savings");
    await t.ask("j2", "Savings");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ requestId: "r7", behavior: "answer", message: "Savings" })]]);
  });

  it("hands the bot a stop for another one that could not be stopped, and leaves the question open", async () => {
    const t = await withJuniper({}, async () => false);
    t.hear("stop, Juniper");
    await t.ask("j1", "Stop Juniper.");
    expect(t.respond).not.toHaveBeenCalled();
    expect(t.sent()).toEqual(["Stop Juniper."]);
  });

  it("stops only the bot the voice understood, and none on a guess when two at work share the name", async () => {
    const stopBot = vi.fn<CallDeps["stopBot"]>(async () => true);
    const bot = (id: string, name: string, chatsAtWork = [id]) => ({ id, name, chatsAtWork });
    const t = await withJuniper({}, stopBot, [bot("b2", "Juniper"), bot("b3", "Rowan"), bot("b4", "Wren"), bot("b5", "Wren"), bot("b6", "Rowan", [])]);
    t.hear("stop Juniper");
    await t.ask("j1", "Stop Rowan.");
    t.hear("stop Wren");
    await t.ask("j2", "Stop Wren.");
    expect(stopBot.mock.calls.map(([, { id }]) => id)).toEqual(["b3"]);
    expect(t.sent()).toEqual(["Stop Wren."]);
    expect(t.respond).not.toHaveBeenCalled();
  });

  it.each([["Which bot should I stop?", ["Juniper", "Rowan"], "stop Juniper"], ["What is next?", [], "ask Juniper to stop the sync and take over"]])("takes what was said for the answer to \"%s\"", async (subtitle, options, words) => {
    const stopBot = vi.fn<CallDeps["stopBot"]>(async () => true);
    const t = await withJuniper({ subtitle, options }, stopBot);
    t.hear(words);
    await t.ask("j1");
    expect(stopBot).not.toHaveBeenCalled();
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "answer", message: words })]]);
  });

  it("takes stop for the answer to a question that offers it", async () => {
    const t = await asked({ ...question, card: { ...question.card, subtitle: "Go on with the sync?", options: ["Go on", "Stop"] } }, { ownWorkMeant: () => true });
    await t.setActivity("waiting");
    t.hear("stop");
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ behavior: "answer", message: "stop" })]]);
    expect(t.send).not.toHaveBeenCalled();
  });

  it("keeps an answer said over the voice", async () => {
    const t = await asked(question);
    t.speak("v1", "Which account? Main or Savings?", 3);
    t.hear("savings");
    await t.ask("j1");
    expect(t.respond.mock.calls).toEqual([[expect.objectContaining({ message: "savings" })]]);
  });

  it("sends what must be read to the screen, and never decides it by voice", async () => {
    const t = await asked(approval({ tool: "stage_skill", title: "Enable the invoice skill", skillRequest: { action: "create" } as never }));
    expect(t.said("line")).toEqual([expect.stringContaining("decision in the chat")]);
    t.hear("yes");
    await t.ask("j1");
    expect(t.respond).not.toHaveBeenCalled();
  });

  it("points at the chat for an app to connect and for a credential, never asking for it aloud", async () => {
    const connector = { slug: "gmail", label: "Gmail", description: "Read mail", status: "required" as const, resumeKey: "k1" };
    const t = await asked({ id: "k1", kind: "connector", connector });
    t.patch({ id: "k1", kind: "connector", connector: { ...connector, status: "authorizing" } });
    t.message({ id: "k2", kind: "secret", secret: { target: "fishAudioKey", label: "Image key", description: "", placeholder: "sk-", helpUrl: "", requestKey: "r1" } as never });
    await t.settle();
    expect(t.said()).toHaveLength(2);
    expect(t.said()[0]).toContain("Gmail");
    expect(t.said()[1]).toContain("Image key");
    expect(t.said()[1]).toMatch(/never ask .*aloud/i);
  });
});
