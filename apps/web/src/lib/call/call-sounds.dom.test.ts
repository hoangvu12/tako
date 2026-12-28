// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { CallFrame } from "../../../../../packages/shared/voice-call";
import { setNotificationSounds } from "../notification-preferences";
import type { LiveCallState } from "../../../../../packages/shared/wire";
import { usePublishChatToCall } from "./chat";
import { currentLink, openCall, type CallLink } from "./link";

const { initialState } = await import("@/state/store");

const ADA = { botId: "ada", threadId: "thread-ada" };
const BEA = { botId: "bea", threadId: "thread-bea" };
const nameOf = (audio: HTMLAudioElement) => /call-(\w+)\.mp3/.exec(audio.src)?.[1];

let started: Array<string | undefined>;
let speakers: HTMLAudioElement[];
let start: () => Response | Promise<Response>;
let running: () => Response | Promise<Response>;
let microphone: { connect(): void; disconnect(): void; onaudioprocess: ((event: unknown) => void) | null };
let lines: Line[];
let hungUp: unknown[];
const line = () => lines.at(-1)!;

class Line {
  static readonly OPEN = 1;
  readyState = 1;
  onopen?: () => void;
  onclose?: (() => void) | null;
  onmessage?: ((event: { data: string }) => void) | null;
  constructor() { lines.push(this); }
  heard = false;
  send(sound: ArrayBuffer) { this.heard = new Int16Array(sound).some((sample) => sample !== 0); }
  close() {}
  tell(frame: CallFrame) { this.onmessage?.({ data: JSON.stringify(frame) }); }
}

class SoundCard {
  destination = {};
  createAnalyser() { return { fftSize: 0, connect() {} }; }
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createScriptProcessor() { return microphone = { connect() {}, disconnect() {}, onaudioprocess: null }; }
  async resume() {}
  async close() {}
}

const isRinging = () => speakers.some((audio) => nameOf(audio) === "ringing" && audio.loop && !audio.paused);
function serviceHearsTheRoom(): boolean {
  microphone.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(512).fill(0.1) } });
  return line().heard;
}
const answered = () => Response.json({ call: { callId: "c1", service: "deepgram" }, sound: { kind: "relay", outputRate: 24_000 } });
const refused = () => Response.json({ error: "no", trouble: "key", service: "deepgram" }, { status: 409 });

async function connectedCall(): Promise<CallLink> {
  const link = openCall(ADA);
  await vi.waitFor(() => expect(line()?.onopen).toBeDefined());
  line().onopen!();
  await vi.waitFor(() => expect(link.view().startedAt).toBeDefined());
  started = [];
  return link;
}

beforeEach(() => {
  started = [];
  speakers = [];
  lines = [];
  hungUp = [];
  start = answered;
  running = () => Response.json({ call: null });
  setNotificationSounds(false);
  const Speaker = window.Audio;
  vi.stubGlobal("Audio", class extends Speaker {
    constructor(src?: string) {
      super(src);
      speakers.push(this);
      this.addEventListener("play", () => started.push(nameOf(this)));
    }
  });
  vi.stubGlobal("AudioContext", SoundCard);
  vi.stubGlobal("WebSocket", Line);
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/voice/call/end") hungUp.push(JSON.parse(String(init!.body)));
    return path === "/api/voice/call/start" ? start() : path === "/api/voice/call" ? running() : Response.json({ call: null });
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
});
afterEach(() => {
  currentLink()?.hangUp();
  setNotificationSounds(true);
  vi.unstubAllGlobals();
});

describe("a call's sounds, with the app's notification sounds off", () => {
  it("rings from the press until the voice is on the line, and connecting has no sound of its own", async () => {
    const link = openCall(ADA);
    expect(isRinging()).toBe(true);
    await vi.waitFor(() => expect(line()?.onopen).toBeDefined());
    expect(isRinging()).toBe(true);
    line().onopen!();
    await vi.waitFor(() => expect(link.view().startedAt).toBeDefined());
    expect(isRinging()).toBe(false);
    expect(started).toEqual(["ringing"]);
  });

  it("stops ringing and sounds the end once when the call cannot start, and closing its notice is silent", async () => {
    start = refused;
    const link = openCall(ADA);
    await vi.waitFor(() => expect(link.view().trouble).toBe("key"));
    expect(isRinging()).toBe(false);
    link.hangUp();
    expect(started).toEqual(["ringing", "ended"]);
  });

  it("stops ringing and sounds the end when the person hangs up before it connects", () => {
    openCall(ADA).hangUp();
    expect(isRinging()).toBe(false);
    expect(started).toEqual(["ringing", "ended"]);
  });

  it("has one sound for mute and another for unmute", async () => {
    const link = await connectedCall();
    link.mute(true);
    expect(started).toEqual(["mute"]);
    link.mute(false);
    expect(started).toEqual(["mute", "unmute"]);
  });

  it("goes on ringing when the person mutes before it connects", () => {
    openCall(ADA).mute(true);
    expect(isRinging()).toBe(true);
    expect(started).toEqual(["ringing", "mute"]);
  });

  it.each([
    ["the person hangs up", (link: CallLink) => link.hangUp()],
    ["the bot's side ends it", () => line().tell({ type: "ended" })],
    ["the line is lost", () => line().onclose!()],
  ])("sounds the end once when %s", async (_how, end) => {
    const link = await connectedCall();
    end(link);
    currentLink()?.hangUp();
    expect(started).toEqual(["ended"]);
  });

  it("rings again while a lost call is tried again", async () => {
    const link = await connectedCall();
    line().onclose!();
    link.retry();
    await vi.waitFor(() => expect(isRinging()).toBe(true));
  });

  it("keeps the last of the ringing from the service, then lets it hear the person", async () => {
    await connectedCall();
    expect(serviceHearsTheRoom()).toBe(false);
    await vi.waitFor(() => expect(serviceHearsTheRoom()).toBe(true));
  });

  it("stays muted on the line when the person muted before it connected", async () => {
    const link = openCall(ADA);
    link.mute(true);
    await vi.waitFor(() => expect(line()?.onopen).toBeDefined());
    line().onopen!();
    await vi.waitFor(() => expect(link.view().startedAt).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(serviceHearsTheRoom()).toBe(false);
  });

  it("lets only the new call ring when the person switches to another bot", async () => {
    await connectedCall();
    openCall(BEA);
    expect(isRinging()).toBe(true);
    expect(speakers.filter((audio) => nameOf(audio) === "ended" && !audio.paused)).toEqual([]);
  });
});

it("hangs up a call that waits for Try again when its page is closed or reloaded", async () => {
  const link = await connectedCall();
  line().tell({ type: "ended", trouble: "bot-away", device: "Workshop PC" });
  expect(link.view().trouble).toBe("bot-away");
  expect(hungUp).toEqual([]);
  window.dispatchEvent(new Event("pagehide"));
  expect(hungUp).toEqual([{ callId: "c1" }]);
});

it("starts no call when the person hangs up while Try again still asks whether the old one is there", async () => {
  const link = await connectedCall();
  line().onclose!();
  let answer!: (answer: Response) => void, starts = 0;
  running = () => new Promise((resolve) => { answer = resolve; });
  start = () => { starts += 1; return answered(); };
  link.retry();
  link.hangUp();
  answer(Response.json({ call: { callId: "c1" } }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect({ starts, ringing: isRinging(), lines: lines.length }).toEqual({ starts: 0, ringing: false, lines: 1 });
});

describe("a call on hold, when the server tells of it", () => {
  const HELD: LiveCallState = { callId: "c1", botId: "ada", threadId: "thread-ada", client: "web", service: "deepgram", startedAt: 1, status: "live", paused: true };
  const root = createRoot(document.createElement("div")), store = { liveCall: null as LiveCallState | null };
  const Page = ({ liveCall }: typeof store) => {
    store.liveCall = liveCall;
    usePublishChatToCall(ref, { ...initialState, liveCall });
    return null;
  };
  const ref = { dispatch: () => {}, state: () => ({ ...initialState, ...store }) };
  const serverSays = (liveCall: LiveCallState | null) => flushSync(() => root.render(createElement(Page, { liveCall })));
  const onHold = { "after its line was lost": () => line().onclose!(), "paused by the person": (link: CallLink) => link.pause() };
  afterEach(() => flushSync(() => root.render(null)));

  it.each(Object.entries(onHold).flatMap(([how, hold]) => [
    [how, "says that it ended", hold, { ...HELD, status: "ended", endReason: "idle" } as LiveCallState],
    [how, "knows of no call any more", hold, null],
  ] as const))("%s, it goes away once the server %s", async (_how, _says, hold, then) => {
    const link = await connectedCall();
    hold(link);
    serverSays(null);
    serverSays(HELD);
    expect(currentLink()).toBe(link);
    serverSays(then);
    await vi.waitFor(() => expect(currentLink()).toBeNull());
  });

  it("stays when the server tells of a call on another computer", async () => {
    const link = await connectedCall();
    link.pause();
    serverSays(HELD);
    serverSays({ ...HELD, callId: "c2", botId: "bea", paused: undefined });
    serverSays({ ...HELD, callId: "c2", botId: "bea", status: "ended", endReason: "hung-up" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(currentLink()).toBe(link);
  });

  it("goes on saying why a running call failed", async () => {
    const link = await connectedCall();
    serverSays({ ...HELD, paused: undefined });
    line().tell({ type: "ended", trouble: "service" });
    serverSays({ ...HELD, status: "ended", endReason: "error", trouble: "service" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(currentLink()?.view().trouble).toBe("service");
    expect(currentLink()).toBe(link);
  });

  it("stays when only the computer it runs on is out of reach", async () => {
    const link = await connectedCall();
    line().tell({ type: "ended", trouble: "bot-away", device: "Workshop PC" });
    serverSays(HELD);
    serverSays({ ...HELD, status: "ended", endReason: "connection-lost", trouble: "bot-away" });
    serverSays(null);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(currentLink()).toBe(link);
  });
});

it("starts the next call only once the server has let go of the one hung up while it rang", async () => {
  let answerFirst!: (answer: Response) => void;
  start = () => new Promise((resolve) => { answerFirst = resolve; });
  openCall(ADA).hangUp();
  const hungUpWhenAskedAgain = new Promise<unknown[]>((resolve) => { start = () => { resolve([...hungUp]); return answered(); }; });
  openCall(ADA);
  answerFirst(answered());
  expect(await hungUpWhenAskedAgain).toEqual([{ callId: "c1" }]);
});
